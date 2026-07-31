import crypto from "node:crypto";
import { logger } from "./logger";

const BOT_API = "https://api.telegram.org/bot";

function botToken(): string | undefined {
  return process.env.TELEGRAM_BOT_TOKEN;
}

function providerToken(): string | undefined {
  return process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN;
}

/**
 * Stable secret used as Telegram's `secret_token` for the webhook. Derived from
 * SESSION_SECRET so it survives restarts without needing a new secret, and is
 * sent back by Telegram in the `X-Telegram-Bot-Api-Secret-Token` header.
 *
 * Fails closed: throws when SESSION_SECRET is absent rather than falling back to
 * a predictable value, which would make the webhook forgeable.
 */
export function getWebhookSecret(): string {
  const base = process.env.SESSION_SECRET;
  if (!base) {
    throw new Error("SESSION_SECRET is required to secure the Telegram webhook");
  }
  return crypto.createHmac("sha256", base).update("telegram-webhook").digest("hex");
}

async function callBotApi(method: string, body: Record<string, unknown>): Promise<unknown> {
  const token = botToken();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  const resp = await fetch(`${BOT_API}${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await resp.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  if (!resp.ok || !json.ok) {
    throw new Error(`Telegram ${method} failed: ${json.description ?? resp.status}`);
  }
  return json.result;
}

export interface CreateInvoiceParams {
  title: string;
  description: string;
  /** Opaque payload echoed back in pre_checkout_query and successful_payment (<=128 bytes). */
  payload: string;
  currency: string;
  /** Amount in the smallest currency unit (e.g. cents for CAD). */
  amountMinorUnits: number;
  photoUrl?: string;
}

/**
 * Create a Telegram Payments invoice link. Requires TELEGRAM_PAYMENT_PROVIDER_TOKEN
 * (obtained from BotFather -> Bot Settings -> Payments -> connect Stripe).
 */
export async function createInvoiceLink(params: CreateInvoiceParams): Promise<string> {
  const provider = providerToken();
  if (!provider) {
    throw new Error("TELEGRAM_PAYMENT_PROVIDER_TOKEN is not set");
  }
  const body: Record<string, unknown> = {
    title: params.title.slice(0, 32),
    description: params.description.slice(0, 255),
    payload: params.payload,
    provider_token: provider,
    currency: params.currency,
    prices: [{ label: params.title.slice(0, 32), amount: params.amountMinorUnits }],
  };
  if (params.photoUrl) body.photo_url = params.photoUrl;
  const link = await callBotApi("createInvoiceLink", body);
  return String(link);
}

export async function answerPreCheckoutQuery(
  preCheckoutQueryId: string,
  ok: boolean,
  errorMessage?: string,
): Promise<void> {
  const body: Record<string, unknown> = { pre_checkout_query_id: preCheckoutQueryId, ok };
  if (!ok && errorMessage) body.error_message = errorMessage;
  await callBotApi("answerPreCheckoutQuery", body);
}

/**
 * Register the webhook so the bot receives pre_checkout_query and successful_payment
 * updates. Points at this environment's public domain.
 *
 * A bot has a single GLOBAL webhook and dev + production share the same bot token,
 * so whichever environment registered last owns it. That caused a real bug: a dev
 * restart would steal the webhook, so the owner's "get password" taps generated a
 * password in the DEV database while they were logging into the PUBLISHED app —
 * "wrong password" every time. To fix this permanently we ONLY register the webhook
 * in production (`REPLIT_DEPLOYMENT` is set in deployments, empty in dev). Production
 * therefore keeps the webhook no matter how often dev restarts, so the bot-issued
 * password always lands in the same database the owner logs into.
 */
export async function setTelegramWebhook(): Promise<void> {
  if (!process.env.REPLIT_DEPLOYMENT) {
    logger.info("Not a production deployment; skipping Telegram webhook registration so prod keeps ownership");
    return;
  }
  if (!botToken()) {
    logger.warn("TELEGRAM_BOT_TOKEN not set; skipping Telegram webhook setup");
    return;
  }
  const domain = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
  if (!domain) {
    logger.warn("REPLIT_DOMAINS not set; skipping Telegram webhook setup");
    return;
  }
  const url = `https://${domain}/api/telegram/webhook`;
  try {
    await callBotApi("setWebhook", {
      url,
      secret_token: getWebhookSecret(),
      allowed_updates: ["message", "pre_checkout_query"],
      drop_pending_updates: false,
    });
    logger.info({ url }, "Telegram webhook registered");
  } catch (err) {
    logger.error({ err }, "Failed to register Telegram webhook");
  }
}

/**
 * Re-register the Telegram webhook using an explicit token (e.g. right after the
 * admin saves a new bot token in platform settings). Unlike `setTelegramWebhook`
 * this runs in any environment and returns a result object so callers can surface
 * errors to the UI.
 */
export async function registerWebhookWithToken(
  token: string,
): Promise<{ ok: boolean; error?: string }> {
  const domain = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
  if (!domain) {
    return { ok: false, error: "REPLIT_DOMAINS not set; cannot determine webhook URL" };
  }
  const url = `https://${domain}/api/telegram/webhook`;
  try {
    const resp = await fetch(`${BOT_API}${token}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        secret_token: getWebhookSecret(),
        allowed_updates: ["message", "pre_checkout_query"],
        drop_pending_updates: false,
      }),
    });
    const json = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
    };
    if (!resp.ok || !json.ok) {
      const errMsg = `Telegram setWebhook failed: ${json.description ?? resp.status}`;
      logger.error({ url }, errMsg);
      return { ok: false, error: errMsg };
    }
    logger.info({ url }, "Telegram webhook re-registered after token update");
    return { ok: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    logger.error({ err }, "Failed to re-register Telegram webhook after token update");
    return { ok: false, error: errMsg };
  }
}

export interface InvoicePayload {
  productId: number;
  discountCode?: string;
}

export function encodeInvoicePayload(p: InvoicePayload): string {
  return Buffer.from(JSON.stringify(p)).toString("base64url");
}

export function decodeInvoicePayload(raw: string): InvoicePayload | null {
  try {
    const obj = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as InvoicePayload;
    if (typeof obj.productId !== "number") return null;
    return obj;
  } catch {
    return null;
  }
}
