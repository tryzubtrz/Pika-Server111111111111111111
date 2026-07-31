import { Router, type IRouter, type Request, type Response } from "express";
import {
  AdminLoginBody,
  AdminLoginResponse,
  GetAdminSessionResponse,
  GetAdminCaptchaResponse,
} from "@workspace/api-zod";
import { generateCaptcha, verifyCaptcha } from "../lib/captcha";
import { TelegramLoginBody, TelegramLoginResponse, GetUserSessionResponse } from "@workspace/api-zod";
import { ADMIN_SESSION_COOKIE, verifyAdminSession, adminSessionValue, isMainAdminSession, getAdminContext } from "../middlewares/adminAuth";
import {
  USER_SESSION_COOKIE,
  EMAIL_SESSION_COOKIE,
  validateInitData,
  getTelegramUserFromRequest,
  getEmailUserFromRequest,
  setEmailSession,
  clearEmailSession,
  requireTelegramUser,
} from "../middlewares/telegramAuth";
import { db, usersTable, adminsTable, emailUsersTable, settingsTable } from "@workspace/db";
import { and, eq, isNull } from "drizzle-orm";
import { randomUUID, createHash } from "crypto";
import { verifyTempPassword, generatePasswordForOwner } from "../lib/adminPassword";
import { OWNER_TELEGRAM_ID, sendMessage, getBotToken, getOwnerTelegramId, getBotUsername, verifyTelegramLoginWidget } from "../lib/telegramApi";
import { verifySubAdminLogin, requestOtp, verifyOtp, isOtpEligible } from "../lib/subAdminLogin";
import { getOrCreateReferralCode, resolveReferrer } from "../lib/referrals";
import {
  startRegistration,
  completeRegistration,
  loginWithEmail,
  startPasswordReset,
  applyPasswordReset,
  getEmailUserById,
} from "../lib/emailAuth";
import { sendEmail } from "../lib/sendEmail";
import { verificationCodeEmail, passwordResetEmail } from "../lib/emailTemplates";
import { getAuthMode, setAuthMode } from "../lib/features";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// A fresh CAPTCHA challenge for the admin login screen. Stateless — the answer
// is bound into the returned token (see lib/captcha), so nothing is stored.
router.get("/admin/captcha", (_req, res): void => {
  res.json(GetAdminCaptchaResponse.parse(generateCaptcha()));
});

router.post("/admin/login", async (req, res): Promise<void> => {
  const body = req.body as {
    password?: string;
    username?: string;
    captchaToken?: string;
    captchaAnswer?: string;
  };

  // CAPTCHA gate FIRST — applies to BOTH the main-admin and sub-admin paths, so
  // an automated password/username brute-force can't skip it.
  if (!verifyCaptcha(body.captchaToken, body.captchaAnswer)) {
    res.status(400).json({ ...AdminLoginResponse.parse({ authenticated: false }), code: "captcha" });
    return;
  }

  // Sub-admin login (username + password) — shared lockout policy (see lib).
  if (body.username) {
    const result = await verifySubAdminLogin(body.username, body.password ?? "");

    if (result.status === "ok") {
      res.cookie(ADMIN_SESSION_COOKIE, adminSessionValue({ subId: result.adminId }), {
        httpOnly: true,
        signed: true,
        sameSite: "lax",
        maxAge: COOKIE_MAX_AGE_MS,
      });
      res.json(AdminLoginResponse.parse({ authenticated: true }));
      return;
    }

    // Unknown username — respond like a wrong password (don't reveal existence).
    if (result.status === "unknown") {
      res.status(401).json(AdminLoginResponse.parse({ authenticated: false }));
      return;
    }

    if (result.status === "locked") {
      res.status(403).json(AdminLoginResponse.parse({ authenticated: false, locked: true, attemptsLeft: 0 }));
      return;
    }

    res.status(401).json(
      AdminLoginResponse.parse({
        authenticated: false,
        locked: false,
        attemptsLeft: result.attemptsLeft,
      }),
    );
    return;
  }

  // Main admin login (password only) — the ONLY accepted credential is the
  // on-demand one-time password generated via the bot's "Password" button.
  // It is valid for 5 minutes and a single login, then consumed. There is no
  // static or daily fallback password by design.
  const { password } = AdminLoginBody.parse(req.body);
  // Trim whitespace — pasting from Telegram on mobile often adds a stray leading/
  // trailing space or newline, which would otherwise fail the exact hash compare.
  const tempOk = await verifyTempPassword(password.trim());
  if (!tempOk) {
    res.status(401).json(AdminLoginResponse.parse({ authenticated: false }));
    return;
  }

  res.cookie(ADMIN_SESSION_COOKIE, adminSessionValue("main"), {
    httpOnly: true,
    signed: true,
    sameSite: "lax",
    maxAge: COOKIE_MAX_AGE_MS,
  });
  res.json(AdminLoginResponse.parse({ authenticated: true }));
});

router.post("/admin/logout", (_req, res): void => {
  res.clearCookie(ADMIN_SESSION_COOKIE);
  res.json(AdminLoginResponse.parse({ authenticated: false }));
});

router.get("/admin/session", async (req, res): Promise<void> => {
  const ctx = await getAdminContext(req);
  const effectivelyMain = ctx?.kind === "main" || (ctx?.kind === "sub" && ctx.isMain);
  res.json(
    GetAdminSessionResponse.parse({
      authenticated: ctx !== null,
      isMain: effectivelyMain ?? false,
      role: ctx === null ? undefined : ctx.kind === "main" ? "main" : ctx.role,
    }),
  );
});

// ---------------------------------------------------------------------------
// Sub-admin Telegram OTP login
// ---------------------------------------------------------------------------

/**
 * POST /admin/otp-eligible — check whether the calling Telegram user is
 * registered as an active sub-admin without revealing any account details.
 * Used by the frontend to decide whether to render the OTP login section.
 */
router.post("/admin/otp-eligible", async (req, res): Promise<void> => {
  const { initData } = req.body as { initData?: string };
  if (!initData) { res.json({ eligible: false }); return; }
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) { res.json({ eligible: false }); return; }
  const user = validateInitData(initData, botToken);
  if (!user) { res.json({ eligible: false }); return; }
  const eligible = await isOtpEligible(user.id);
  res.json({ eligible });
});

/**
 * POST /admin/generate-otp — like request-otp, but returns the plaintext code
 * IN the response so the Mini App can display it directly (no bot DM needed —
 * works in dev too). The caller is identified via Telegram initData, so only
 * the registered sub-admin themselves can see their own code. Same OTP store,
 * TTL, cooldown and lockout as the DM flow; the code is entered on the admin
 * login page via the existing verify-otp endpoint.
 */
router.post("/admin/generate-otp", async (req, res): Promise<void> => {
  const { initData } = req.body as { initData?: string };
  if (!initData) {
    res.status(400).json({ error: "initData required" });
    return;
  }
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    res.status(500).json({ error: "Bot not configured" });
    return;
  }
  // Tight replay window: the OTP is returned in the response body, so the
  // initData proving the caller's identity must be fresh (minutes, not the
  // default 24h) — a leaked/replayed old initData must not yield a live code.
  const user = validateInitData(initData, botToken, 300);
  if (!user) {
    res.status(401).json({ error: "Invalid initData" });
    return;
  }

  const result = await requestOtp(user.id);

  if (result.status === "not_found" || result.status === "disabled") {
    res.status(403).json({ error: "Not a registered sub-admin or account is disabled" });
    return;
  }
  if (result.status === "locked") {
    res.status(429).json({ error: "Account locked", lockedUntil: result.lockedUntil });
    return;
  }
  if (result.status === "cooldown") {
    res.status(429).json({ error: "Code already issued", cooldownSeconds: result.cooldownSeconds });
    return;
  }

  res.json({
    password: result.otp,
    expiresAt: new Date(Date.now() + result.cooldownSeconds * 1000).toISOString(),
  });
});

/**
 * POST /admin/request-otp — identify caller via Telegram initData, generate a
 * 6-digit OTP, store it hashed, and send the plaintext to their Telegram DM.
 * Rate-limited to one live OTP per account (2-minute window).
 */
router.post("/admin/request-otp", async (req, res): Promise<void> => {
  const { initData } = req.body as { initData?: string };
  if (!initData) {
    res.status(400).json({ error: "initData required" });
    return;
  }
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    res.status(500).json({ error: "Bot not configured" });
    return;
  }
  const user = validateInitData(initData, botToken);
  if (!user) {
    res.status(401).json({ error: "Invalid initData" });
    return;
  }

  const result = await requestOtp(user.id);

  if (result.status === "not_found" || result.status === "disabled") {
    res.status(403).json({ error: "Not a registered sub-admin or account is disabled" });
    return;
  }
  if (result.status === "locked") {
    res.status(429).json({ error: "Account locked", lockedUntil: result.lockedUntil });
    return;
  }
  if (result.status === "cooldown") {
    res.status(429).json({ error: "OTP already sent", cooldownSeconds: result.cooldownSeconds });
    return;
  }

  const delivered = await sendMessage(
    user.id,
    `🔐 Your one-time admin code: <b>${result.otp}</b>\n\nValid for 2 minutes. Do not share this code.`,
  );

  if (!delivered) {
    // Telegram delivery failed — clear the OTP so the cooldown doesn't trap
    // the user and the code is never left in a "generated but undelivered" state.
    await db.update(adminsTable)
      .set({ otpHash: null, otpExpiresAt: null, otpAttempts: 0 })
      .where(eq(adminsTable.telegramId, user.id));
    res.status(502).json({ error: "Failed to deliver OTP via Telegram. Please try again." });
    return;
  }

  res.json({ sent: true, cooldownSeconds: result.cooldownSeconds });
});

/**
 * POST /admin/verify-otp — verify the 6-digit OTP sent to the sub-admin's
 * Telegram. On success creates an admin session cookie identical to the
 * regular sub-admin login path.
 */
router.post("/admin/verify-otp", async (req, res): Promise<void> => {
  const { initData, otp } = req.body as { initData?: string; otp?: string };
  if (!initData || !otp) {
    res.status(400).json({ ...AdminLoginResponse.parse({ authenticated: false }), code: "invalid" });
    return;
  }
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    res.status(500).json(AdminLoginResponse.parse({ authenticated: false }));
    return;
  }
  const user = validateInitData(initData, botToken);
  if (!user) {
    res.status(401).json(AdminLoginResponse.parse({ authenticated: false }));
    return;
  }

  const result = await verifyOtp(user.id, otp);

  if (result.status === "not_found") {
    res.status(401).json(AdminLoginResponse.parse({ authenticated: false }));
    return;
  }
  if (result.status === "locked") {
    res.status(403).json(AdminLoginResponse.parse({ authenticated: false, locked: true, attemptsLeft: 0 }));
    return;
  }
  if (result.status === "expired" || result.status === "wrong") {
    const attemptsLeft = result.status === "wrong" ? result.attemptsLeft : 0;
    res.status(401).json(AdminLoginResponse.parse({ authenticated: false, locked: false, attemptsLeft }));
    return;
  }

  res.cookie(ADMIN_SESSION_COOKIE, adminSessionValue({ subId: result.adminId }), {
    httpOnly: true,
    signed: true,
    sameSite: "lax",
    maxAge: COOKIE_MAX_AGE_MS,
  });
  res.json(AdminLoginResponse.parse({ authenticated: true }));
});

// ---------------------------------------------------------------------------
// Telegram WebApp auth
// ---------------------------------------------------------------------------

router.post("/auth/telegram", async (req, res): Promise<void> => {
  // In email_only mode, block Telegram auth to enforce the policy.
  const authMode = await getAuthMode();
  if (authMode === "email_only") {
    res.status(403).json({ code: "auth_mode", error: "Telegram auth is disabled. Please use email login." });
    return;
  }

  const { initData } = TelegramLoginBody.parse(req.body);
  const botToken = await getBotToken();

  if (!botToken) {
    res.status(500).json(TelegramLoginResponse.parse({ authenticated: false }));
    return;
  }

  const user = validateInitData(initData, botToken);
  if (!user) {
    res.status(401).json(TelegramLoginResponse.parse({ authenticated: false }));
    return;
  }

  // Upsert user in DB
  const now = new Date();
  const [dbUser] = await db
    .insert(usersTable)
    .values({
      telegramId: user.id,
      username: user.username ?? null,
      firstName: user.first_name ?? null,
      lastName: user.last_name ?? null,
      languageCode: user.language_code ?? null,
      photoUrl: user.photo_url ?? null,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: usersTable.telegramId,
      set: {
        username: user.username ?? null,
        firstName: user.first_name ?? null,
        lastName: user.last_name ?? null,
        languageCode: user.language_code ?? null,
        photoUrl: user.photo_url ?? null,
        lastSeenAt: now,
      },
    })
    .returning();

  const isBanned = dbUser?.isBanned ?? false;

  // Ensure the user has a referral code to share.
  await getOrCreateReferralCode(user.id);

  // Referral attribution: if the app was opened via `?startapp=<code>` and this
  // user hasn't been attributed to anyone yet, link them to the referrer. Set
  // once (guarded by `referred_by IS NULL`), never self-refer.
  const startParam = new URLSearchParams(initData).get("start_param");
  if (startParam && dbUser && dbUser.referredBy == null) {
    const referrerId = await resolveReferrer(startParam);
    if (referrerId != null && referrerId !== user.id) {
      await db
        .update(usersTable)
        .set({ referredBy: referrerId })
        .where(and(eq(usersTable.telegramId, user.id), isNull(usersTable.referredBy)));
    }
  }

  res.cookie(USER_SESSION_COOKIE, JSON.stringify(user), {
    httpOnly: true,
    signed: true,
    sameSite: "lax",
    maxAge: COOKIE_MAX_AGE_MS,
  });

  res.json(
    TelegramLoginResponse.parse({
      authenticated: true,
      isBanned,
      bannedReason: dbUser?.bannedReason ?? undefined,
      user: {
        telegramId: user.id,
        username: user.username ?? null,
        firstName: user.first_name ?? null,
        lastName: user.last_name ?? null,
        languageCode: user.language_code ?? null,
        photoUrl: user.photo_url ?? null,
        notificationsEnabled: dbUser?.notificationsEnabled ?? false,
      },
    }),
  );
});

router.post("/auth/logout", (_req, res): void => {
  res.clearCookie(USER_SESSION_COOKIE, { sameSite: "lax" });
  clearEmailSession(res);
  res.json(TelegramLoginResponse.parse({ authenticated: false }));
});

router.get("/auth/me", async (req, res): Promise<void> => {
  // Check email session first.
  const emailSession = getEmailUserFromRequest(req);
  if (emailSession) {
    const emailUser = await getEmailUserById(emailSession.id);
    if (!emailUser || !emailUser.emailVerifiedAt) {
      clearEmailSession(res);
      res.json(GetUserSessionResponse.parse({ authenticated: false }));
      return;
    }
    if (emailUser.isBanned) {
      res.json(
        GetUserSessionResponse.parse({
          authenticated: true,
          isBanned: true,
          bannedReason: emailUser.bannedReason ?? undefined,
          user: {
            telegramId: 0,
            email: emailUser.email,
            displayName: emailUser.displayName ?? null,
            username: emailUser.username ?? null,
            firstName: emailUser.displayName ?? null,
            lastName: null,
            languageCode: emailUser.appLanguage ?? null,
            photoUrl: null,
            notificationsEnabled: false,
            isOwner: false,
            authType: "email",
          },
        }),
      );
      return;
    }
    res.json(
      GetUserSessionResponse.parse({
        authenticated: true,
        isBanned: false,
        user: {
          telegramId: 0,
          email: emailUser.email,
          displayName: emailUser.displayName ?? null,
          username: emailUser.username ?? null,
          firstName: emailUser.displayName ?? emailUser.username ?? emailUser.email,
          lastName: null,
          languageCode: emailUser.appLanguage ?? null,
          photoUrl: null,
          notificationsEnabled: false,
          isOwner: false,
          authType: "email",
        },
      }),
    );
    return;
  }

  const user = getTelegramUserFromRequest(req);
  if (!user) {
    res.json(GetUserSessionResponse.parse({ authenticated: false }));
    return;
  }

  // Re-read ban state from DB so a user banned after login is blocked on next load.
  const [dbUser] = await db.select().from(usersTable).where(eq(usersTable.telegramId, user.id));

  // Admin UI gate: the owner or any active admins-table row for this Telegram ID.
  const ownerTelegramId = await getOwnerTelegramId();
  const isOwner = String(user.id) === ownerTelegramId;
  let isAdmin = isOwner;
  if (!isAdmin) {
    const [adminRow] = await db
      .select({ id: adminsTable.id })
      .from(adminsTable)
      .where(and(eq(adminsTable.telegramId, user.id), eq(adminsTable.isActive, true)));
    isAdmin = Boolean(adminRow);
  }

  res.json(
    GetUserSessionResponse.parse({
      authenticated: true,
      isBanned: dbUser?.isBanned ?? false,
      bannedReason: dbUser?.bannedReason ?? undefined,
      user: {
        telegramId: user.id,
        username: user.username ?? null,
        firstName: user.first_name ?? null,
        lastName: user.last_name ?? null,
        languageCode: user.language_code ?? null,
        photoUrl: user.photo_url ?? null,
        notificationsEnabled: dbUser?.notificationsEnabled ?? false,
        isOwner,
        isAdmin,
        authType: "telegram",
      },
    }),
  );
});

// ---------------------------------------------------------------------------
// Public: auth mode
// ---------------------------------------------------------------------------

/** Get the current auth mode (public — used by the frontend LoginGate). */
router.get("/auth/mode", async (_req, res): Promise<void> => {
  const authMode = await getAuthMode();
  res.json({ authMode });
});

// ---------------------------------------------------------------------------
// Email auth endpoints
// ---------------------------------------------------------------------------

/** Step 1: send a 6-digit verification code to the given email. */
router.post("/auth/register", async (req, res): Promise<void> => {
  const authMode = await getAuthMode();
  if (authMode === "telegram_only") {
    res.status(403).json({ code: "auth_mode", error: "Email auth is disabled. Please use Telegram." });
    return;
  }

  const { email } = req.body as { email?: string };
  if (!email || typeof email !== "string" || !email.includes("@")) {
    res.status(400).json({ error: "Invalid email" });
    return;
  }

  const result = await startRegistration(email.trim());

  if (result.status === "already_verified") {
    res.status(409).json({ code: "already_exists", error: "An account with this email already exists." });
    return;
  }

  if (result.status === "rate_limited") {
    res.status(429).json({
      code: "rate_limited",
      error: "Too many code requests. Please wait before requesting another code.",
      retryAfterSeconds: result.retryAfterSeconds,
    });
    return;
  }

  // Send verification code via email.
  const appName = process.env.APP_NAME ?? "PikaDrop";
  const sent = await sendEmail(
    email.trim(),
    `${appName} — Your verification code`,
    verificationCodeEmail({ appName, code: result.plainCode, expiresMinutes: 10 }),
  );

  if (!sent) {
    // Dev fallback: log the code so developers can use it without Resend.
    logger.info({ email: email.trim(), code: result.plainCode }, "Email not sent (RESEND_API_KEY missing) — code logged for dev");
  }

  // Expose the code only in non-production dev environments so developers can
  // test without a mail provider. Never send it back in production.
  const isProduction = process.env.NODE_ENV === "production" || !!process.env.REPLIT_DEPLOYMENT;
  res.json({ sent, codeForDev: (sent || isProduction) ? undefined : result.plainCode });
});

/** Step 2: verify the code + complete profile and create the session. */
router.post("/auth/verify-email", async (req, res): Promise<void> => {
  const authMode = await getAuthMode();
  if (authMode === "telegram_only") {
    res.status(403).json({ code: "auth_mode", error: "Email auth is disabled." });
    return;
  }

  const { email, code, displayName, username, age, password } = req.body as {
    email?: string;
    code?: string;
    displayName?: string;
    username?: string;
    age?: number;
    password?: string;
  };

  if (!email || !code || !password || !displayName) {
    res.status(400).json({ error: "Missing required fields" });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ code: "weak_password", error: "Password must be at least 8 characters" });
    return;
  }

  const result = await completeRegistration(
    email.trim(),
    code.trim(),
    displayName.trim(),
    username?.trim(),
    typeof age === "number" ? age : undefined,
    password,
  );

  switch (result.status) {
    case "not_found":
      res.status(404).json({ code: "not_found", error: "No pending registration for this email." });
      return;
    case "already_verified":
      res.status(409).json({ code: "already_exists", error: "Account already exists." });
      return;
    case "wrong_code":
      res.status(400).json({ code: "wrong_code", error: "Incorrect verification code." });
      return;
    case "expired":
      res.status(400).json({ code: "expired", error: "Verification code has expired. Please register again." });
      return;
    case "ok":
      setEmailSession(res, { id: result.userId, email: result.email });
      res.json({
        authenticated: true,
        user: {
          telegramId: 0,
          email: result.email,
          displayName: result.displayName,
          firstName: result.displayName,
          username: username ?? null,
          lastName: null,
          languageCode: null,
          photoUrl: null,
          notificationsEnabled: false,
          isOwner: false,
          authType: "email",
        },
      });
      return;
  }
});

/** Log in with email + password. Aliased as both /auth/login and /auth/email-login. */
async function handleEmailLogin(req: Request, res: Response): Promise<void> {
  const authMode = await getAuthMode();
  if (authMode === "telegram_only") {
    res.status(403).json({ code: "auth_mode", error: "Email auth is disabled. Please use Telegram." });
    return;
  }

  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ error: "Missing email or password" });
    return;
  }

  const result = await loginWithEmail(email.trim(), password);

  switch (result.status) {
    case "not_found":
    case "wrong_password":
      res.status(401).json({ code: "wrong_credentials", error: "Incorrect email or password." });
      return;
    case "not_verified":
      res.status(403).json({ code: "not_verified", error: "Email not verified. Please complete registration first." });
      return;
    case "banned":
      res.status(403).json({ code: "banned", error: "Account suspended.", bannedReason: result.reason });
      return;
    case "ok":
      setEmailSession(res, { id: result.userId, email: result.email });
      res.json({
        authenticated: true,
        user: {
          telegramId: 0,
          email: result.email,
          displayName: result.displayName,
          firstName: result.displayName ?? result.username ?? result.email,
          username: result.username,
          lastName: null,
          languageCode: result.appLanguage,
          photoUrl: null,
          notificationsEnabled: false,
          isOwner: false,
          authType: "email",
        },
      });
      return;
  }
}

router.post("/auth/login", handleEmailLogin);

router.post("/auth/email-login", handleEmailLogin);

/** Request a password-reset link via email. Always returns 200 (anti-enumeration). */
router.post("/auth/forgot-password", async (req, res): Promise<void> => {
  const { email } = req.body as { email?: string };
  if (!email || typeof email !== "string") {
    res.status(400).json({ error: "Missing email" });
    return;
  }

  const token = await startPasswordReset(email.trim());
  if (token) {
    const domains = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
    const baseUrl = domains ? `https://${domains}` : `http://localhost:${process.env.PORT ?? 5000}`;
    const basePath = process.env.BASE_PATH ?? "";
    const resetUrl = `${baseUrl}${basePath}/reset-password?token=${token}`;

    const appName = process.env.APP_NAME ?? "PikaDrop";
    await sendEmail(
      email.trim(),
      `${appName} — Reset your password`,
      passwordResetEmail({ appName, resetUrl, expiresHours: 1 }),
    ).catch((e) => logger.error({ err: e }, "Failed to send reset email"));

    // Note: token is not logged — it grants password-reset access.
  }

  // Always respond 200 to avoid email enumeration.
  res.json({ sent: true });
});

/** Apply a password reset (token from the reset link). */
router.post("/auth/reset-password", async (req, res): Promise<void> => {
  const { token, newPassword } = req.body as { token?: string; newPassword?: string };
  if (!token || !newPassword) {
    res.status(400).json({ error: "Missing token or newPassword" });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ code: "weak_password", error: "Password must be at least 8 characters" });
    return;
  }

  const result = await applyPasswordReset(token, newPassword);
  if (result === "not_found") {
    res.status(400).json({ code: "invalid_token", error: "Invalid or already-used reset token." });
    return;
  }
  if (result === "expired") {
    res.status(400).json({ code: "expired", error: "Reset link has expired. Please request a new one." });
    return;
  }

  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Admin: auth-mode setting
// ---------------------------------------------------------------------------

/** Get the current auth mode (main admin only). */
router.get("/settings/auth-mode", async (req, res): Promise<void> => {
  if (!isMainAdminSession(req)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const authMode = await getAuthMode();
  res.json({ authMode });
});

/** Set the auth mode (main admin only). */
router.patch("/settings/auth-mode", async (req, res): Promise<void> => {
  if (!isMainAdminSession(req)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const { authMode } = req.body as { authMode?: string };
  if (authMode !== "telegram_only" && authMode !== "email_only" && authMode !== "both") {
    res.status(400).json({ error: "authMode must be telegram_only, email_only, or both" });
    return;
  }
  await setAuthMode(authMode);
  res.json({ authMode });
});

// ---------------------------------------------------------------------------
// Telegram Login Widget (web OAuth — for users opening the app in a browser)
// ---------------------------------------------------------------------------

/**
 * POST /auth/telegram-web
 * Accepts data returned by the Telegram Login Widget (not Mini App initData).
 * Verifies HMAC-SHA256 signature, upserts user, sets session cookie.
 */
router.post("/auth/telegram-web", async (req, res): Promise<void> => {
  const authMode = await getAuthMode();
  if (authMode === "email_only") {
    res.status(403).json({ code: "auth_mode", error: "Telegram auth is disabled." });
    return;
  }

  const data = req.body as Record<string, string>;
  if (!data || typeof data !== "object" || !data.id || !data.hash) {
    res.status(400).json({ error: "Invalid Telegram login data" });
    return;
  }

  const valid = await verifyTelegramLoginWidget(data);
  if (!valid) {
    res.status(401).json({ error: "Invalid or expired Telegram login data" });
    return;
  }

  const telegramId = parseInt(data.id, 10);
  const now = new Date();

  const [dbUser] = await db
    .insert(usersTable)
    .values({
      telegramId,
      username: data.username ?? null,
      firstName: data.first_name ?? null,
      lastName: data.last_name ?? null,
      photoUrl: data.photo_url ?? null,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: usersTable.telegramId,
      set: {
        username: data.username ?? null,
        firstName: data.first_name ?? null,
        lastName: data.last_name ?? null,
        photoUrl: data.photo_url ?? null,
        lastSeenAt: now,
      },
    })
    .returning();

  if (dbUser?.isBanned) {
    res.status(403).json({ error: "Account suspended" });
    return;
  }

  await getOrCreateReferralCode(telegramId);

  // Reuse the same session cookie format as Mini App auth
  const sessionPayload = JSON.stringify({ id: telegramId, ts: Date.now() });
  res.cookie(USER_SESSION_COOKIE, sessionPayload, {
    httpOnly: true,
    signed: true,
    sameSite: "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.json({
    authenticated: true,
    user: {
      telegramId,
      username: data.username ?? null,
      firstName: data.first_name ?? null,
      lastName: data.last_name ?? null,
      photoUrl: data.photo_url ?? null,
    },
  });
});

// ---------------------------------------------------------------------------
// Bot OTP login (web users: open bot link → bot confirms → session created)
// ---------------------------------------------------------------------------

const BOT_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes

/** POST /auth/bot-otp/request — generate a login token and return the bot deep link. */
router.post("/auth/bot-otp/request", async (req, res): Promise<void> => {
  const authMode = await getAuthMode();
  if (authMode === "email_only") {
    res.status(403).json({ error: "Telegram auth is disabled." });
    return;
  }
  const token = randomUUID().replace(/-/g, "").slice(0, 16);
  const key = `botlogin:${token}`;
  await db
    .insert(settingsTable)
    .values({ key, value: `pending:${Date.now()}` })
    .onConflictDoUpdate({ target: settingsTable.key, set: { value: `pending:${Date.now()}`, updatedAt: new Date() } });

  const botUsername = await getBotUsername();
  const botLink = botUsername ? `https://t.me/${botUsername}?start=weblogin_${token}` : null;
  res.json({ token, botLink, botUsername });
});

/** GET /auth/bot-otp/poll?token= — poll until the user has opened the bot (returns codeRequired). */
router.get("/auth/bot-otp/poll", async (req, res): Promise<void> => {
  const token = (req.query.token as string)?.trim();
  if (!token) { res.status(400).json({ error: "token required" }); return; }

  const key = `botlogin:${token}`;
  const [row] = await db.select({ value: settingsTable.value }).from(settingsTable).where(eq(settingsTable.key, key));

  if (!row) { res.json({ ready: false, expired: true }); return; }

  if (row.value.startsWith("pending:")) {
    const ts = parseInt(row.value.slice("pending:".length), 10);
    if (Date.now() - ts > BOT_OTP_TTL_MS) {
      await db.delete(settingsTable).where(eq(settingsTable.key, key));
      res.json({ ready: false, expired: true });
      return;
    }
    res.json({ ready: false });
    return;
  }

  // Bot has sent the code — tell the frontend to show the code entry field.
  if (row.value.startsWith("coded:")) {
    res.json({ ready: false, codeRequired: true });
    return;
  }

  res.json({ ready: false });
});

/** POST /auth/bot-otp/verify — validate the 6-digit code the bot sent and create a session. */
router.post("/auth/bot-otp/verify", async (req, res): Promise<void> => {
  const { token, code } = req.body as { token?: string; code?: string };
  if (!token || !code) { res.status(400).json({ error: "token and code required" }); return; }

  const key = `botlogin:${token}`;
  const [row] = await db.select({ value: settingsTable.value }).from(settingsTable).where(eq(settingsTable.key, key));

  if (!row || !row.value.startsWith("coded:")) {
    res.status(400).json({ code: "not_ready", error: "No code pending. Please open the bot first." });
    return;
  }

  // Format: "coded:TIMESTAMP:CODEHASH:TELEGRAM_ID"
  const parts = row.value.split(":");
  if (parts.length < 4) { res.status(500).json({ error: "Invalid session data" }); return; }
  const ts = parseInt(parts[1]!, 10);
  const storedHash = parts[2]!;
  const telegramId = parseInt(parts[3]!, 10);

  if (Date.now() - ts > 5 * 60 * 1000) {
    await db.delete(settingsTable).where(eq(settingsTable.key, key));
    res.status(400).json({ code: "expired", error: "Code has expired. Please try again." });
    return;
  }

  const { createHash } = await import("crypto");
  const inputHash = createHash("sha256").update(code.trim()).digest("hex");
  if (inputHash !== storedHash) {
    res.status(400).json({ code: "wrong_code", error: "Incorrect code." });
    return;
  }

  await db.delete(settingsTable).where(eq(settingsTable.key, key));

  if (isNaN(telegramId)) { res.status(500).json({ error: "Invalid session data" }); return; }

  const now = new Date();
  const [dbUser] = await db
    .insert(usersTable)
    .values({ telegramId, lastSeenAt: now })
    .onConflictDoUpdate({ target: usersTable.telegramId, set: { lastSeenAt: now } })
    .returning();

  if (dbUser?.isBanned) { res.status(403).json({ error: "Account suspended" }); return; }

  await getOrCreateReferralCode(telegramId);

  const sessionPayload = JSON.stringify({ id: telegramId, ts: Date.now() });
  res.cookie(USER_SESSION_COOKIE, sessionPayload, {
    httpOnly: true, signed: true, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.json({ authenticated: true });
});

// ---------------------------------------------------------------------------
// Telegram-ID OTP registration/login
// ---------------------------------------------------------------------------

const TG_ID_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes

/** POST /auth/tg-id/send-code — generate & send a 6-digit code to a Telegram user by their numeric ID. */
router.post("/auth/tg-id/send-code", async (req, res): Promise<void> => {
  const authMode = await getAuthMode();
  if (authMode === "email_only") { res.status(403).json({ error: "Telegram auth is disabled." }); return; }

  const raw = (req.body as { telegramId?: unknown }).telegramId;
  const telegramId = typeof raw === "number" ? raw : parseInt(String(raw ?? ""), 10);
  if (!telegramId || !Number.isInteger(telegramId) || telegramId <= 0) {
    res.status(400).json({ code: "invalid_id", error: "Введіть коректний Telegram ID (тільки цифри)." });
    return;
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const hash = createHash("sha256").update(code).digest("hex");
  const key = `tgidotp:${telegramId}`;

  await db
    .insert(settingsTable)
    .values({ key, value: `${hash}:${Date.now()}` })
    .onConflictDoUpdate({ target: settingsTable.key, set: { value: `${hash}:${Date.now()}`, updatedAt: new Date() } });

  const botUsername = await getBotUsername();
  const sent = await sendMessage(
    telegramId,
    `🔐 Ваш код входу в <b>PikaDrop</b>: <b>${code}</b>\n\nВведіть його на сайті. Дійсний 10 хвилин.`,
  );

  if (!sent) {
    await db.delete(settingsTable).where(eq(settingsTable.key, key));
    res.status(400).json({
      code: "not_started",
      error: "Бот не зміг надіслати вам повідомлення. Спочатку запустіть бота, потім спробуйте ще раз.",
      botLink: botUsername ? `https://t.me/${botUsername}` : null,
    });
    return;
  }

  res.json({ ok: true });
});

/** POST /auth/tg-id/verify — verify 6-digit code; returns session (existing user) or {needsProfile:true} (new). */
router.post("/auth/tg-id/verify", async (req, res): Promise<void> => {
  const { telegramId: rawId, code } = req.body as { telegramId?: unknown; code?: string };
  const telegramId = typeof rawId === "number" ? rawId : parseInt(String(rawId ?? ""), 10);
  if (!telegramId || !code) { res.status(400).json({ error: "telegramId and code required" }); return; }

  const key = `tgidotp:${telegramId}`;
  const [row] = await db.select({ value: settingsTable.value }).from(settingsTable).where(eq(settingsTable.key, key));
  if (!row) { res.status(400).json({ code: "no_code", error: "Код не знайдено. Запросіть новий." }); return; }

  const [storedHash, tsStr] = row.value.split(":");
  if (Date.now() - parseInt(tsStr!, 10) > TG_ID_OTP_TTL_MS) {
    await db.delete(settingsTable).where(eq(settingsTable.key, key));
    res.status(400).json({ code: "expired", error: "Код прострочений. Запросіть новий." });
    return;
  }

  const inputHash = createHash("sha256").update(code.trim()).digest("hex");
  if (inputHash !== storedHash) {
    res.status(400).json({ code: "wrong_code", error: "Невірний код. Перевірте повідомлення від бота." });
    return;
  }

  const [existing] = await db.select().from(usersTable).where(eq(usersTable.telegramId, telegramId));
  if (existing) {
    if (existing.isBanned) { await db.delete(settingsTable).where(eq(settingsTable.key, key)); res.status(403).json({ error: "Акаунт заблоковано." }); return; }
    await db.delete(settingsTable).where(eq(settingsTable.key, key));
    const sessionPayload = JSON.stringify({ id: telegramId, ts: Date.now() });
    res.cookie(USER_SESSION_COOKIE, sessionPayload, { httpOnly: true, signed: true, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 });
    res.json({ authenticated: true });
  } else {
    // Keep the code alive so /complete-profile can re-verify it.
    res.json({ needsProfile: true });
  }
});

/** POST /auth/tg-id/complete-profile — finish new-user registration after code verified. */
router.post("/auth/tg-id/complete-profile", async (req, res): Promise<void> => {
  const { telegramId: rawId, code, firstName, username } = req.body as {
    telegramId?: unknown; code?: string; firstName?: string; username?: string;
  };
  const telegramId = typeof rawId === "number" ? rawId : parseInt(String(rawId ?? ""), 10);
  if (!telegramId || !code || !firstName?.trim()) {
    res.status(400).json({ error: "telegramId, code та ім'я обов'язкові." });
    return;
  }

  // Re-verify code is still valid
  const key = `tgidotp:${telegramId}`;
  const [row] = await db.select({ value: settingsTable.value }).from(settingsTable).where(eq(settingsTable.key, key));
  if (!row) { res.status(400).json({ code: "expired", error: "Сесія прострочена. Почніть спочатку." }); return; }
  const [storedHash, tsStr] = row.value.split(":");
  if (Date.now() - parseInt(tsStr!, 10) > TG_ID_OTP_TTL_MS) {
    await db.delete(settingsTable).where(eq(settingsTable.key, key));
    res.status(400).json({ code: "expired", error: "Сесія прострочена. Почніть спочатку." });
    return;
  }
  const inputHash = createHash("sha256").update(code.trim()).digest("hex");
  if (inputHash !== storedHash) { res.status(400).json({ code: "wrong_code", error: "Невірна сесія." }); return; }

  await db.delete(settingsTable).where(eq(settingsTable.key, key));

  const now = new Date();
  const [dbUser] = await db
    .insert(usersTable)
    .values({ telegramId, firstName: firstName.trim(), username: username?.trim().replace(/^@/, "") || null, lastSeenAt: now })
    .onConflictDoUpdate({
      target: usersTable.telegramId,
      set: { firstName: firstName.trim(), username: username?.trim().replace(/^@/, "") || null, lastSeenAt: now },
    })
    .returning();

  if (dbUser?.isBanned) { res.status(403).json({ error: "Акаунт заблоковано." }); return; }

  await getOrCreateReferralCode(telegramId);

  const sessionPayload = JSON.stringify({ id: telegramId, ts: Date.now() });
  res.cookie(USER_SESSION_COOKIE, sessionPayload, { httpOnly: true, signed: true, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.json({ authenticated: true });
});

/** Generate a one-time admin password (owner only). Returns the plaintext OTP. */
router.post("/auth/owner/generate-password", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  const ownerIdForPassword = await getOwnerTelegramId();
  if (!user || String(user.id) !== ownerIdForPassword) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const { password, expiresAt } = await generatePasswordForOwner();
  res.json({ password, expiresAt: new Date(expiresAt).toISOString() });
});

export default router;
