/**
 * Founders — owner hierarchy management.
 *
 * Tier model:
 *   super_founder  — cannot be removed; can add/remove other founders
 *   founder        — full owner rights; cannot remove super_founder
 *   owner          — management rights; cannot manage founders
 *
 * Only super_founders can access these routes.
 */

import { Router } from "express";
import { db, foundersTable } from "@workspace/db";
import { eq, and, ne } from "drizzle-orm";
import { requireMainAdmin } from "../middlewares/adminAuth";
import crypto from "crypto";

const router = Router();

// Simple check: is current session a founder?
async function getFounderFromSession(req: unknown): Promise<typeof foundersTable.$inferSelect | null> {
  const session = (req as { adminSession?: { telegramId?: number } }).adminSession;
  if (!session?.telegramId) return null;

  const [founder] = await db
    .select()
    .from(foundersTable)
    .where(eq(foundersTable.telegramId, session.telegramId));
  return founder ?? null;
}

// GET /admin/founders — list all founders
router.get("/admin/founders", requireMainAdmin, async (req, res): Promise<void> => {
  const me = await getFounderFromSession(req);
  // Any main admin can view; only super_founder/founder can manage
  const founders = await db.select().from(foundersTable).orderBy(foundersTable.createdAt);
  res.json({ founders, myTier: me?.tier ?? null });
});

// POST /admin/founders — add a founder (by Telegram ID or email invite)
router.post("/admin/founders", requireMainAdmin, async (req, res): Promise<void> => {
  const me = await getFounderFromSession(req);
  if (!me || (me.tier !== "super_founder" && me.tier !== "founder")) {
    res.status(403).json({ error: "Only founders can add other owners" });
    return;
  }

  const { telegramId, email, displayName, tier } = req.body as {
    telegramId?: number;
    email?: string;
    displayName?: string;
    tier?: string;
  };

  if (!telegramId && !email) {
    res.status(400).json({ error: "Provide telegramId or email" });
    return;
  }

  // Non-super founders cannot create super_founders
  const newTier = tier === "super_founder" && me.tier === "super_founder" ? "super_founder" : "founder";

  let inviteToken: string | null = null;
  let inviteTokenExpiresAt: Date | null = null;

  if (email && !telegramId) {
    // Email invite flow
    inviteToken = crypto.randomBytes(32).toString("hex");
    inviteTokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h
    // TODO: send email with invite link
  }

  const [founder] = await db
    .insert(foundersTable)
    .values({
      telegramId: telegramId ?? null,
      email: email ?? null,
      displayName: displayName ?? null,
      tier: newTier,
      addedById: me.id,
      inviteToken,
      inviteTokenExpiresAt,
    })
    .onConflictDoNothing()
    .returning();

  res.json({ ok: true, founder });
});

// DELETE /admin/founders/:id — remove a founder
router.delete("/admin/founders/:id", requireMainAdmin, async (req, res): Promise<void> => {
  const me = await getFounderFromSession(req);
  if (!me || me.tier !== "super_founder") {
    res.status(403).json({ error: "Only super_founder can remove other founders" });
    return;
  }

  const targetId = Number(req.params.id);
  const [target] = await db.select().from(foundersTable).where(eq(foundersTable.id, targetId));

  if (!target) { res.status(404).json({ error: "Founder not found" }); return; }
  if (target.id === me.id) { res.status(400).json({ error: "Cannot remove yourself" }); return; }

  await db.update(foundersTable)
    .set({ isActive: false })
    .where(eq(foundersTable.id, targetId));

  res.json({ ok: true });
});

// POST /admin/founders/transfer-super — transfer super_founder status (irreversible)
router.post("/admin/founders/transfer-super", requireMainAdmin, async (req, res): Promise<void> => {
  const me = await getFounderFromSession(req);
  if (!me || me.tier !== "super_founder") {
    res.status(403).json({ error: "Only super_founder can transfer status" });
    return;
  }

  const { targetFounderId, confirmPhrase } = req.body as { targetFounderId?: number; confirmPhrase?: string };

  if (confirmPhrase !== "TRANSFER ALL RIGHTS") {
    res.status(400).json({ error: "Must confirm with phrase 'TRANSFER ALL RIGHTS'" });
    return;
  }

  if (!targetFounderId) { res.status(400).json({ error: "targetFounderId required" }); return; }

  const [target] = await db.select().from(foundersTable).where(eq(foundersTable.id, targetFounderId));
  if (!target || !target.isActive) { res.status(404).json({ error: "Target founder not found" }); return; }

  // Promote target, demote self to founder
  await db.update(foundersTable).set({ tier: "super_founder" }).where(eq(foundersTable.id, targetFounderId));
  await db.update(foundersTable).set({ tier: "founder" }).where(eq(foundersTable.id, me.id));

  res.json({ ok: true, message: "Super founder status transferred. You are now a founder." });
});

export default router;
