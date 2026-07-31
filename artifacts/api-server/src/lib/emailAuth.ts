/**
 * Email+password authentication logic.
 *
 * Covers:
 * - Registration (send 6-digit verification code, then complete profile + password)
 * - Login (email + password)
 * - Password reset (send reset link, apply new password via token)
 * - Change password (require old password)
 *
 * Passwords are hashed with Node.js `crypto.scrypt` (no extra deps).
 * Verification codes and reset tokens are stored as SHA-256 hashes.
 */

import crypto from "node:crypto";
import { and, eq, gt, isNull, isNotNull } from "drizzle-orm";
import { db, emailUsersTable } from "@workspace/db";
import { logger } from "./logger";

const VERIFY_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

// ---------------------------------------------------------------------------
// Registration rate limiter (in-memory, per email)
// ---------------------------------------------------------------------------

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_LIMIT_MAX = 3; // max requests per window

interface RateLimitEntry {
  count: number;
  windowStart: number;
}

const registrationRateLimit = new Map<string, RateLimitEntry>();

/**
 * Check and record a code-request attempt for the given email.
 * Returns null if allowed, or the number of seconds to wait if rate-limited.
 */
function checkRegistrationRateLimit(email: string): number | null {
  const key = email.toLowerCase();
  const now = Date.now();
  const entry = registrationRateLimit.get(key);

  if (!entry || now - entry.windowStart >= RATE_LIMIT_WINDOW_MS) {
    // New window
    registrationRateLimit.set(key, { count: 1, windowStart: now });
    return null;
  }

  if (entry.count >= RATE_LIMIT_MAX) {
    const retryAfterMs = RATE_LIMIT_WINDOW_MS - (now - entry.windowStart);
    return Math.ceil(retryAfterMs / 1000);
  }

  entry.count += 1;
  return null;
}

// ---------------------------------------------------------------------------
// Password hashing (scrypt)
// ---------------------------------------------------------------------------

/** Hash a password with a random salt. Returns `salt:hash` (both hex). */
export function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, hash) => {
      if (err) reject(err);
      else resolve(`${salt}:${hash.toString("hex")}`);
    });
  });
}

/** Verify a password against a stored `salt:hash` string. */
export function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, computed) => {
      if (err) reject(err);
      else {
        try {
          resolve(crypto.timingSafeEqual(Buffer.from(hash, "hex"), computed));
        } catch {
          resolve(false);
        }
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Code / token helpers
// ---------------------------------------------------------------------------

function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function generateSixDigitCode(): string {
  const n = crypto.randomInt(100000, 1000000);
  return String(n);
}

function generateResetToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export type StartRegistrationResult =
  | { status: "ok"; codeForDev?: string }
  | { status: "already_verified" }
  | { status: "rate_limited"; retryAfterSeconds: number };

/**
 * Start (or restart) registration for an email address:
 * - If already fully verified → return `already_verified`.
 * - If a pending row exists → overwrite the verification code.
 * - Otherwise → create a new pending row.
 *
 * Returns the plaintext code so the caller can send it via email.
 * In dev (no RESEND_API_KEY) the code is also returned for debugging.
 */
export async function startRegistration(email: string): Promise<{ status: "ok"; plainCode: string } | { status: "already_verified" } | { status: "rate_limited"; retryAfterSeconds: number }> {
  const retryAfter = checkRegistrationRateLimit(email);
  if (retryAfter !== null) {
    return { status: "rate_limited", retryAfterSeconds: retryAfter };
  }

  const [existing] = await db
    .select({ id: emailUsersTable.id, emailVerifiedAt: emailUsersTable.emailVerifiedAt })
    .from(emailUsersTable)
    .where(eq(emailUsersTable.email, email.toLowerCase()))
    .limit(1);

  if (existing?.emailVerifiedAt) {
    return { status: "already_verified" };
  }

  const plainCode = generateSixDigitCode();
  const hashedCode = sha256(plainCode);
  const expiry = new Date(Date.now() + VERIFY_CODE_TTL_MS);

  if (existing) {
    await db.update(emailUsersTable)
      .set({ emailVerifyCode: hashedCode, emailVerifyExpiry: expiry })
      .where(eq(emailUsersTable.id, existing.id));
  } else {
    await db.insert(emailUsersTable).values({
      email: email.toLowerCase(),
      emailVerifyCode: hashedCode,
      emailVerifyExpiry: expiry,
    });
  }

  return { status: "ok", plainCode };
}

// ---------------------------------------------------------------------------
// Email verification (complete registration)
// ---------------------------------------------------------------------------

export type CompleteRegistrationResult =
  | { status: "ok"; userId: number; email: string; displayName: string | null }
  | { status: "not_found" }
  | { status: "already_verified" }
  | { status: "wrong_code" }
  | { status: "expired" };

export async function completeRegistration(
  email: string,
  code: string,
  displayName: string,
  username: string | undefined,
  age: number | undefined,
  password: string,
): Promise<CompleteRegistrationResult> {
  const [user] = await db
    .select()
    .from(emailUsersTable)
    .where(eq(emailUsersTable.email, email.toLowerCase()))
    .limit(1);

  if (!user) return { status: "not_found" };
  if (user.emailVerifiedAt) return { status: "already_verified" };
  if (!user.emailVerifyCode || !user.emailVerifyExpiry) return { status: "not_found" };

  if (user.emailVerifyExpiry.getTime() < Date.now()) return { status: "expired" };

  const expectedHash = user.emailVerifyCode;
  if (!crypto.timingSafeEqual(Buffer.from(sha256(code)), Buffer.from(expectedHash))) {
    return { status: "wrong_code" };
  }

  const passwordHash = await hashPassword(password);
  const referralCode = crypto.randomBytes(6).toString("hex");

  const [updated] = await db.update(emailUsersTable)
    .set({
      emailVerifiedAt: new Date(),
      emailVerifyCode: null,
      emailVerifyExpiry: null,
      passwordHash,
      displayName: displayName.trim() || null,
      username: username?.trim() || null,
      age: age ?? null,
      referralCode,
      lastSeenAt: new Date(),
    })
    .where(and(eq(emailUsersTable.id, user.id), isNull(emailUsersTable.emailVerifiedAt)))
    .returning({ id: emailUsersTable.id, email: emailUsersTable.email, displayName: emailUsersTable.displayName });

  if (!updated) return { status: "already_verified" };

  return { status: "ok", userId: updated.id, email: updated.email, displayName: updated.displayName };
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

export type EmailLoginResult =
  | { status: "ok"; userId: number; email: string; displayName: string | null; username: string | null; appLanguage: string | null }
  | { status: "not_found" }
  | { status: "not_verified" }
  | { status: "wrong_password" }
  | { status: "banned"; reason: string | null };

export async function loginWithEmail(email: string, password: string): Promise<EmailLoginResult> {
  const [user] = await db
    .select()
    .from(emailUsersTable)
    .where(eq(emailUsersTable.email, email.toLowerCase()))
    .limit(1);

  if (!user || !user.emailVerifiedAt) {
    if (!user) return { status: "not_found" };
    return { status: "not_verified" };
  }

  if (!user.passwordHash) return { status: "not_found" };

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) return { status: "wrong_password" };

  if (user.isBanned) return { status: "banned", reason: user.bannedReason };

  await db.update(emailUsersTable)
    .set({ lastSeenAt: new Date() })
    .where(eq(emailUsersTable.id, user.id));

  return {
    status: "ok",
    userId: user.id,
    email: user.email,
    displayName: user.displayName,
    username: user.username,
    appLanguage: user.appLanguage,
  };
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------

/**
 * Generate a password-reset token, store it (hashed), and return the plaintext
 * token so the caller can embed it in the reset link.
 * Returns null if the email is not found or not verified.
 */
export async function startPasswordReset(email: string): Promise<string | null> {
  const [user] = await db
    .select({ id: emailUsersTable.id, emailVerifiedAt: emailUsersTable.emailVerifiedAt })
    .from(emailUsersTable)
    .where(and(eq(emailUsersTable.email, email.toLowerCase()), isNotNull(emailUsersTable.emailVerifiedAt)))
    .limit(1);

  if (!user) return null;

  const plainToken = generateResetToken();
  const hashedToken = sha256(plainToken);
  const expiry = new Date(Date.now() + RESET_TOKEN_TTL_MS);

  await db.update(emailUsersTable)
    .set({ passwordResetToken: hashedToken, passwordResetExpiry: expiry })
    .where(eq(emailUsersTable.id, user.id));

  return plainToken;
}

export type ResetPasswordResult = "ok" | "not_found" | "expired";

/** Apply a new password using a reset token. Clears the token on success. */
export async function applyPasswordReset(plainToken: string, newPassword: string): Promise<ResetPasswordResult> {
  const hashedToken = sha256(plainToken);
  const [user] = await db
    .select({ id: emailUsersTable.id, passwordResetExpiry: emailUsersTable.passwordResetExpiry })
    .from(emailUsersTable)
    .where(eq(emailUsersTable.passwordResetToken, hashedToken))
    .limit(1);

  if (!user || !user.passwordResetExpiry) return "not_found";
  if (user.passwordResetExpiry.getTime() < Date.now()) return "expired";

  const passwordHash = await hashPassword(newPassword);
  await db.update(emailUsersTable)
    .set({ passwordHash, passwordResetToken: null, passwordResetExpiry: null })
    .where(eq(emailUsersTable.id, user.id));

  return "ok";
}

// ---------------------------------------------------------------------------
// Change password (authenticated)
// ---------------------------------------------------------------------------

export type ChangePasswordResult =
  | { status: "ok" }
  | { status: "not_found" }
  | { status: "wrong_old_password" };

export async function changeEmailUserPassword(
  emailUserId: number,
  oldPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  const [user] = await db
    .select({ id: emailUsersTable.id, passwordHash: emailUsersTable.passwordHash })
    .from(emailUsersTable)
    .where(eq(emailUsersTable.id, emailUserId))
    .limit(1);

  if (!user || !user.passwordHash) return { status: "not_found" };

  const ok = await verifyPassword(oldPassword, user.passwordHash);
  if (!ok) return { status: "wrong_old_password" };

  const passwordHash = await hashPassword(newPassword);
  await db.update(emailUsersTable)
    .set({ passwordHash })
    .where(eq(emailUsersTable.id, emailUserId));

  return { status: "ok" };
}

// ---------------------------------------------------------------------------
// Email change (authenticated)
// ---------------------------------------------------------------------------

const EMAIL_CHANGE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export type StartEmailChangeResult =
  | { status: "ok"; plainCode: string }
  | { status: "same_email" }
  | { status: "email_taken" }
  | { status: "rate_limited"; retryAfterSeconds: number };

/**
 * Begin an email-address change for an already-authenticated email user.
 * - Rejects if `newEmail` is the same as the current one.
 * - Rejects if `newEmail` is already registered by a verified account.
 * - Stores a hashed 6-digit code against `pendingEmail` / `emailChangeCode` / `emailChangeExpiry`.
 * - Returns the plaintext code so the caller can send it to the new address.
 */
export async function startEmailChange(
  emailUserId: number,
  newEmail: string,
): Promise<StartEmailChangeResult> {
  const normalised = newEmail.toLowerCase().trim();

  const retryAfter = checkRegistrationRateLimit(normalised);
  if (retryAfter !== null) {
    return { status: "rate_limited", retryAfterSeconds: retryAfter };
  }

  // Load the current user row.
  const [user] = await db
    .select({ id: emailUsersTable.id, email: emailUsersTable.email })
    .from(emailUsersTable)
    .where(and(eq(emailUsersTable.id, emailUserId), isNotNull(emailUsersTable.emailVerifiedAt)))
    .limit(1);

  if (!user) return { status: "rate_limited", retryAfterSeconds: 60 }; // user not found / not verified

  if (user.email === normalised) return { status: "same_email" };

  // Check whether the target email is already used by ANY row (verified or not).
  // The `email` column has a unique constraint across all rows, so an unverified
  // pending-registration row would cause a DB constraint error if we tried to
  // assign it. Return a deterministic `email_taken` instead.
  const [conflict] = await db
    .select({ id: emailUsersTable.id })
    .from(emailUsersTable)
    .where(eq(emailUsersTable.email, normalised))
    .limit(1);

  if (conflict) return { status: "email_taken" };

  const plainCode = generateSixDigitCode();
  const hashedCode = sha256(plainCode);
  const expiry = new Date(Date.now() + EMAIL_CHANGE_TTL_MS);

  await db.update(emailUsersTable)
    .set({ pendingEmail: normalised, emailChangeCode: hashedCode, emailChangeExpiry: expiry })
    .where(eq(emailUsersTable.id, emailUserId));

  return { status: "ok", plainCode };
}

export type ConfirmEmailChangeResult =
  | { status: "ok"; newEmail: string }
  | { status: "not_found" }
  | { status: "no_pending" }
  | { status: "expired" }
  | { status: "wrong_code" }
  | { status: "email_taken" };

/**
 * Confirm the email change by verifying the code sent to the new address.
 * On success the `email` column is updated to `pendingEmail` and the pending
 * fields are cleared. Returns the new email so the caller can refresh the session.
 */
export async function confirmEmailChange(
  emailUserId: number,
  code: string,
): Promise<ConfirmEmailChangeResult> {
  const [user] = await db
    .select({
      id: emailUsersTable.id,
      pendingEmail: emailUsersTable.pendingEmail,
      emailChangeCode: emailUsersTable.emailChangeCode,
      emailChangeExpiry: emailUsersTable.emailChangeExpiry,
    })
    .from(emailUsersTable)
    .where(and(eq(emailUsersTable.id, emailUserId), isNotNull(emailUsersTable.emailVerifiedAt)))
    .limit(1);

  if (!user) return { status: "not_found" };
  if (!user.pendingEmail || !user.emailChangeCode || !user.emailChangeExpiry) {
    return { status: "no_pending" };
  }
  if (user.emailChangeExpiry.getTime() < Date.now()) return { status: "expired" };

  if (!crypto.timingSafeEqual(Buffer.from(sha256(code)), Buffer.from(user.emailChangeCode))) {
    return { status: "wrong_code" };
  }

  // Guard against a race where ANY row (verified or unverified) grabbed the
  // target email between startEmailChange and confirmEmailChange.
  const [conflict] = await db
    .select({ id: emailUsersTable.id })
    .from(emailUsersTable)
    .where(eq(emailUsersTable.email, user.pendingEmail))
    .limit(1);

  if (conflict && conflict.id !== emailUserId) return { status: "email_taken" };

  try {
    await db.update(emailUsersTable)
      .set({
        email: user.pendingEmail,
        pendingEmail: null,
        emailChangeCode: null,
        emailChangeExpiry: null,
      })
      .where(eq(emailUsersTable.id, emailUserId));
  } catch (err: unknown) {
    // A DB unique-constraint violation means another row acquired the email
    // address in the narrow window between the conflict check above and this
    // write. Return email_taken rather than a 500.
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("unique") || msg.includes("duplicate")) {
      return { status: "email_taken" };
    }
    throw err;
  }

  return { status: "ok", newEmail: user.pendingEmail };
}

// ---------------------------------------------------------------------------
// Look up email user by ID (for session hydration)
// ---------------------------------------------------------------------------

export async function getEmailUserById(id: number) {
  const [user] = await db
    .select()
    .from(emailUsersTable)
    .where(and(eq(emailUsersTable.id, id), isNotNull(emailUsersTable.emailVerifiedAt)))
    .limit(1);
  return user ?? null;
}

logger.debug("emailAuth module loaded");
