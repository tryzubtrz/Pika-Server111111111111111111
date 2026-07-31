import crypto from "node:crypto";
import { db, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";
import { sendMessage, OWNER_TELEGRAM_ID } from "./telegramApi";
import { BOT_LANGS, type BotLang, t } from "./botI18n";

// A single settings row holds the current temp password as "<sha256>:<expiresAtMs>".
// Storing both in one row lets us consume it atomically (see verifyTempPassword).
const SETTING_TEMP_KEY = "temp_admin_password";
// 5 minutes: long enough for the owner to switch from Telegram to the admin
// panel and paste the password, still single-use so it can't be reused.
const TEMP_PASSWORD_TTL_MS = 5 * 60 * 1000;

function hashPassword(password: string): string {
  return crypto.createHash("sha256").update(password).digest("hex");
}

function generatePassword(): string {
  // 12-char strong password: letters + digits, avoids ambiguous chars.
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

async function setSetting(key: string, value: string): Promise<void> {
  await db
    .insert(settingsTable)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settingsTable.key, set: { value, updatedAt: new Date() } });
}

function ownerKeyboard(lang: BotLang): Record<string, unknown> {
  return {
    keyboard: [[{ text: t(lang).passwordButton }]],
    resize_keyboard: true,
    is_persistent: true,
  };
}

/**
 * Verify a candidate against the current temporary password. This is the ONLY
 * admin credential: a one-time password valid for 5 minutes. On a successful
 * match it is CONSUMED (deleted) so it can never be reused, and it is also
 * deleted once the window elapses.
 *
 * Consumption is atomic: the settings row is locked with `FOR UPDATE` inside a
 * transaction, so two concurrent logins with the same password serialize and
 * only the first one succeeds — the second finds the row already gone.
 */
export async function verifyTempPassword(candidate: string): Promise<boolean> {
  const candidateHash = hashPassword(candidate);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.key, SETTING_TEMP_KEY))
      .for("update");
    if (!row) return false;

    const sep = row.value.lastIndexOf(":");
    if (sep === -1) {
      await tx.delete(settingsTable).where(eq(settingsTable.key, SETTING_TEMP_KEY));
      return false;
    }
    const storedHash = row.value.slice(0, sep);
    const expiresAt = Number(row.value.slice(sep + 1));
    const expired = !Number.isFinite(expiresAt) || Date.now() > expiresAt;

    // Always run a constant-time compare to avoid leaking timing information.
    let match = false;
    const a = Buffer.from(storedHash);
    const b = Buffer.from(candidateHash);
    if (a.length === b.length) match = crypto.timingSafeEqual(a, b);

    // Consume on success; also clean up when expired. A wrong-but-not-expired
    // guess leaves the row intact so the owner can retry within the window.
    if (match || expired) {
      await tx.delete(settingsTable).where(eq(settingsTable.key, SETTING_TEMP_KEY));
    }
    return match && !expired;
  });
}

/**
 * Generate a fresh one-time password for the owner (called from Mini App).
 * Stores the hash+expiry in settings and returns the plaintext to the caller.
 * The caller is responsible for verifying the requester is the owner.
 */
export async function generatePasswordForOwner(): Promise<{ password: string; expiresAt: number }> {
  const password = generatePassword();
  const expiresAt = Date.now() + TEMP_PASSWORD_TTL_MS;
  await setSetting(SETTING_TEMP_KEY, `${hashPassword(password)}:${expiresAt}`);
  logger.info("Temporary admin password generated via Mini App");
  return { password, expiresAt };
}

/**
 * Owner tapped the "Password" button / sent /password. Generate a fresh 1-minute
 * one-time password, store its hash + expiry, and send the plaintext to the
 * owner's private chat. Only the owner may do this; anyone else gets a refusal.
 */
export async function handlePasswordRequest(
  fromId: number,
  chatId: number,
  lang: BotLang,
): Promise<void> {
  if (String(fromId) !== OWNER_TELEGRAM_ID) {
    await sendMessage(chatId, t(lang).ownerOnly);
    return;
  }

  const password = generatePassword();
  const expiresAt = Date.now() + TEMP_PASSWORD_TTL_MS;
  await setSetting(SETTING_TEMP_KEY, `${hashPassword(password)}:${expiresAt}`);

  // Always deliver the plaintext to the owner's PRIVATE chat (their user id),
  // never to `chatId` — otherwise using /password in a group would leak it.
  await sendMessage(OWNER_TELEGRAM_ID, t(lang).passwordMessage(password), ownerKeyboard(lang));
  logger.info({ fromId }, "Temporary admin password generated and sent to owner");
}

/**
 * Register the bot command menu. Safe to call on every boot. Commands are
 * registered per-language (Telegram picks the set matching the user's client
 * language) plus an English default, so the menu matches the bot's replies.
 */
export async function registerBotCommands(overrideToken?: string): Promise<void> {
  const botToken = overrideToken ?? process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    logger.warn("TELEGRAM_BOT_TOKEN not set; skipping bot command registration");
    return;
  }
  const commandsFor = (lang: BotLang) => {
    const s = t(lang);
    return [
      { command: "start", description: s.cmdStart },
      { command: "login", description: s.cmdLogin },
      { command: "requests", description: s.cmdRequests },
      { command: "password", description: s.cmdPassword },
    ];
  };
  // Default (no language_code) covers clients whose language we don't localize,
  // then one scoped set per supported language.
  const payloads: Array<Record<string, unknown>> = [
    { commands: commandsFor("en") },
    ...BOT_LANGS.map((lang) => ({ commands: commandsFor(lang), language_code: lang })),
  ];
  for (const body of payloads) {
    try {
      const resp = await fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!resp.ok) {
        const respBody = await resp.text();
        logger.error(
          { status: resp.status, body: respBody, language: body.language_code ?? "default" },
          "Failed to register bot commands",
        );
      }
    } catch (err) {
      logger.error({ err, language: body.language_code ?? "default" }, "Error registering bot commands");
    }
  }
}
