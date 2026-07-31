import crypto from "node:crypto";
import svgCaptcha from "svg-captcha";

/**
 * Stateless CAPTCHA for the web admin login. We never store the challenge
 * server-side — instead the answer + an expiry are bound into an HMAC token
 * (signed with SESSION_SECRET) that the client echoes back on login. This keeps
 * the API stateless while making the token unforgeable and single-window.
 */

const CAPTCHA_TTL_MS = 5 * 60 * 1000;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is required for CAPTCHA");
  return s;
}

function sign(answerLower: string, expiresAt: number): string {
  return crypto
    .createHmac("sha256", secret())
    .update(`${answerLower}:${expiresAt}`)
    .digest("hex");
}

export interface CaptchaChallenge {
  token: string;
  svg: string;
}

/** Generate a fresh CAPTCHA image + a stateless token binding its answer. */
export function generateCaptcha(): CaptchaChallenge {
  const c = svgCaptcha.create({
    size: 5,
    noise: 3,
    ignoreChars: "0oO1ilI",
    color: true,
    background: "#f1f5f9",
  });
  const expiresAt = Date.now() + CAPTCHA_TTL_MS;
  const answerLower = c.text.toLowerCase();
  const token = `${expiresAt}.${sign(answerLower, expiresAt)}`;
  return { token, svg: c.data };
}

/**
 * Verify a CAPTCHA answer against its token. Timing-safe compare; rejects
 * expired or malformed tokens. Case-insensitive.
 */
export function verifyCaptcha(token: string | undefined, answer: string | undefined): boolean {
  if (!token || !answer) return false;
  const dot = token.indexOf(".");
  if (dot < 0) return false;
  const expiresAt = Number(token.slice(0, dot));
  const providedSig = token.slice(dot + 1);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;

  const expectedSig = sign(answer.trim().toLowerCase(), expiresAt);
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
