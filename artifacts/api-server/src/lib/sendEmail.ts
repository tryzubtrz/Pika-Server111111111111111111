import { logger } from "./logger";
import nodemailer from "nodemailer";

/**
 * Send a transactional email.
 *
 * Priority order:
 *  1. SMTP  — set SMTP_HOST + SMTP_USER + SMTP_PASS (works with Gmail, any SMTP server)
 *  2. Resend — set RESEND_API_KEY
 *  3. Dev fallback — logs a warning and returns false; the auth route exposes codeForDev
 *
 * SMTP env vars:
 *   SMTP_HOST   — e.g. smtp.gmail.com
 *   SMTP_PORT   — defaults to 587
 *   SMTP_SECURE — "true" for port 465 (TLS), otherwise STARTTLS is used
 *   SMTP_USER   — your email address (e.g. you@gmail.com)
 *   SMTP_PASS   — app password (for Gmail: myaccount.google.com → Security → App passwords)
 *   EMAIL_FROM  — optional display address, defaults to SMTP_USER or "PikaDrop <noreply@pikadrop.app>"
 */
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
): Promise<boolean> {
  // ── 1. SMTP via nodemailer ─────────────────────────────────────────────────
  const smtpHost = process.env.SMTP_HOST;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;

  if (smtpHost && smtpUser && smtpPass) {
    const port = parseInt(process.env.SMTP_PORT ?? "587", 10);
    const secure = process.env.SMTP_SECURE === "true";
    const from = process.env.EMAIL_FROM ?? smtpUser;

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({ from, to, subject, html });
      logger.info({ to, subject }, "Email sent via SMTP");
      return true;
    } catch (err) {
      logger.error({ err, to }, "SMTP send failed");
      return false;
    }
  }

  // ── 2. Resend HTTP API ─────────────────────────────────────────────────────
  const apiKey = process.env.RESEND_API_KEY;
  // Use the Resend-provided test sender if no custom domain is configured.
  // "onboarding@resend.dev" works on all accounts without domain verification.
  // Set EMAIL_FROM to use your own verified domain (e.g. "PikaDrop <hello@yourdomain.com>").
  const from = process.env.EMAIL_FROM ?? "onboarding@resend.dev";

  if (apiKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to, subject, html }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "(unreadable)");
        logger.error({ status: res.status, body: text, to }, "Resend API error");
        return false;
      }
      logger.info({ to, subject }, "Email sent via Resend");
      return true;
    } catch (err) {
      logger.error({ err, to }, "Failed to call Resend API");
      return false;
    }
  }

  // ── 3. No provider configured ─────────────────────────────────────────────
  logger.warn({ to, subject }, "No email provider configured (set SMTP_HOST/USER/PASS or RESEND_API_KEY) — email not sent");
  return false;
}

/** Returns true if any email provider is configured. */
export function isEmailConfigured(): boolean {
  const smtpReady =
    !!process.env.SMTP_HOST && !!process.env.SMTP_USER && !!process.env.SMTP_PASS;
  return smtpReady || !!process.env.RESEND_API_KEY;
}
