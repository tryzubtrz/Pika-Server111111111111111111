/**
 * Settings Cleanup — runs every hour.
 *
 * Responsibility: delete stale botlogin rows from the settings table.
 *
 * Bot login flow produces two value shapes:
 *   - `pending:{timestamp}` — token created, user has not yet opened the bot
 *   - `coded:{timestamp}:{codehash}:{telegramId}` — bot sent the code, waiting for verify
 *
 * Both are deleted on happy-path completion, but users who abandon mid-flow
 * leave orphaned rows.  We clean them up here:
 *   - `pending:*` rows older than 15 min (token expired; user never opened the bot)
 *   - `coded:*` rows older than 5 min (code expired; user never submitted the code)
 */

import { db, settingsTable } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

const POLL_INTERVAL_MS = 60 * 60 * 1_000; // 1 hour

const PENDING_MAX_AGE_MS = 15 * 60 * 1_000; // 15 minutes
const CODED_MAX_AGE_MS = 5 * 60 * 1_000; // 5 minutes

async function cleanupBotLoginTokens(): Promise<void> {
  const now = Date.now();

  const pendingCutoff = new Date(now - PENDING_MAX_AGE_MS);
  const codedCutoff = new Date(now - CODED_MAX_AGE_MS);

  // Delete stale pending tokens (user abandoned before opening the bot)
  const deletedPending = await db
    .delete(settingsTable)
    .where(
      sql`${settingsTable.key} LIKE ${"botlogin:%"}
          AND ${settingsTable.value} LIKE ${"pending:%"}
          AND ${settingsTable.updatedAt} < ${pendingCutoff}`,
    )
    .returning({ key: settingsTable.key });

  // Delete stale coded tokens (user opened the bot but never submitted the code)
  const deletedCoded = await db
    .delete(settingsTable)
    .where(
      sql`${settingsTable.key} LIKE ${"botlogin:%"}
          AND ${settingsTable.value} LIKE ${"coded:%"}
          AND ${settingsTable.updatedAt} < ${codedCutoff}`,
    )
    .returning({ key: settingsTable.key });

  const totalDeleted = deletedPending.length + deletedCoded.length;
  if (totalDeleted > 0) {
    logger.info(
      { pending: deletedPending.length, coded: deletedCoded.length },
      "Cleaned up stale botlogin tokens from settings table",
    );
  }
}

export function startSettingsCleanup(): void {
  setInterval(() => {
    cleanupBotLoginTokens().catch((err: unknown) =>
      logger.error({ err }, "Settings cleanup error"),
    );
  }, POLL_INTERVAL_MS);

  // Run immediately on startup to clear any existing backlog
  cleanupBotLoginTokens().catch((err: unknown) =>
    logger.warn({ err }, "Settings cleanup initial run error"),
  );

  logger.info("Settings cleanup started (1h interval)");
}
