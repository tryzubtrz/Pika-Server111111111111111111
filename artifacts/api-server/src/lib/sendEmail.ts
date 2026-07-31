import { logger } from "./logger";

/**
 * Send a transactional email via the Resend API.
 * Returns true if the API accepted the request, false on any failure.
 *
 * Requires RESEND_API_KEY and optionally EMAIL_FROM environment variables.
 * If RESEND_API_KEY is not set, logs a warning and returns false (dev-friendly).
 */
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM ?? "PikaDrop <noreply@pikadrop.app>";

  if (!apiKey) {
    logger.warn({ to, subject }, "RESEND_API_KEY not set — email not sent (dev mode)");
    return false;
  }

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
    return true;
  } catch (err) {
    logger.error({ err, to }, "Failed to call Resend API");
    return false;
  }
}
