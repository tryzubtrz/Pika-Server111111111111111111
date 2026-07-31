import { Router, type IRouter } from "express";
import { count, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db, ordersTable, usersTable } from "@workspace/db";
import { requireUserOrAdmin } from "../middlewares/requireAccess";
import { getTelegramUserFromRequest } from "../middlewares/telegramAuth";
import { isMainAdminSessionAsync } from "../middlewares/adminAuth";
import { OWNER_TELEGRAM_ID } from "../lib/telegramApi";

const router: IRouter = Router();

router.get("/leaderboard", requireUserOrAdmin, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);

  // OWNER-ONLY: the hunters leaderboard is hidden from everyone except the
  // owner (main admin session or the owner's own Telegram account).
  const ownerAccess =
    (await isMainAdminSessionAsync(req)) || (user != null && String(user.id) === OWNER_TELEGRAM_ID);
  if (!ownerAccess) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const top20 = await db
    .select({
      telegramId: usersTable.telegramId,
      firstName: usersTable.firstName,
      username: usersTable.username,
      orderCount: count(ordersTable.id),
    })
    .from(ordersTable)
    .innerJoin(usersTable, eq(ordersTable.buyerTelegramId, usersTable.telegramId))
    .where(isNotNull(ordersTable.buyerTelegramId))
    .groupBy(usersTable.telegramId, usersTable.firstName, usersTable.username)
    .orderBy(desc(count(ordersTable.id)))
    .limit(20);

  const entries = top20.map((row, i) => {
    const isMe = user != null && row.telegramId === user.id;
    // Only the owner reaches this point, so identities are always revealed.
    const revealIdentity = true;
    return {
      rank: i + 1,
      telegramId: revealIdentity ? row.telegramId : 0,
      firstName: revealIdentity ? (row.firstName ?? null) : null,
      username: revealIdentity ? (row.username ?? null) : null,
      orderCount: Number(row.orderCount),
      isMe,
    };
  });

  // Admins viewing the leaderboard get full list with no personal rank
  if (!user) {
    res.json({ entries, myRank: null, myOrderCount: 0 });
    return;
  }

  const myEntry = entries.find((e) => e.telegramId === user.id);
  let myRank: number | null = myEntry ? myEntry.rank : null;
  let myOrderCount = myEntry ? myEntry.orderCount : 0;

  if (!myEntry) {
    const [myRow] = await db
      .select({ orderCount: count(ordersTable.id) })
      .from(ordersTable)
      .where(eq(ordersTable.buyerTelegramId, user.id));

    myOrderCount = Number(myRow?.orderCount ?? 0);

    if (myOrderCount > 0) {
      const rows = await db.execute(sql`
        SELECT COUNT(*)::int AS ahead
        FROM (
          SELECT buyer_telegram_id, COUNT(*) AS cnt
          FROM orders
          WHERE buyer_telegram_id IS NOT NULL
          GROUP BY buyer_telegram_id
        ) t
        WHERE t.cnt > ${myOrderCount}
      `);
      myRank = Number((rows.rows[0] as { ahead: number } | undefined)?.ahead ?? 0) + 1;
    }
  }

  res.json({ entries, myRank: myRank ?? null, myOrderCount });
});

export default router;
