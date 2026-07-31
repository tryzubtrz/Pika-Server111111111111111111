import type { NextFunction, Request, Response } from "express";
import { getTelegramUserFromRequest, getEmailUserFromRequest, type TelegramUserData, type EmailSessionData } from "./telegramAuth";
import { verifyAdminSession } from "./adminAuth";

/**
 * Gate user-facing content behind a valid session. Access is granted to:
 * - an authenticated Telegram user (Mini App visitor), or
 * - an authenticated email user (email+password login), or
 * - an authenticated admin (so the admin panel can still read the same data).
 *
 * This makes "login required" real at the API layer, not just in the web UI —
 * anonymous clients (e.g. direct curl) get a 401 instead of the catalog.
 */
export async function requireUserOrAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const telegramUser = getTelegramUserFromRequest(req);
  if (telegramUser) {
    (req as Request & { telegramUser?: TelegramUserData }).telegramUser = telegramUser;
    next();
    return;
  }

  const emailUser = getEmailUserFromRequest(req);
  if (emailUser) {
    (req as Request & { emailUser?: EmailSessionData }).emailUser = emailUser;
    next();
    return;
  }

  if (await verifyAdminSession(req)) {
    next();
    return;
  }
  res.status(401).json({ authenticated: false });
}
