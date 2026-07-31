import { pgTable, serial, bigint, text, boolean, timestamp, unique } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

/**
 * Per-user module permission overrides.
 * When a row exists, it overrides the global feature flag for that user.
 * null = inherit global; true = force enabled; false = force disabled.
 * Owner can manage these via the Constructor → Buyers → [user] page.
 */
export const userPermissionsTable = pgTable(
  "user_permissions",
  {
    id: serial("id").primaryKey(),
    telegramId: bigint("telegram_id", { mode: "number" })
      .notNull()
      .references(() => usersTable.telegramId, { onDelete: "cascade" }),
    /** Feature/module key, same namespace as FEATURE_DEFINITIONS + MODULE_DEFINITIONS */
    moduleKey: text("module_key").notNull(),
    /** true = force on, false = force off (regardless of global setting) */
    enabled: boolean("enabled").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("user_perm_unique").on(table.telegramId, table.moduleKey)],
);

export type UserPermission = typeof userPermissionsTable.$inferSelect;
