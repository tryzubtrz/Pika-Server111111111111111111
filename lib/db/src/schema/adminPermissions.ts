import { pgTable, serial, integer, text, boolean, timestamp, unique } from "drizzle-orm/pg-core";
import { adminsTable } from "./admins";

/**
 * Per-admin module permission overrides.
 * Owner can restrict or grant specific capabilities to individual admin accounts
 * via Constructor → Admins → [admin] page.
 */
export const adminPermissionsTable = pgTable(
  "admin_permissions",
  {
    id: serial("id").primaryKey(),
    adminId: integer("admin_id")
      .notNull()
      .references(() => adminsTable.id, { onDelete: "cascade" }),
    /** Feature/module key within the admin's role scope */
    moduleKey: text("module_key").notNull(),
    /** true = force on, false = force off for this admin */
    enabled: boolean("enabled").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("admin_perm_unique").on(table.adminId, table.moduleKey)],
);

export type AdminPermission = typeof adminPermissionsTable.$inferSelect;
