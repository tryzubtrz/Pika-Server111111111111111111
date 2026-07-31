/**
 * Platform Settings — owner can configure bot token, owner Telegram ID,
 * bot username, and other platform-level settings from the admin panel.
 * All values are stored in the settings table (key-value).
 */

import { Router } from "express";
import { db, settingsTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { requireMainAdmin } from "../middlewares/adminAuth";
import { invalidateBotConfigCache, getBotToken } from "../lib/telegramApi";
import { registerWebhookWithToken } from "../lib/telegramPayments";
import { registerBotCommands } from "../lib/adminPassword";
import { getMaxOpenInvoices, setMaxOpenInvoices } from "../lib/features";
import { isEmailConfigured } from "../lib/sendEmail";
import { logger } from "../lib/logger";

const router = Router();

const PLATFORM_KEYS = [
  "telegram_bot_token",
  "telegram_bot_username",
  "owner_telegram_id",
  "app_name",
  "app_tagline",
  "app_theme_color",
  "max_open_invoices",
];

// GET /admin/platform-settings — return all platform settings (token masked)
router.get("/admin/platform-settings", requireMainAdmin, async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(settingsTable)
    .where(inArray(settingsTable.key, PLATFORM_KEYS));

  const map: Record<string, string | null> = {};
  for (const key of PLATFORM_KEYS) map[key] = null;
  for (const row of rows) {
    // Mask the bot token — only show last 6 chars
    if (row.key === "telegram_bot_token" && row.value) {
      map[row.key] = "•".repeat(Math.max(0, row.value.length - 6)) + row.value.slice(-6);
    } else {
      map[row.key] = row.value;
    }
  }
  const tokenRow = rows.find((r) => r.key === "telegram_bot_token");
  const maxInvoices = await getMaxOpenInvoices();
  const emailConfigured = isEmailConfigured();
  res.json({
    ...map,
    has_bot_token: !!tokenRow?.value,
    max_open_invoices: maxInvoices,
    email_configured: emailConfigured,
  });
});

// PUT /admin/platform-settings/bot — update bot token and/or username
router.put("/admin/platform-settings/bot", requireMainAdmin, async (req, res): Promise<void> => {
  const { token, username } = req.body as { token?: string; username?: string };

  if (token !== undefined) {
    if (typeof token !== "string" || token.trim().length < 10) {
      res.status(400).json({ error: "Invalid bot token" });
      return;
    }
    await upsertSetting("telegram_bot_token", token.trim());
    logger.info("Telegram bot token updated via platform settings");
  }

  if (username !== undefined && typeof username === "string") {
    await upsertSetting("telegram_bot_username", username.replace(/^@/, "").trim());
  }

  invalidateBotConfigCache();

  // After saving a new token, immediately re-register the webhook and bot commands
  // so the bot starts receiving messages without a server restart.
  let webhookError: string | undefined;
  if (token !== undefined) {
    const freshToken = await getBotToken();
    if (freshToken) {
      const webhookResult = await registerWebhookWithToken(freshToken);
      if (!webhookResult.ok) {
        webhookError = webhookResult.error;
        logger.warn({ webhookError }, "Webhook re-registration failed after token update");
      }
      // Register commands in background — failure here is non-critical
      void registerBotCommands(freshToken);
    }
  }

  res.json({ ok: true, ...(webhookError !== undefined ? { webhookError } : {}) });
});

// PUT /admin/platform-settings/owner — update owner Telegram ID
router.put("/admin/platform-settings/owner", requireMainAdmin, async (req, res): Promise<void> => {
  const { telegramId } = req.body as { telegramId?: string | number };
  if (!telegramId) {
    res.status(400).json({ error: "telegramId is required" });
    return;
  }
  await upsertSetting("owner_telegram_id", String(telegramId));
  invalidateBotConfigCache();
  logger.info({ telegramId }, "Owner Telegram ID updated via platform settings");
  res.json({ ok: true });
});

// PUT /admin/platform-settings/app — update app name, tagline, theme color
router.put("/admin/platform-settings/app", requireMainAdmin, async (req, res): Promise<void> => {
  const { name, tagline, themeColor } = req.body as {
    name?: string;
    tagline?: string;
    themeColor?: string;
  };
  if (name !== undefined && typeof name === "string") {
    await upsertSetting("app_name", name.trim());
  }
  if (tagline !== undefined && typeof tagline === "string") {
    await upsertSetting("app_tagline", tagline.trim());
  }
  if (themeColor !== undefined && typeof themeColor === "string") {
    await upsertSetting("app_theme_color", themeColor.trim());
  }
  res.json({ ok: true });
});

// PUT /admin/platform-settings/max-invoices — update max open invoices per buyer
router.put("/admin/platform-settings/max-invoices", requireMainAdmin, async (req, res): Promise<void> => {
  const { maxInvoices } = req.body as { maxInvoices?: number };
  const n = Number(maxInvoices);
  if (!maxInvoices || isNaN(n) || n < 1 || n > 100) {
    res.status(400).json({ error: "maxInvoices must be between 1 and 100" });
    return;
  }
  await setMaxOpenInvoices(n);
  logger.info({ maxInvoices: n }, "Max open invoices updated");
  res.json({ ok: true });
});

// GET /platform-info — public info (name, tagline, bot username) for frontend
router.get("/platform-info", async (_req, res): Promise<void> => {
  const PUBLIC_KEYS = ["app_name", "app_tagline", "app_theme_color", "telegram_bot_username"];
  const rows = await db
    .select()
    .from(settingsTable)
    .where(inArray(settingsTable.key, PUBLIC_KEYS));

  const map: Record<string, string | null> = {
    app_name: "PikaDrop",
    app_tagline: "Mystery drops hidden across the city",
    app_theme_color: "#f59e0b",
    telegram_bot_username: null,
  };
  for (const row of rows) {
    if (row.value) map[row.key] = row.value;
  }
  res.json(map);
});

async function upsertSetting(key: string, value: string): Promise<void> {
  await db
    .insert(settingsTable)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settingsTable.key,
      set: { value, updatedAt: new Date() },
    });
}

export default router;
