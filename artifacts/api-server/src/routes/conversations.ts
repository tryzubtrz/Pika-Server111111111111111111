import { Router, type IRouter } from "express";
import { desc, eq, sql, and } from "drizzle-orm";
import {
  db,
  conversationsTable,
  messagesTable,
  usersTable,
} from "@workspace/db";
import { requireSalesAdmin, getAdminContext } from "../middlewares/adminAuth";
import {
  requireTelegramUser,
  getTelegramUserFromRequest,
} from "../middlewares/telegramAuth";

const router: IRouter = Router();

// ─── Helpers ────────────────────────────────────────────────────────────────

function msgToDto(m: typeof messagesTable.$inferSelect) {
  return {
    id: m.id,
    conversationId: m.conversationId,
    senderRole: m.senderRole,
    senderId: m.senderId,
    body: m.body ?? null,
    attachmentUrl: m.attachmentUrl ?? null,
    attachmentType: m.attachmentType ?? null,
    createdAt: m.createdAt.toISOString(),
    deletedAt: m.deletedAt?.toISOString() ?? null,
  };
}

async function getOrCreate(userId: number, type: string = "general") {
  const [existing] = await db
    .select()
    .from(conversationsTable)
    .where(and(eq(conversationsTable.userId, userId), eq(conversationsTable.type, type)))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(conversationsTable)
    .values({ userId, type })
    .returning();
  return created!;
}

async function convToDto(conv: typeof conversationsTable.$inferSelect) {
  const [user] = await db
    .select({ username: usersTable.username, firstName: usersTable.firstName })
    .from(usersTable)
    .where(eq(usersTable.telegramId, conv.userId))
    .limit(1);

  const [lastMsg] = await db
    .select({ body: messagesTable.body, attachmentType: messagesTable.attachmentType })
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, conv.id))
    .orderBy(desc(messagesTable.createdAt))
    .limit(1);

  const lastMessagePreview = lastMsg
    ? (lastMsg.body?.slice(0, 80) ?? (lastMsg.attachmentType === "image" ? "📷 Image" : "📎 File"))
    : null;

  return {
    id: conv.id,
    userId: conv.userId,
    type: conv.type,
    username: user?.username ?? null,
    firstName: user?.firstName ?? null,
    lastMessageAt: conv.lastMessageAt.toISOString(),
    unreadByAdmin: conv.unreadByAdmin,
    unreadByUser: conv.unreadByUser,
    lastMessagePreview,
  };
}

async function afterUserSend(convId: number) {
  await db
    .update(conversationsTable)
    .set({
      lastMessageAt: new Date(),
      unreadByAdmin: sql`${conversationsTable.unreadByAdmin} + 1`,
    })
    .where(eq(conversationsTable.id, convId));
}

async function afterAdminSend(convId: number) {
  await db
    .update(conversationsTable)
    .set({
      lastMessageAt: new Date(),
      unreadByUser: sql`${conversationsTable.unreadByUser} + 1`,
    })
    .where(eq(conversationsTable.id, convId));
}

// ─── User endpoints: multi-conversation (/me/conversations*) ─────────────────

/** List all conversations for the current user. */
router.get("/me/conversations", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const rows = await db
    .select()
    .from(conversationsTable)
    .where(eq(conversationsTable.userId, user.id))
    .orderBy(desc(conversationsTable.lastMessageAt));

  const dtos = await Promise.all(rows.map(convToDto));
  res.json(dtos);
});

/** List messages in any of the current user's conversations. */
router.get("/me/conversations/:id/messages", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [conv] = await db
    .select()
    .from(conversationsTable)
    .where(and(eq(conversationsTable.id, id), eq(conversationsTable.userId, user.id)))
    .limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }

  const rows = await db
    .select()
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, id))
    .orderBy(messagesTable.createdAt);

  res.json(rows.map(msgToDto));
});

/** Send a message in any of the current user's conversations. */
router.post("/me/conversations/:id/messages", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [conv] = await db
    .select()
    .from(conversationsTable)
    .where(and(eq(conversationsTable.id, id), eq(conversationsTable.userId, user.id)))
    .limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }

  const { body, attachmentUrl, attachmentType } = req.body as {
    body?: unknown;
    attachmentUrl?: unknown;
    attachmentType?: unknown;
  };

  if ((typeof body !== "string" || body.trim().length === 0) && typeof attachmentUrl !== "string") {
    res.status(400).json({ error: "body or attachmentUrl is required" });
    return;
  }
  if (typeof body === "string" && body.length > 4000) {
    res.status(400).json({ error: "Message too long (max 4000 characters)" });
    return;
  }

  const [msg] = await db
    .insert(messagesTable)
    .values({
      conversationId: conv.id,
      senderRole: "user",
      senderId: String(user.id),
      body: typeof body === "string" && body.trim() ? body.trim() : null,
      attachmentUrl: typeof attachmentUrl === "string" ? attachmentUrl : null,
      attachmentType: attachmentType === "image" || attachmentType === "file" ? attachmentType : null,
    })
    .returning();

  await afterUserSend(conv.id);
  res.status(201).json(msgToDto(msg!));
});

/** Delete one of the current user's own messages (from any owned conversation). */
router.delete("/me/conversations/:id/messages/:messageId", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const id = parseInt(String(req.params.id ?? ""), 10);
  const messageId = parseInt(String(req.params.messageId ?? ""), 10);
  if (isNaN(id) || isNaN(messageId)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [conv] = await db
    .select()
    .from(conversationsTable)
    .where(and(eq(conversationsTable.id, id), eq(conversationsTable.userId, user.id)))
    .limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }

  const [msg] = await db.select().from(messagesTable).where(eq(messagesTable.id, messageId)).limit(1);
  if (!msg || msg.conversationId !== conv.id || msg.senderRole !== "user" || msg.senderId !== String(user.id)) {
    res.status(403).json({ error: "Cannot delete this message" });
    return;
  }

  await db.update(messagesTable).set({ deletedAt: new Date() }).where(eq(messagesTable.id, messageId));
  res.json({ success: true });
});

/** Mark any of the current user's conversations as read. */
router.patch("/me/conversations/:id/read", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [conv] = await db
    .select()
    .from(conversationsTable)
    .where(and(eq(conversationsTable.id, id), eq(conversationsTable.userId, user.id)))
    .limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }

  await db.update(conversationsTable).set({ unreadByUser: 0 }).where(eq(conversationsTable.id, id));
  res.json({ success: true });
});

// ─── User endpoints: legacy single-conversation (/me/conversation*) ──────────
// Kept for backward compatibility; always targets the "general" conversation.

/** Get (or create) the current user's general conversation with admins. */
router.get("/me/conversation", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }
  const conv = await getOrCreate(user.id, "general");
  res.json(await convToDto(conv));
});

/** List messages in the current user's general conversation. */
router.get("/me/conversation/messages", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const conv = await getOrCreate(user.id, "general");

  const since = req.query.since ? new Date(String(req.query.since)) : null;

  const rows = await db
    .select()
    .from(messagesTable)
    .where(
      since
        ? sql`${messagesTable.conversationId} = ${conv.id} AND ${messagesTable.createdAt} > ${since}`
        : eq(messagesTable.conversationId, conv.id),
    )
    .orderBy(messagesTable.createdAt);

  res.json(rows.map(msgToDto));
});

/** Send a message in the current user's general conversation. */
router.post("/me/conversation/messages", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const { body, attachmentUrl, attachmentType } = req.body as {
    body?: unknown;
    attachmentUrl?: unknown;
    attachmentType?: unknown;
  };

  if (
    (typeof body !== "string" || body.trim().length === 0) &&
    typeof attachmentUrl !== "string"
  ) {
    res.status(400).json({ error: "body or attachmentUrl is required" });
    return;
  }

  if (typeof body === "string" && body.length > 4000) {
    res.status(400).json({ error: "Message too long (max 4000 characters)" });
    return;
  }

  const conv = await getOrCreate(user.id, "general");

  const [msg] = await db
    .insert(messagesTable)
    .values({
      conversationId: conv.id,
      senderRole: "user",
      senderId: String(user.id),
      body: typeof body === "string" && body.trim() ? body.trim() : null,
      attachmentUrl: typeof attachmentUrl === "string" ? attachmentUrl : null,
      attachmentType:
        attachmentType === "image" || attachmentType === "file"
          ? attachmentType
          : null,
    })
    .returning();

  await afterUserSend(conv.id);

  res.status(201).json(msgToDto(msg!));
});

/** Delete one of the current user's own messages (general conversation). */
router.delete("/me/conversation/messages/:messageId", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const messageId = parseInt(String(req.params.messageId ?? ""), 10);
  if (isNaN(messageId)) { res.status(400).json({ error: "Invalid messageId" }); return; }

  const [msg] = await db.select().from(messagesTable).where(eq(messagesTable.id, messageId)).limit(1);
  if (!msg) { res.status(404).json({ error: "Message not found" }); return; }

  const conv = await getOrCreate(user.id, "general");
  if (msg.conversationId !== conv.id || msg.senderRole !== "user" || msg.senderId !== String(user.id)) {
    res.status(403).json({ error: "Cannot delete this message" });
    return;
  }

  await db
    .update(messagesTable)
    .set({ deletedAt: new Date() })
    .where(eq(messagesTable.id, messageId));

  res.json({ success: true });
});

/** Mark the current user's general conversation as read (clears unreadByUser). */
router.patch("/me/conversation/read", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const conv = await getOrCreate(user.id, "general");
  await db
    .update(conversationsTable)
    .set({ unreadByUser: 0 })
    .where(eq(conversationsTable.id, conv.id));

  res.json({ success: true });
});

// ─── Admin endpoints (/conversations*) ──────────────────────────────────────

/** List all conversations sorted by last message time. Admin-only. */
router.get("/conversations", requireSalesAdmin, async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(conversationsTable)
    .orderBy(desc(conversationsTable.lastMessageAt));

  const dtos = await Promise.all(rows.map(convToDto));
  res.json(dtos);
});

/** Get or create a conversation for a specific user. Admin-only. */
router.post("/conversations/by-user/:userId", requireSalesAdmin, async (req, res): Promise<void> => {
  const userId = parseInt(String(req.params.userId ?? ""), 10);
  if (isNaN(userId)) { res.status(400).json({ error: "Invalid userId" }); return; }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.telegramId, userId)).limit(1);
  if (!user) { res.status(404).json({ error: "User not found" }); return; }

  const conv = await getOrCreate(userId, "general");
  res.json(await convToDto(conv));
});

/** List messages in a conversation. Admin-only. */
router.get("/conversations/:id/messages", requireSalesAdmin, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const rows = await db
    .select()
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, id))
    .orderBy(messagesTable.createdAt);

  res.json(rows.map(msgToDto));
});

/** Send a message in a conversation. Admin-only. */
router.post("/conversations/:id/messages", requireSalesAdmin, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [conv] = await db.select().from(conversationsTable).where(eq(conversationsTable.id, id)).limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }

  const { body, attachmentUrl, attachmentType } = req.body as {
    body?: unknown;
    attachmentUrl?: unknown;
    attachmentType?: unknown;
  };

  if (
    (typeof body !== "string" || body.trim().length === 0) &&
    typeof attachmentUrl !== "string"
  ) {
    res.status(400).json({ error: "body or attachmentUrl is required" });
    return;
  }

  if (typeof body === "string" && body.length > 4000) {
    res.status(400).json({ error: "Message too long (max 4000 characters)" });
    return;
  }

  const ctx = await getAdminContext(req);
  const senderId = ctx?.kind === "sub" ? `admin:${(ctx as { id: number }).id}` : "admin";

  const [msg] = await db
    .insert(messagesTable)
    .values({
      conversationId: id,
      senderRole: "admin",
      senderId,
      body: typeof body === "string" && body.trim() ? body.trim() : null,
      attachmentUrl: typeof attachmentUrl === "string" ? attachmentUrl : null,
      attachmentType:
        attachmentType === "image" || attachmentType === "file"
          ? attachmentType
          : null,
    })
    .returning();

  await afterAdminSend(id);

  res.status(201).json(msgToDto(msg!));
});

/** Delete any message in a conversation. Admin-only. */
router.delete("/conversations/:id/messages/:messageId", requireSalesAdmin, async (req, res): Promise<void> => {
  const messageId = parseInt(String(req.params.messageId ?? ""), 10);
  if (isNaN(messageId)) { res.status(400).json({ error: "Invalid messageId" }); return; }

  const [msg] = await db.select().from(messagesTable).where(eq(messagesTable.id, messageId)).limit(1);
  if (!msg) { res.status(404).json({ error: "Message not found" }); return; }

  await db
    .update(messagesTable)
    .set({ deletedAt: new Date() })
    .where(eq(messagesTable.id, messageId));

  res.json({ success: true });
});

/** Mark a conversation as read by admin (clears unreadByAdmin). */
router.patch("/conversations/:id/read", requireSalesAdmin, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  await db
    .update(conversationsTable)
    .set({ unreadByAdmin: 0 })
    .where(eq(conversationsTable.id, id));

  res.json({ success: true });
});

export { getOrCreate as getOrCreateConversation };
export default router;
