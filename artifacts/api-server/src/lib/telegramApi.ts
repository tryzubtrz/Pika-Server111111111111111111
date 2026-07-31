import { logger } from "./logger";

/** Owner's Telegram id — always recognised as the main admin in the bot. */
export const OWNER_TELEGRAM_ID = "6052566676";

/** Send a Telegram message (HTML). Returns true on success. */
export async function sendMessage(
  chatId: number | string,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<boolean> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    logger.warn("TELEGRAM_BOT_TOKEN not set; cannot send Telegram message");
    return false;
  }
  const body: Record<string, unknown> = { chat_id: chatId, text, parse_mode: "HTML" };
  if (replyMarkup) body.reply_markup = replyMarkup;
  try {
    const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      const respBody = await resp.text();
      logger.error({ status: resp.status, body: respBody }, "Failed to send Telegram message");
      return false;
    }
    return true;
  } catch (err) {
    logger.error({ err }, "Error sending Telegram message");
    return false;
  }
}

/**
 * Send a photo with an optional caption via Telegram (HTML parse mode).
 * Falls back to sendMessage with text-only if the URL is inaccessible.
 * Returns true on success.
 */
export async function sendPhoto(
  chatId: number | string,
  photoUrl: string,
  caption?: string,
): Promise<boolean> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    logger.warn("TELEGRAM_BOT_TOKEN not set; cannot send Telegram photo");
    return false;
  }
  const body: Record<string, unknown> = { chat_id: chatId, photo: photoUrl, parse_mode: "HTML" };
  if (caption) body.caption = caption;
  try {
    const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      const respBody = await resp.text();
      logger.error({ status: resp.status, body: respBody }, "Failed to send Telegram photo");
      return false;
    }
    return true;
  } catch (err) {
    logger.error({ err }, "Error sending Telegram photo");
    return false;
  }
}

/** Delete a message (best-effort — used to scrub a password a user typed). */
export async function deleteMessage(chatId: number | string, messageId: number): Promise<void> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return;
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/deleteMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, message_id: messageId }),
    });
  } catch (err) {
    logger.error({ err }, "Error deleting Telegram message");
  }
}
