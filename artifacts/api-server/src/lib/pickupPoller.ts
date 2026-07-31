/**
 * Pickup Poller — runs every 5 minutes.
 *
 * Responsibility: auto-expire unit reservations that have passed their deadline
 * so the unit returns to "available" and can be claimed by another buyer.
 *
 * NOTE: Pickup reminders are handled separately by pickupReminder.ts which runs
 * every 60s, supports both orders (primary) and reserved units (secondary), and
 * stamps pickupReminderSentAt only after a confirmed successful Telegram delivery.
 */

import { db, productUnitsTable } from "@workspace/db";
import { eq, and, isNotNull, lt } from "drizzle-orm";
import { logger } from "./logger";

const POLL_INTERVAL_MS = 5 * 60 * 1_000; // 5 minutes

async function expireStaleReservations(): Promise<void> {
  const now = new Date();

  // Reset units whose reservation window has passed without payment
  const expired = await db
    .update(productUnitsTable)
    .set({
      status: "available",
      reservedByTelegramId: null,
      reservedUntil: null,
      pickupReminderSentAt: null,
      // Reset attempt counter so the next buyer of this unit gets a fresh slate
      reminderAttempts: 0,
      orderId: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(productUnitsTable.status, "reserved"),
        isNotNull(productUnitsTable.reservedUntil),
        lt(productUnitsTable.reservedUntil, now),
      ),
    )
    .returning({ id: productUnitsTable.id });

  if (expired.length > 0) {
    logger.info({ count: expired.length }, "Expired stale unit reservations → reset to available");
  }
}

async function runPickupPoller(): Promise<void> {
  await expireStaleReservations();
}

export function startPickupPoller(): void {
  setInterval(() => {
    runPickupPoller().catch((err: unknown) =>
      logger.error({ err }, "Pickup poller error"),
    );
  }, POLL_INTERVAL_MS);

  // Run immediately on startup to catch any pending expirations
  runPickupPoller().catch((err: unknown) =>
    logger.warn({ err }, "Pickup poller initial run error"),
  );

  logger.info("Pickup poller started (5min interval)");
}
