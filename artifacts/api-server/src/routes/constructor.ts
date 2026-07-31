/**
 * Site Constructor — owner controls every module, feature, and permission
 * from a single beautiful admin UI without touching code.
 *
 * Routes:
 *  GET  /admin/constructor/modules           — list all modules with global state
 *  PATCH /admin/constructor/modules/:key     — toggle global module on/off
 *  GET  /admin/constructor/users             — list buyers with permission overrides
 *  GET  /admin/constructor/users/:id/permissions — get one buyer's overrides
 *  PUT  /admin/constructor/users/:id/permissions — set buyer overrides
 *  GET  /admin/constructor/admins            — list admins with permission overrides
 *  GET  /admin/constructor/admins/:id/permissions — get one admin's overrides
 *  PUT  /admin/constructor/admins/:id/permissions — set admin overrides
 */

import { Router } from "express";
import { db, settingsTable, userPermissionsTable, adminPermissionsTable, usersTable, adminsTable } from "@workspace/db";
import { eq, inArray, and } from "drizzle-orm";
import { requireMainAdmin } from "../middlewares/adminAuth";
import { FEATURE_DEFINITIONS, MODULE_DEFINITIONS, listFeatures, setFeatureEnabled } from "../lib/features";

const router = Router();

// ---------------------------------------------------------------------------
// Module definitions (all toggleable from the constructor)
// ---------------------------------------------------------------------------

/** Combined list of all modules (features + constructor-specific) */
function getAllModules() {
  return [
    ...FEATURE_DEFINITIONS.map((f) => ({
      key: f.key,
      label: f.label,
      description: f.description,
      defaultEnabled: f.defaultEnabled,
      group: f.group,
      scope: "global" as const,
    })),
    ...MODULE_DEFINITIONS.map((m) => ({
      key: m.key,
      label: m.label,
      description: m.description,
      defaultEnabled: m.defaultEnabled,
      group: m.group,
      scope: m.scope,
    })),
  ];
}

// GET /admin/constructor/modules
router.get("/admin/constructor/modules", requireMainAdmin, async (_req, res): Promise<void> => {
  const features = await listFeatures();
  const featureMap = new Map(features.map((f) => [f.key, f.enabled]));
  const all = getAllModules().filter((m) => m.scope === "admin" || m.scope === "global");
  const result = all.map((m) => ({
    key: m.key,
    label: m.label,
    description: m.description,
    group: m.group,
    scope: m.scope,
    enabled: featureMap.get(m.key) ?? m.defaultEnabled,
  }));
  res.json(result);
});

// PATCH /admin/constructor/modules/:key
router.patch("/admin/constructor/modules/:key", requireMainAdmin, async (req, res): Promise<void> => {
  const key = req.params.key as string;
  const all = getAllModules().filter((m) => m.scope === "admin" || m.scope === "global");
  const def = all.find((m) => m.key === key);
  if (!def) {
    res.status(404).json({ error: "Unknown module key" });
    return;
  }
  const { enabled } = req.body as { enabled?: unknown };
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be a boolean" });
    return;
  }
  await setFeatureEnabled(key, enabled);
  res.json({ key, enabled });
});

// ---------------------------------------------------------------------------
// Per-user permission overrides
// ---------------------------------------------------------------------------

// GET /admin/constructor/users
router.get("/admin/constructor/users", requireMainAdmin, async (_req, res): Promise<void> => {
  const users = await db
    .select({
      telegramId: usersTable.telegramId,
      username: usersTable.username,
      firstName: usersTable.firstName,
      isBanned: usersTable.isBanned,
    })
    .from(usersTable)
    .orderBy(usersTable.createdAt);

  const perms = await db.select().from(userPermissionsTable);
  const permMap = new Map<number, Record<string, boolean>>();
  for (const p of perms) {
    if (!permMap.has(p.telegramId)) permMap.set(p.telegramId, {});
    permMap.get(p.telegramId)![p.moduleKey] = p.enabled;
  }

  const result = users.map((u) => ({
    ...u,
    overrides: permMap.get(u.telegramId) ?? {},
    overrideCount: Object.keys(permMap.get(u.telegramId) ?? {}).length,
  }));
  res.json(result);
});

// GET /admin/constructor/users/:id/permissions
router.get("/admin/constructor/users/:id/permissions", requireMainAdmin, async (req, res): Promise<void> => {
  const telegramId = Number(req.params.id);
  if (!telegramId) { res.status(400).json({ error: "invalid id" }); return; }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.telegramId, telegramId));
  if (!user) { res.status(404).json({ error: "User not found" }); return; }

  const perms = await db.select().from(userPermissionsTable).where(eq(userPermissionsTable.telegramId, telegramId));
  const overrides = Object.fromEntries(perms.map((p) => [p.moduleKey, p.enabled]));

  const features = await listFeatures();
  const featureMap = new Map(features.map((f) => [f.key, f.enabled]));
  const all = getAllModules().filter((m) => m.scope !== "admin_only");

  const modules = all.map((m) => ({
    key: m.key,
    label: m.label,
    description: m.description,
    group: m.group,
    globalEnabled: featureMap.get(m.key) ?? m.defaultEnabled,
    override: overrides[m.key] ?? null,
  }));

  res.json({
    user: { telegramId: user.telegramId, username: user.username, firstName: user.firstName },
    modules,
  });
});

// PUT /admin/constructor/users/:id/permissions
router.put("/admin/constructor/users/:id/permissions", requireMainAdmin, async (req, res): Promise<void> => {
  const telegramId = Number(req.params.id);
  if (!telegramId) { res.status(400).json({ error: "invalid id" }); return; }

  const overrides = req.body as Record<string, boolean | null>;

  for (const [key, val] of Object.entries(overrides)) {
    if (val === null) {
      // Remove override → inherit global
      await db.delete(userPermissionsTable)
        .where(and(eq(userPermissionsTable.telegramId, telegramId), eq(userPermissionsTable.moduleKey, key)));
    } else if (typeof val === "boolean") {
      await db
        .insert(userPermissionsTable)
        .values({ telegramId, moduleKey: key, enabled: val, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [userPermissionsTable.telegramId, userPermissionsTable.moduleKey],
          set: { enabled: val, updatedAt: new Date() },
        });
    }
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Per-admin permission overrides
// ---------------------------------------------------------------------------

// GET /admin/constructor/admins
router.get("/admin/constructor/admins", requireMainAdmin, async (_req, res): Promise<void> => {
  const admins = await db
    .select({
      id: adminsTable.id,
      username: adminsTable.username,
      role: adminsTable.role,
      isActive: adminsTable.isActive,
      isMain: adminsTable.isMain,
      telegramId: adminsTable.telegramId,
    })
    .from(adminsTable)
    .orderBy(adminsTable.createdAt);

  const perms = await db.select().from(adminPermissionsTable);
  const permMap = new Map<number, Record<string, boolean>>();
  for (const p of perms) {
    if (!permMap.has(p.adminId)) permMap.set(p.adminId, {});
    permMap.get(p.adminId)![p.moduleKey] = p.enabled;
  }

  const result = admins.map((a) => ({
    ...a,
    overrides: permMap.get(a.id) ?? {},
    overrideCount: Object.keys(permMap.get(a.id) ?? {}).length,
  }));
  res.json(result);
});

// GET /admin/constructor/admins/:id/permissions
router.get("/admin/constructor/admins/:id/permissions", requireMainAdmin, async (req, res): Promise<void> => {
  const adminId = Number(req.params.id);
  if (!adminId) { res.status(400).json({ error: "invalid id" }); return; }

  const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.id, adminId));
  if (!admin) { res.status(404).json({ error: "Admin not found" }); return; }

  const perms = await db.select().from(adminPermissionsTable).where(eq(adminPermissionsTable.adminId, adminId));
  const overrides = Object.fromEntries(perms.map((p) => [p.moduleKey, p.enabled]));

  const features = await listFeatures();
  const featureMap = new Map(features.map((f) => [f.key, f.enabled]));
  const all = getAllModules().filter((m) => m.scope === "admin" || m.scope === "global");
  const modules = all.map((m) => ({
    key: m.key,
    label: m.label,
    description: m.description,
    group: m.group,
    globalEnabled: featureMap.get(m.key) ?? m.defaultEnabled,
    override: overrides[m.key] ?? null,
  }));

  res.json({
    admin: { id: admin.id, username: admin.username, role: admin.role, isActive: admin.isActive },
    modules,
  });
});

// PUT /admin/constructor/admins/:id/permissions
router.put("/admin/constructor/admins/:id/permissions", requireMainAdmin, async (req, res): Promise<void> => {
  const adminId = Number(req.params.id);
  if (!adminId) { res.status(400).json({ error: "invalid id" }); return; }

  const overrides = req.body as Record<string, boolean | null>;

  for (const [key, val] of Object.entries(overrides)) {
    if (val === null) {
      await db.delete(adminPermissionsTable)
        .where(and(eq(adminPermissionsTable.adminId, adminId), eq(adminPermissionsTable.moduleKey, key)));
    } else if (typeof val === "boolean") {
      await db
        .insert(adminPermissionsTable)
        .values({ adminId, moduleKey: key, enabled: val, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [adminPermissionsTable.adminId, adminPermissionsTable.moduleKey],
          set: { enabled: val, updatedAt: new Date() },
        });
    }
  }
  res.json({ ok: true });
});


export default router;
