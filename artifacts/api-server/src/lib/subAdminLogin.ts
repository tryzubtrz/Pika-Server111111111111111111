import crypto from "node:crypto";
import { db, adminsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

/** A sub-admin account is disabled after this many consecutive failed logins. */
export const MAX_ADMIN_LOGIN_ATTEMPTS = 3;

/** OTP expires after 2 minutes. */
const OTP_TTL_MS = 2 * 60 * 1000;

/** 5 bad OTP attempts → account locked for 10 minutes. */
const OTP_MAX_ATTEMPTS = 5;
const OTP_LOCK_MS = 10 * 60 * 1000;

/** Single source of truth for admin password hashing (sha256 hex). */
export function hashPassword(password: string): string {
  return crypto.createHash("sha256").update(password).digest("hex");
}

export type SubAdminLoginResult =
  | { status: "ok"; adminId: number; username: string }
  | { status: "unknown" }
  | { status: "locked"; attemptsLeft: 0 }
  | { status: "wrong"; attemptsLeft: number };

/**
 * Verify a sub-admin username+password with the SAME lockout policy the web
 * admin login uses: unknown username is indistinguishable from a wrong password,
 * a disabled account is rejected, a correct password clears the failed-attempt
 * counter and stamps lastLoginAt, and a wrong password is counted in a single
 * atomic UPDATE that also disables the account on the 3rd consecutive miss.
 */
export async function verifySubAdminLogin(
  username: string,
  password: string,
): Promise<SubAdminLoginResult> {
  const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.username, username));
  if (!admin) return { status: "unknown" };
  if (!admin.isActive) return { status: "locked", attemptsLeft: 0 };

  // New Telegram-ID-only accounts have no password — password login is
  // impossible for them (they use the OTP flow instead).
  if (admin.passwordHash && admin.passwordHash === hashPassword(password.trim())) {
    await db.update(adminsTable)
      .set({ failedAttempts: 0, lastLoginAt: new Date() })
      .where(eq(adminsTable.id, admin.id));
    return { status: "ok", adminId: admin.id, username: admin.username ?? username };
  }

  const [updated] = await db
    .update(adminsTable)
    .set({
      failedAttempts: sql`${adminsTable.failedAttempts} + 1`,
      isActive: sql`CASE WHEN ${adminsTable.failedAttempts} + 1 >= ${MAX_ADMIN_LOGIN_ATTEMPTS} THEN false ELSE ${adminsTable.isActive} END`,
    })
    .where(eq(adminsTable.id, admin.id))
    .returning({ failedAttempts: adminsTable.failedAttempts, isActive: adminsTable.isActive });
  const locked = !updated!.isActive;
  return {
    status: locked ? "locked" : "wrong",
    attemptsLeft: Math.max(0, MAX_ADMIN_LOGIN_ATTEMPTS - updated!.failedAttempts),
  } as SubAdminLoginResult;
}

// ---------------------------------------------------------------------------
// Telegram OTP login
// ---------------------------------------------------------------------------

export type RequestOtpResult =
  | { status: "generated"; otp: string; cooldownSeconds: number }
  | { status: "not_found" }
  | { status: "disabled" }
  | { status: "locked"; lockedUntil: Date }
  | { status: "cooldown"; cooldownSeconds: number };

/**
 * Look up a registered sub-admin by their Telegram ID, generate a 6-digit
 * OTP, store its hash + a 2-minute expiry, and return the plaintext OTP so
 * the caller can send it via Telegram DM.
 *
 * Rate-limits: if a valid (not-yet-expired) OTP already exists for this
 * account, returns "cooldown" so the caller can surface "check your Telegram"
 * instead of generating a new one. A locked account returns "locked".
 */
export async function requestOtp(telegramId: number): Promise<RequestOtpResult> {
  const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.telegramId, telegramId));
  if (!admin) return { status: "not_found" };
  if (!admin.isActive) return { status: "disabled" };

  // OTP lockout (too many wrong attempts).
  if (admin.otpLockedUntil && admin.otpLockedUntil > new Date()) {
    return { status: "locked", lockedUntil: admin.otpLockedUntil };
  }

  // Cooldown: OTP was already issued and hasn't expired yet.
  if (admin.otpExpiresAt && admin.otpExpiresAt > new Date()) {
    const cooldownSeconds = Math.ceil((admin.otpExpiresAt.getTime() - Date.now()) / 1000);
    return { status: "cooldown", cooldownSeconds };
  }

  // Generate a 6-digit numeric OTP.
  const otp = String(crypto.randomInt(100000, 1000000));
  const otpHash = hashPassword(otp);
  const otpExpiresAt = new Date(Date.now() + OTP_TTL_MS);

  await db.update(adminsTable).set({
    otpHash,
    otpExpiresAt,
    otpAttempts: 0,
    otpLockedUntil: null,
  }).where(eq(adminsTable.id, admin.id));

  return { status: "generated", otp, cooldownSeconds: Math.ceil(OTP_TTL_MS / 1000) };
}

/**
 * Check whether a Telegram user ID is registered as an ACTIVE sub-admin.
 * Used by the frontend to decide whether to show the OTP login section.
 * Inactive (disabled) accounts return false so they don't see the OTP UI.
 */
export async function isOtpEligible(telegramId: number): Promise<boolean> {
  const [admin] = await db
    .select({ id: adminsTable.id, isActive: adminsTable.isActive })
    .from(adminsTable)
    .where(eq(adminsTable.telegramId, telegramId));
  return !!(admin?.isActive);
}

export type VerifyOtpResult =
  | { status: "ok"; adminId: number; role: string; isMain: boolean }
  | { status: "not_found" }
  | { status: "locked"; attemptsLeft: 0 }
  | { status: "wrong"; attemptsLeft: number }
  | { status: "expired" };

/**
 * Validate a 6-digit OTP for the sub-admin registered with the given
 * Telegram ID. On success clears the OTP and stamps lastLoginAt. On failure
 * atomically increments the attempt counter and locks the account after
 * OTP_MAX_ATTEMPTS misses (single UPDATE — concurrent wrong attempts cannot
 * undercount failures).
 */
export async function verifyOtp(telegramId: number, otp: string): Promise<VerifyOtpResult> {
  const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.telegramId, telegramId));
  if (!admin) return { status: "not_found" };
  if (!admin.isActive) return { status: "locked", attemptsLeft: 0 };

  // OTP lockout.
  if (admin.otpLockedUntil && admin.otpLockedUntil > new Date()) {
    return { status: "locked", attemptsLeft: 0 };
  }

  // No OTP issued or already expired.
  if (!admin.otpHash || !admin.otpExpiresAt) {
    return { status: "expired" };
  }
  if (admin.otpExpiresAt < new Date()) {
    await db.update(adminsTable).set({ otpHash: null, otpExpiresAt: null }).where(eq(adminsTable.id, admin.id));
    return { status: "expired" };
  }

  // Timing-safe compare.
  const candidateHash = hashPassword(otp.trim());
  const a = Buffer.from(admin.otpHash);
  const b = Buffer.from(candidateHash);
  let match = false;
  if (a.length === b.length) match = crypto.timingSafeEqual(a, b);

  if (match) {
    await db.update(adminsTable).set({
      otpHash: null,
      otpExpiresAt: null,
      otpAttempts: 0,
      otpLockedUntil: null,
      lastLoginAt: new Date(),
    }).where(eq(adminsTable.id, admin.id));
    return { status: "ok", adminId: admin.id, role: admin.role, isMain: admin.isMain };
  }

  // Wrong OTP — atomically increment attempts and lock after threshold.
  // Single UPDATE so concurrent wrong submissions cannot skip the lockout.
  const lockUntilIso = new Date(Date.now() + OTP_LOCK_MS).toISOString();
  const [updated] = await db.update(adminsTable).set({
    otpAttempts: sql`${adminsTable.otpAttempts} + 1`,
    otpLockedUntil: sql`CASE WHEN ${adminsTable.otpAttempts} + 1 >= ${OTP_MAX_ATTEMPTS} THEN ${lockUntilIso}::timestamptz ELSE ${adminsTable.otpLockedUntil} END`,
    otpHash: sql`CASE WHEN ${adminsTable.otpAttempts} + 1 >= ${OTP_MAX_ATTEMPTS} THEN NULL ELSE ${adminsTable.otpHash} END`,
    otpExpiresAt: sql`CASE WHEN ${adminsTable.otpAttempts} + 1 >= ${OTP_MAX_ATTEMPTS} THEN NULL ELSE ${adminsTable.otpExpiresAt} END`,
  }).where(eq(adminsTable.id, admin.id)).returning({
    otpAttempts: adminsTable.otpAttempts,
    otpLockedUntil: adminsTable.otpLockedUntil,
  });

  const locked = !!(updated!.otpLockedUntil && updated!.otpLockedUntil > new Date());
  const attemptsLeft = Math.max(0, OTP_MAX_ATTEMPTS - updated!.otpAttempts);
  return locked
    ? { status: "locked", attemptsLeft: 0 }
    : { status: "wrong", attemptsLeft };
}
