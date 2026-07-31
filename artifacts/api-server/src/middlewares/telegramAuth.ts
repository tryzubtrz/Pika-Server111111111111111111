import type { NextFunction, Request, Response } from "express";
import crypto from "node:crypto";

export const USER_SESSION_COOKIE = "pikadrop_user_session";
export const EMAIL_SESSION_COOKIE = "pikadrop_email_session";

export interface TelegramInitData {
  query_id?: string;
  user?: string;
  auth_date?: string;
  hash?: string;
}

export interface TelegramUserData {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
}

/** Session data stored in the email session cookie. */
export interface EmailSessionData {
  id: number;
  email: string;
}

export function parseInitData(raw: string): { data: TelegramInitData; user: TelegramUserData | null } {
  const params = new URLSearchParams(raw);
  const data: TelegramInitData = {};
  let user: TelegramUserData | null = null;

  for (const [key, value] of params) {
    if (key === "user") {
      try {
        user = JSON.parse(value) as TelegramUserData;
      } catch {
        user = null;
      }
    } else {
      (data as Record<string, string>)[key] = value;
    }
  }
  return { data, user };
}

export function validateInitData(
  rawInitData: string,
  botToken: string,
  maxAgeSeconds = 86400,
): TelegramUserData | null {
  const { data, user } = parseInitData(rawInitData);
  const hash = data.hash;
  if (!hash || !user) return null;

  // Validate auth_date not too old (default max 24h; sensitive operations pass a tighter window)
  const authDate = data.auth_date ? parseInt(data.auth_date, 10) : 0;
  const now = Math.floor(Date.now() / 1000);
  if (!authDate || now - authDate > maxAgeSeconds) return null;

  // Build data-check-string (alphabetically sorted key=value pairs, excluding hash)
  const pairs: string[] = [];
  const params = new URLSearchParams(rawInitData);
  for (const [key, value] of params) {
    if (key !== "hash") {
      pairs.push(`${key}=${value}`);
    }
  }
  pairs.sort();
  const dataCheckString = pairs.join("\n");

  // Compute secret_key = HMAC_SHA256("WebAppData", bot_token)
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  // Compute hash = HMAC_SHA256(secret_key, data_check_string)
  const computedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");

  if (!crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(computedHash, "hex"))) {
    return null;
  }

  return user;
}

export function getTelegramUserFromRequest(req: Request): TelegramUserData | null {
  try {
    const raw = req.signedCookies?.[USER_SESSION_COOKIE];
    if (!raw) return null;
    return JSON.parse(raw) as TelegramUserData;
  } catch {
    return null;
  }
}

export function requireTelegramUser(req: Request, res: Response, next: NextFunction): void {
  const user = getTelegramUserFromRequest(req);
  if (!user) {
    res.status(401).json({ authenticated: false });
    return;
  }
  (req as Request & { telegramUser?: TelegramUserData }).telegramUser = user;
  next();
}

// ---------------------------------------------------------------------------
// Email session helpers
// ---------------------------------------------------------------------------

export function getEmailUserFromRequest(req: Request): EmailSessionData | null {
  try {
    const raw = req.signedCookies?.[EMAIL_SESSION_COOKIE];
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EmailSessionData;
    if (typeof parsed.id !== "number" || typeof parsed.email !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setEmailSession(res: Response, data: EmailSessionData): void {
  res.cookie(EMAIL_SESSION_COOKIE, JSON.stringify(data), {
    httpOnly: true,
    signed: true,
    sameSite: "lax",
    secure: true,
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  });
}

export function clearEmailSession(res: Response): void {
  res.clearCookie(EMAIL_SESSION_COOKIE, { sameSite: "lax", secure: true });
}

export function requireEmailUser(req: Request, res: Response, next: NextFunction): void {
  const session = getEmailUserFromRequest(req);
  if (!session) {
    res.status(401).json({ authenticated: false });
    return;
  }
  next();
}
