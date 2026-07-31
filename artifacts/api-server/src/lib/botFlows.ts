import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  adminsTable,
  supportRequestsTable,
  botPendingTable,
  settingsTable,
} from "@workspace/db";
import { logger } from "./logger";
import { sendMessage, deleteMessage, OWNER_TELEGRAM_ID } from "./telegramApi";
import { handlePasswordRequest } from "./adminPassword";
import { verifySubAdminLogin } from "./subAdminLogin";
import { getBotUsername } from "./referrals";
import {
  type BotLang,
  resolveBotLang,
  t,
  isRequestButton,
  isRequestsAdminButton,
  isPasswordButton,
} from "./botI18n";

/** How long a pending conversation step stays valid before it is ignored. */
const PENDING_TTL_MS = 30 * 60 * 1000;
/** Cap the number of new requests listed in one bot message. */
const REQUESTS_LIST_LIMIT = 15;

export interface BotMessage {
  fromId: number;
  chatId: number;
  messageId: number;
  username?: string;
  firstName?: string;
  /** Telegram client language of the sender; a fallback hint for bot-only users. */
  languageCode?: string;
  text: string;
}

/** In a Telegram private (1:1) chat, chat.id equals the user's id. */
function isPrivateChat(msg: BotMessage): boolean {
  return msg.chatId === msg.fromId;
}

function userKeyboard(lang: BotLang): Record<string, unknown> {
  return {
    keyboard: [[{ text: t(lang).requestButton }]],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function adminKeyboard(lang: BotLang): Record<string, unknown> {
  return {
    keyboard: [[{ text: t(lang).requestsAdminButton }], [{ text: t(lang).requestButton }]],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function ownerKeyboard(lang: BotLang): Record<string, unknown> {
  return {
    keyboard: [[{ text: t(lang).passwordButton }], [{ text: t(lang).requestsAdminButton }]],
    resize_keyboard: true,
    is_persistent: true,
  };
}

/** True for the owner or any sub-admin who linked their Telegram and is active. */
async function isBotAdmin(fromId: number): Promise<boolean> {
  if (String(fromId) === OWNER_TELEGRAM_ID) return true;
  const [admin] = await db
    .select({ isActive: adminsTable.isActive })
    .from(adminsTable)
    .where(eq(adminsTable.telegramId, fromId));
  return !!admin && admin.isActive;
}

// --- pending conversation state -------------------------------------------

async function setPending(telegramId: number, action: string): Promise<void> {
  await db
    .insert(botPendingTable)
    .values({ telegramId, action, createdAt: new Date() })
    .onConflictDoUpdate({
      target: botPendingTable.telegramId,
      set: { action, createdAt: new Date() },
    });
}

async function getPending(telegramId: number): Promise<string | null> {
  const [row] = await db
    .select()
    .from(botPendingTable)
    .where(eq(botPendingTable.telegramId, telegramId));
  if (!row) return null;
  if (Date.now() - row.createdAt.getTime() > PENDING_TTL_MS) {
    await clearPending(telegramId);
    return null;
  }
  return row.action;
}

async function clearPending(telegramId: number): Promise<void> {
  await db.delete(botPendingTable).where(eq(botPendingTable.telegramId, telegramId));
}

// --- flows -----------------------------------------------------------------

async function sendGuide(msg: BotMessage, lang: BotLang): Promise<void> {
  const s = t(lang);
  const botUsername = await getBotUsername();
  const shopLine = botUsername
    ? s.guideShopWithLink(`https://t.me/${botUsername}?startapp`)
    : s.guideShopNoLink;

  let keyboard: Record<string, unknown> = userKeyboard(lang);
  let roleLine = "";
  if (String(msg.fromId) === OWNER_TELEGRAM_ID) {
    keyboard = ownerKeyboard(lang);
    roleLine = s.roleOwner;
  } else if (await isBotAdmin(msg.fromId)) {
    keyboard = adminKeyboard(lang);
    roleLine = s.roleAdmin;
  }

  const text = s.guideGreeting + shopLine + s.guideSupportHint + roleLine;
  await sendMessage(msg.chatId, text, keyboard);
}

async function startSupport(msg: BotMessage, lang: BotLang): Promise<void> {
  await setPending(msg.fromId, "support");
  await sendMessage(msg.chatId, t(lang).supportPrompt);
}

async function saveSupport(msg: BotMessage, lang: BotLang): Promise<void> {
  const [row] = await db
    .insert(supportRequestsTable)
    .values({
      telegramId: msg.fromId,
      username: msg.username ?? null,
      firstName: msg.firstName ?? null,
      message: msg.text,
    })
    .returning({ id: supportRequestsTable.id });
  await clearPending(msg.fromId);
  await sendMessage(msg.chatId, t(lang).supportThanks(String(row?.id ?? "")));
  logger.info({ requestId: row?.id, fromId: msg.fromId }, "New support request submitted");
}

async function startLogin(msg: BotMessage, lang: BotLang): Promise<void> {
  // A password will be typed next — only accept it in a private chat so it can
  // never land in a group's history (where our best-effort delete may not run).
  if (!isPrivateChat(msg)) {
    await sendMessage(msg.chatId, t(lang).loginPrivateOnly);
    return;
  }
  await setPending(msg.fromId, "admin_login");
  await sendMessage(msg.chatId, t(lang).loginPrompt);
}

async function handleLogin(msg: BotMessage, lang: BotLang): Promise<void> {
  const s = t(lang);
  // The message contains a password — always scrub it, whatever the outcome.
  await deleteMessage(msg.chatId, msg.messageId);
  await clearPending(msg.fromId);

  // Defense in depth: even though startLogin() only sets the pending state in a
  // private chat, the pending state is keyed by user id, so a user could start
  // /login privately then send credentials in a group. Never process (or even
  // hint at) a login outside a 1:1 chat.
  if (!isPrivateChat(msg)) {
    await sendMessage(msg.chatId, s.loginPrivateOnly);
    return;
  }

  const parts = msg.text.split(/\s+/).filter(Boolean);
  if (parts.length < 2) {
    await sendMessage(msg.chatId, s.loginBadFormat);
    return;
  }
  const username = parts[0]!;
  const password = parts.slice(1).join(" ");

  // Same lockout policy as the web admin login (shared helper): wrong passwords
  // are counted and the account is disabled after too many misses, so the bot
  // isn't a lockout-free brute-force entrypoint.
  const result = await verifySubAdminLogin(username, password);
  if (result.status === "locked") {
    await sendMessage(msg.chatId, s.loginLocked);
    return;
  }
  if (result.status !== "ok") {
    const left = result.status === "wrong" ? result.attemptsLeft : null;
    await sendMessage(msg.chatId, s.loginWrong(left));
    return;
  }

  // Re-bind: detach this Telegram id from any other admin first (the column is
  // unique), then link it to the matched account.
  await db
    .update(adminsTable)
    .set({ telegramId: null })
    .where(eq(adminsTable.telegramId, msg.fromId));
  await db
    .update(adminsTable)
    .set({ telegramId: msg.fromId })
    .where(eq(adminsTable.id, result.adminId));

  await sendMessage(msg.chatId, s.loginSuccess(result.username), adminKeyboard(lang));
  logger.info(
    { adminId: result.adminId, fromId: msg.fromId },
    "Sub-admin linked Telegram via bot login",
  );
}

async function listRequests(msg: BotMessage, lang: BotLang): Promise<void> {
  const s = t(lang);
  if (!(await isBotAdmin(msg.fromId))) {
    await sendMessage(msg.chatId, s.requestsAdminOnlyLogin);
    return;
  }
  const rows = await db
    .select()
    .from(supportRequestsTable)
    .where(eq(supportRequestsTable.status, "new"))
    .orderBy(desc(supportRequestsTable.createdAt))
    .limit(REQUESTS_LIST_LIMIT);

  if (rows.length === 0) {
    await sendMessage(msg.chatId, s.requestsEmpty);
    return;
  }

  const lines = rows.map((r) => {
    const who = r.username ? `@${r.username}` : (r.firstName ?? `ID ${r.telegramId ?? "?"}`);
    const when = r.createdAt.toLocaleString("uk-UA");
    return `<b>№${r.id}</b> · ${who} · ${when}\n${r.message}`;
  });
  await sendMessage(msg.chatId, s.requestsHeader(rows.length, lines.join("\n\n")));
}

async function resolveRequest(msg: BotMessage, lang: BotLang): Promise<void> {
  const s = t(lang);
  if (!(await isBotAdmin(msg.fromId))) {
    await sendMessage(msg.chatId, s.requestsAdminOnly);
    return;
  }
  const parts = msg.text.split(/\s+/).filter(Boolean);
  const id = parseInt(parts[1] ?? "", 10);
  if (isNaN(id)) {
    await sendMessage(msg.chatId, s.resolveSpecify);
    return;
  }
  const resolvedBy =
    String(msg.fromId) === OWNER_TELEGRAM_ID ? "owner" : (msg.username ?? `tg:${msg.fromId}`);
  const [row] = await db
    .update(supportRequestsTable)
    .set({ status: "resolved", resolvedBy, resolvedAt: new Date() })
    .where(and(eq(supportRequestsTable.id, id), eq(supportRequestsTable.status, "new")))
    .returning({ id: supportRequestsTable.id });
  if (!row) {
    await sendMessage(msg.chatId, s.resolveNotFound(id));
    return;
  }
  await sendMessage(msg.chatId, s.resolveClosed(id));
}

/**
 * Central handler for a plain text/button message to the bot. Dispatches
 * commands and button taps, and otherwise consumes a pending conversation step
 * (leaving a support request, or a sub-admin login).
 */
export async function handleBotMessage(msg: BotMessage): Promise<void> {
  const text = msg.text.trim();
  // Reply in the language the user chose in the shop (falls back to their
  // Telegram client language, then their stored language, then English).
  const lang = await resolveBotLang(msg.fromId, msg.languageCode);

  // Web login via bot code: /start weblogin_TOKEN
  // Bot sends a 6-digit code; the user types it on the website to complete login.
  if (text.startsWith("/start weblogin_") || text.startsWith("/start weblogin ")) {
    const token = text.replace(/^\/start weblogin[_ ]/, "").trim();
    if (token) {
      const key = `botlogin:${token}`;
      const [row] = await db.select({ value: settingsTable.value }).from(settingsTable).where(eq(settingsTable.key, key));
      if (row?.value?.startsWith("pending:")) {
        // Generate a 6-digit code and store its hash alongside the telegramId.
        const code = String(crypto.randomInt(100000, 1000000));
        const codeHash = crypto.createHash("sha256").update(code).digest("hex");
        const ts = Date.now();
        await db
          .insert(settingsTable)
          .values({ key, value: `coded:${ts}:${codeHash}:${msg.fromId}` })
          .onConflictDoUpdate({ target: settingsTable.key, set: { value: `coded:${ts}:${codeHash}:${msg.fromId}`, updatedAt: new Date() } });
        await sendMessage(
          msg.chatId,
          `🔑 <b>Ваш код для входу:</b>\n\n<code>${code}</code>\n\nВведіть його на сайті. Код дійсний 5 хвилин.`,
        );
      } else {
        await sendMessage(msg.chatId, `❌ Посилання для входу вже не дійсне. Спробуйте ще раз на сайті.`);
      }
      return;
    }
  }

  if (text === "/start") return sendGuide(msg, lang);
  if (text === "/cancel") {
    await clearPending(msg.fromId);
    await sendMessage(msg.chatId, t(lang).cancelled);
    return;
  }
  if (text === "/password" || isPasswordButton(text)) {
    return handlePasswordRequest(msg.fromId, msg.chatId, lang);
  }
  if (text === "/login") return startLogin(msg, lang);
  if (text === "/requests" || isRequestsAdminButton(text)) return listRequests(msg, lang);
  if (text.startsWith("/resolve")) return resolveRequest(msg, lang);
  if (isRequestButton(text)) return startSupport(msg, lang);

  // Not a command/button: continue an in-progress flow if any.
  const pending = await getPending(msg.fromId);
  if (pending === "support") return saveSupport(msg, lang);
  if (pending === "admin_login") return handleLogin(msg, lang);

  // Nothing pending — nudge the user toward the buttons.
  return sendGuide(msg, lang);
}
