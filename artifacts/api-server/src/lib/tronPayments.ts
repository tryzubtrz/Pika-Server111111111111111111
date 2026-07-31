import { db, settingsTable, cryptoPaymentsTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { fiatToUsdt } from "./tonPayments";
import { logger } from "./logger";

/**
 * Direct on-chain TRON (TRC-20) USDT payments. As with TON, we NEVER hold the
 * owner's wallet keys — the TRON ledger is public, so we only READ incoming
 * TRC-20 USDT transfers to the owner's receiving address (via the public
 * TronGrid endpoint) to detect that a buyer paid.
 *
 * IMPORTANT: standard TRC-20 transfers have no comment/memo field, so we cannot
 * carry a payment code on-chain. Instead each pending TRON payment gets a UNIQUE
 * exact amount (a sub-cent micro-tail added to the price); the poller matches an
 * incoming transfer by that exact amount. Buyers must send exactly `amountUsdt`.
 */

/** Official Tether USD₮ TRC-20 contract on TRON mainnet (6 decimals). */
export const USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const USDT_DECIMALS = 6;
const TRONGRID_BASE = "https://api.trongrid.io";
const SETTING_TRON_ADDRESS = "tron_receiving_address";

/** Re-export the shared FX helper so callers can convert fiat → USDT. */
export { fiatToUsdt };

/* ------------------------------------------------------------------ address */

/** TRON base58 mainnet address: leading "T", 34 base58 chars total. */
const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;

export function isValidTronAddress(address: string): boolean {
  return TRON_ADDRESS_RE.test(address.trim());
}

export async function getTronReceivingAddress(): Promise<string | null> {
  const [row] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.key, SETTING_TRON_ADDRESS));
  return row?.value ?? null;
}

export async function setTronReceivingAddress(address: string): Promise<void> {
  await db
    .insert(settingsTable)
    .values({ key: SETTING_TRON_ADDRESS, value: address, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settingsTable.key,
      set: { value: address, updatedAt: new Date() },
    });
}

/** Seed the receiving address from the TRON_RECEIVING_ADDRESS env var if unset. */
export async function seedTronReceivingAddressFromEnv(): Promise<void> {
  const existing = await getTronReceivingAddress();
  if (existing) return;
  const env = process.env.TRON_RECEIVING_ADDRESS?.trim();
  if (env && isValidTronAddress(env)) {
    await setTronReceivingAddress(env);
    logger.info("Seeded TRON receiving address from env");
  }
}

export async function isTronConfigured(): Promise<boolean> {
  return Boolean(await getTronReceivingAddress());
}

/* ------------------------------------------------------------------ amounts */

/**
 * Pick a USDT amount that is unique among currently-pending TRON payments, by
 * adding a tiny random micro-tail (< $0.01) to the base amount. The poller
 * matches incoming transfers by exact amount, so uniqueness is what ties a
 * transfer to an order (TRON has no memo). Returns a number with 6-dp precision.
 */
export async function pickUniqueTronAmount(baseUsdt: number): Promise<number> {
  const baseMicros = Math.round(baseUsdt * 1e6);
  const rows = await db
    .select({ amountUsdt: cryptoPaymentsTable.amountUsdt })
    .from(cryptoPaymentsTable)
    .where(
      and(eq(cryptoPaymentsTable.status, "pending"), eq(cryptoPaymentsTable.network, "tron")),
    );
  const taken = new Set(rows.map((r) => Math.round(Number(r.amountUsdt) * 1e6)));
  for (let i = 0; i < 50; i++) {
    const tail = 1 + Math.floor(Math.random() * 9999); // 0.000001 .. 0.009999 USDT
    const micros = baseMicros + tail;
    if (!taken.has(micros)) return micros / 1e6;
  }
  // Extremely unlikely fallback: derive a tail from the clock.
  return (baseMicros + ((Date.now() % 9999) + 1)) / 1e6;
}

/* ---------------------------------------------------------------- trongrid */

function trongridHeaders(): Record<string, string> {
  const key = process.env.TRONGRID_API_KEY?.trim();
  return key ? { "TRON-PRO-API-KEY": key } : {};
}

interface TrongridTrc20Tx {
  transaction_id?: string;
  from?: string;
  to?: string;
  type?: string;
  value?: string;
  block_timestamp?: number;
  token_info?: { address?: string; decimals?: number };
}
interface TrongridTrc20Response {
  data?: TrongridTrc20Tx[];
}

export interface IncomingTronTransfer {
  txHash: string;
  amountUsdt: number;
  to: string;
  utime: number;
}

/**
 * Read recent incoming USDT (TRC-20) transfers to the owner's receiving address
 * from the public TronGrid ledger. Read-only: no keys, no ability to move funds.
 */
export async function fetchIncomingUsdtTrc20Transfers(limit = 50): Promise<IncomingTronTransfer[]> {
  const address = await getTronReceivingAddress();
  if (!address) return [];

  const url =
    `${TRONGRID_BASE}/v1/accounts/${encodeURIComponent(address)}/transactions/trc20` +
    `?only_to=true&only_confirmed=true&contract_address=${USDT_TRC20_CONTRACT}` +
    `&limit=${limit}&order_by=block_timestamp,desc`;
  const resp = await fetch(url, { headers: trongridHeaders() });
  if (!resp.ok) throw new Error(`trongrid trc20 history failed: ${resp.status}`);
  const json = (await resp.json()) as TrongridTrc20Response;

  const out: IncomingTronTransfer[] = [];
  for (const tx of json.data ?? []) {
    if (tx.type && tx.type !== "Transfer") continue;
    if (tx.token_info?.address && tx.token_info.address !== USDT_TRC20_CONTRACT) continue;
    if (tx.to !== address) continue; // only incoming to us
    const decimals = tx.token_info?.decimals ?? USDT_DECIMALS;
    const amountUsdt = Number(tx.value ?? "0") / 10 ** decimals;
    out.push({
      txHash: tx.transaction_id ?? "",
      amountUsdt,
      to: tx.to ?? "",
      utime: tx.block_timestamp ?? 0,
    });
  }
  return out;
}
