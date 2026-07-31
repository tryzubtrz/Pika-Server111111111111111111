import crypto from "node:crypto";
import { db, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

/**
 * Direct on-chain TON USDT payments. We NEVER hold the owner's wallet keys — the
 * TON ledger is public, so we only READ incoming transfers to the owner's
 * receiving address (via the public tonapi.io endpoint) to detect that a buyer
 * paid. Funds are entirely under the owner's control; the bot can never move them.
 */

/** Official Tether USD₮ jetton master on TON mainnet. */
export const USDT_JETTON_MASTER = "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs";
const USDT_DECIMALS = 6;
const TONAPI_BASE = "https://tonapi.io";
const SETTING_TON_ADDRESS = "ton_receiving_address";

/** Minutes a payment code stays valid / the buyer has to pay. On-chain
 * transfers (esp. TON) can be slow to confirm, so the window is generous. */
export const PAYMENT_WINDOW_MINUTES = 60;

/* ------------------------------------------------------------------ address */

export async function getReceivingAddress(): Promise<string | null> {
  const [row] = await db.select().from(settingsTable).where(eq(settingsTable.key, SETTING_TON_ADDRESS));
  return row?.value ?? null;
}

export async function setReceivingAddress(address: string): Promise<void> {
  await db
    .insert(settingsTable)
    .values({ key: SETTING_TON_ADDRESS, value: address, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settingsTable.key, set: { value: address, updatedAt: new Date() } });
  rawFormCache.delete(address);
}

/** Seed the receiving address from the TON_RECEIVING_ADDRESS env var if unset. */
export async function seedReceivingAddressFromEnv(): Promise<void> {
  const existing = await getReceivingAddress();
  if (existing) return;
  const env = process.env.TON_RECEIVING_ADDRESS?.trim();
  if (env) {
    await setReceivingAddress(env);
    logger.info("Seeded TON receiving address from env");
  }
}

export async function isTonConfigured(): Promise<boolean> {
  return Boolean(await getReceivingAddress());
}

/* ------------------------------------------------------------------ tonapi */

function tonapiHeaders(): Record<string, string> {
  const key = process.env.TONAPI_KEY?.trim();
  return key ? { Authorization: `Bearer ${key}` } : {};
}

// friendly/raw address -> canonical raw form ("0:<hex>"). Cached across calls.
const rawFormCache = new Map<string, string>();

export async function toRawAddress(address: string): Promise<string> {
  const cached = rawFormCache.get(address);
  if (cached) return cached;
  const resp = await fetch(`${TONAPI_BASE}/v2/address/${encodeURIComponent(address)}/parse`, {
    headers: tonapiHeaders(),
  });
  if (!resp.ok) throw new Error(`tonapi address parse failed: ${resp.status}`);
  const json = (await resp.json()) as { raw_form?: string };
  if (!json.raw_form) throw new Error("tonapi address parse: missing raw_form");
  rawFormCache.set(address, json.raw_form);
  return json.raw_form;
}

function rawEq(a: string | undefined | null, b: string): boolean {
  return typeof a === "string" && a.toLowerCase() === b.toLowerCase();
}

/**
 * Shape of one entry from tonapi's `/v2/accounts/{addr}/jettons/history`
 * endpoint. Each incoming/outgoing jetton movement is an "operation" (NOT the
 * `events[].actions[].JettonTransfer` shape used by the `/events` endpoint — do
 * not confuse the two). A text comment/memo rides in `payload` as a
 * `TextComment`, which is how the buyer's payment code reaches us.
 */
interface TonapiOperation {
  operation?: string;
  utime?: number;
  transaction_hash?: string;
  source?: { address?: string };
  destination?: { address?: string };
  amount?: string;
  jetton?: { address?: string; decimals?: number };
  payload?: { SumType?: string; Value?: { Text?: string } } | null;
}
interface TonapiJettonHistory {
  operations?: TonapiOperation[];
}

export interface IncomingTransfer {
  txHash: string;
  amountUsdt: number;
  comment: string | null;
  utime: number;
}

/** Extract a plain-text comment/memo from a tonapi operation payload, if any. */
function extractComment(payload: TonapiOperation["payload"]): string | null {
  if (payload && payload.SumType === "TextComment") {
    return payload.Value?.Text?.trim() || null;
  }
  return null;
}

/**
 * Read recent incoming USDT transfers to the owner's receiving address from the
 * public tonapi.io ledger. Read-only: no keys, no ability to move funds.
 *
 * tonapi's jettons/history returns an `operations` array; each transfer carries
 * `source`/`destination` (raw addresses), a raw `amount`, the `jetton` master,
 * and an optional `payload` TextComment. We keep only USDT transfers whose
 * destination is our wallet, and read the buyer's payment code from the comment.
 */
export async function fetchIncomingUsdtTransfers(limit = 50): Promise<IncomingTransfer[]> {
  const address = await getReceivingAddress();
  if (!address) return [];
  const [myRaw, usdtRaw] = await Promise.all([toRawAddress(address), toRawAddress(USDT_JETTON_MASTER)]);

  const resp = await fetch(
    `${TONAPI_BASE}/v2/accounts/${encodeURIComponent(address)}/jettons/history?limit=${limit}`,
    { headers: tonapiHeaders() },
  );
  if (!resp.ok) throw new Error(`tonapi jettons/history failed: ${resp.status}`);
  const json = (await resp.json()) as TonapiJettonHistory;

  const out: IncomingTransfer[] = [];
  for (const op of json.operations ?? []) {
    if (op.operation !== "transfer") continue;
    if (!rawEq(op.jetton?.address, usdtRaw)) continue; // only USDT
    if (!rawEq(op.destination?.address, myRaw)) continue; // only incoming to us
    const decimals = op.jetton?.decimals ?? USDT_DECIMALS;
    const amountUsdt = Number(op.amount ?? "0") / 10 ** decimals;
    out.push({
      txHash: op.transaction_hash ?? "",
      amountUsdt,
      comment: extractComment(op.payload),
      utime: op.utime ?? 0,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ fx / code */

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

let fxCache: { at: number; rates: Record<string, number> } | null = null;
const FX_TTL_MS = 30 * 60 * 1000;

async function getUsdRates(): Promise<Record<string, number>> {
  if (fxCache && Date.now() - fxCache.at < FX_TTL_MS) return fxCache.rates;
  const resp = await fetch("https://open.er-api.com/v6/latest/USD");
  if (!resp.ok) throw new Error(`FX rate fetch failed: ${resp.status}`);
  const json = (await resp.json()) as { result?: string; rates?: Record<string, number> };
  if (json.result !== "success" || !json.rates) throw new Error("FX rate fetch: bad response");
  fxCache = { at: Date.now(), rates: json.rates };
  return json.rates;
}

/** Convert a fiat amount to USDT (≈ USD), rounded to 2 decimals. */
export async function fiatToUsdt(amount: number, currency: string): Promise<number> {
  const cur = currency.toUpperCase();
  if (cur === "USD" || cur === "USDT") return round2(amount);
  const rates = await getUsdRates();
  const rate = rates[cur]; // units of `currency` per 1 USD
  if (!rate || rate <= 0) throw new Error(`No FX rate available for ${cur}`);
  return round2(amount / rate);
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no ambiguous chars

/** Generate a buyer-facing payment code like "PIKA-7GQ4KM". */
export function generatePaymentCode(): string {
  const bytes = crypto.randomBytes(6);
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  return `PIKA-${s}`;
}
