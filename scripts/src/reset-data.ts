/**
 * Standalone buyer-data cleanup script.
 *
 * Deletes all buyer rows (users, orders, payments, wallet txns, conversations,
 * support requests, etc.) while preserving products, locations, admins,
 * and settings.  All deletes run inside a single transaction so a failure
 * leaves the DB untouched.
 *
 * Usage:
 *   DATABASE_URL=postgres://... pnpm --filter @workspace/scripts run reset-data
 *
 * Or rely on the DATABASE_URL already in the environment:
 *   pnpm --filter @workspace/scripts run reset-data
 */

import pg from "pg";

const { Pool } = pg;

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("ERROR: DATABASE_URL environment variable is not set.");
  process.exit(1);
}

// FK-safe delete order:
//  - messages first (FK → conversations AND users)
//  - conversations before users (NO ACTION FK on userId)
//  - everything else before users
const TABLES: string[] = [
  "messages",
  "delivery_requests",
  "referral_rewards",
  "wallet_transactions",
  "withdrawal_requests",
  "free_claims",
  "product_views",
  "reviews",
  "crypto_payments",
  "orders",
  "conversations",
  "support_requests",
  "bot_pending",
  "bot_processed_updates",
  "email_users",
  "users",
];

async function main() {
  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    console.log("Starting buyer data reset ...");
    await client.query("BEGIN");

    const deleted: Record<string, number> = {};
    for (const table of TABLES) {
      const result = await client.query(`DELETE FROM ${table}`);
      deleted[table] = result.rowCount ?? 0;
      console.log(`  ${table.padEnd(26)} ${deleted[table]} rows deleted`);
    }

    await client.query("COMMIT");
    console.log("\nBuyer data reset completed successfully.");
    console.log("Summary:", deleted);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("\nReset FAILED — transaction rolled back. DB is unchanged.");
    console.error(err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
