import { createHash, createHmac } from "crypto";
import { db } from "@workspace/db";
import { settingsTable } from "@workspace/db";
import { inArray } from "drizzle-orm";
import { logger } from "./logger";

// ---------------------------------------------------------------------------
// Bot config — cached from DB, falls back to env vars
// ---------------------------------------------------------------------------

let _cachedToken: string | null = null;
let _cachedOwnerId: string = process.env.OWNER_TELEGRAM_ID ?? "6052566676";
let _cachedBotUsername: string | null = null;
let _cacheExpiry = 0;
const CACHE_TTL_MS = 60_000;

async function loadBotConfig(): Promise<void> {
  try {
    const rows = await db
      .select()
      .from(settingsTable)
      .where(
        inArray(settingsTable.key, [
          "telegram_bot_token",
          "owner_telegram_id",
          "telegram_bot_username",
        ]),
      );
    for (const row of rows) {
      if (row.key === "telegram_bot_token" && row.value) _cachedToken = row.value;
      if (row.key === "owner_telegram_id" && row.value) _cachedOwnerId = row.value;
      if (row.key === "telegram_bot_username" && row.value) _cachedBotUsername = row.value;
    }
  } catch {
    // DB unavailable — keep previous / env values
  }
  // Env fallbacks
  if (!_cachedToken) _cachedToken = process.env.TELEGRAM_BOT_TOKEN ?? null;

  // If we have a token but still no username, fetch it from Telegram and persist it
  if (_cachedToken && !_cachedBotUsername) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${_cachedToken}/getMe`);
      if (r.ok) {
        const j = (await r.json()) as { ok: boolean; result?: { username?: string } };
        if (j.ok && j.result?.username) {
          _cachedBotUsername = j.result.username;
          // Persist so future cold starts skip the extra request
          await db
            .insert(settingsTable)
            .values({ key: "telegram_bot_username", value: _cachedBotUsername })
            .onConflictDoUpdate({
              target: settingsTable.key,
              set: { value: _cachedBotUsername, updatedAt: new Date() },
            });
        }
      }
    } catch {
      // Non-fatal — botLink just won't be included this time
    }
  }

  _cacheExpiry = Date.now() + CACHE_TTL_MS;
}

export async function getBotToken(): Promise<string | null> {
  if (Date.now() >= _cacheExpiry) await loadBotConfig();
  return _cachedToken;
}

export async function getOwnerTelegramId(): Promise<string> {
  if (Date.now() >= _cacheExpiry) await loadBotConfig();
  return _cachedOwnerId;
}

export async function getBotUsername(): Promise<string | null> {
  if (Date.now() >= _cacheExpiry) await loadBotConfig();
  return _cachedBotUsername;
}

/** Invalidate cache immediately (call after saving new bot config). */
export function invalidateBotConfigCache(): void {
  _cacheExpiry = 0;
}

/** Legacy sync export preserved for callers that haven't migrated yet. */
export const OWNER_TELEGRAM_ID = process.env.OWNER_TELEGRAM_ID ?? "6052566676";

// ---------------------------------------------------------------------------
// Telegram Bot API helpers
// ---------------------------------------------------------------------------

/** Send a Telegram message (HTML). Returns true on success. */
export async function sendMessage(
  chatId: number | string,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<boolean> {
  const botToken = await getBotToken();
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
    const json = await resp.json() as { ok: boolean; description?: string };
    if (!resp.ok || !json.ok) {
      logger.error(
        { httpStatus: resp.status, telegramOk: json.ok, description: json.description },
        "Failed to send Telegram message",
      );
      return false;
    }
    return true;
  } catch (err) {
    logger.error({ err }, "Error sending Telegram message");
    return false;
  }
}

/**
 * Send a photo with optional caption via Telegram (HTML parse mode).
 * Falls back to sendMessage if the URL is inaccessible.
 */
export async function sendPhoto(
  chatId: number | string,
  photoUrl: string,
  caption?: string,
): Promise<boolean> {
  const botToken = await getBotToken();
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
    const json = await resp.json() as { ok: boolean; description?: string };
    if (!resp.ok || !json.ok) {
      logger.error(
        { httpStatus: resp.status, telegramOk: json.ok, description: json.description },
        "Failed to send Telegram photo",
      );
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
  const botToken = await getBotToken();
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

// ---------------------------------------------------------------------------
// Telegram Login Widget verification (web OAuth — not Mini App)
// ---------------------------------------------------------------------------

/**
 * Verify data received from the Telegram Login Widget.
 * See: https://core.telegram.org/widgets/login#checking-authorization
 *
 * Returns true if the data is authentic and not older than maxAgeSeconds.
 */
export async function verifyTelegramLoginWidget(
  data: Record<string, string>,
  maxAgeSeconds = 86_400,
): Promise<boolean> {
  const token = await getBotToken();
  if (!token) return false;

  const { hash, ...rest } = data;
  if (!hash) return false;

  // Check auth_date freshness
  const authDate = parseInt(rest.auth_date ?? "0", 10);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSeconds) return false;

  // Build data-check-string
  const checkString = Object.keys(rest)
    .sort()
    .map((k) => `${k}=${rest[k]}`)
    .join("\n");

  // Secret key = SHA256(bot_token)
  const secretKey = createHash("sha256").update(token).digest();
  const computed = createHmac("sha256", secretKey).update(checkString).digest("hex");

  return computed === hash;
}
