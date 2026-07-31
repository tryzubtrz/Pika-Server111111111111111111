import type { NextFunction, Request, Response } from "express";
import { db, adminsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

export const ADMIN_SESSION_COOKIE = "pikadrop_admin_session";

// Cookie payload: "main" for the main admin, "sub:<id>" for a sub-admin.
// Legacy value "1" is treated as a main-admin session for backwards compat.
export function adminSessionValue(kind: "main" | { subId: number }): string {
  return kind === "main" ? "main" : `sub:${kind.subId}`;
}

/**
 * Verifies the admin session cookie. For sub-admins, re-checks `isActive` in the
 * DB on every request so a disabled sub-admin is locked out immediately, even
 * with an existing session cookie.
 */
export async function verifyAdminSession(req: Request): Promise<boolean> {
  const raw = req.signedCookies?.[ADMIN_SESSION_COOKIE];
  if (!raw) return false;
  if (raw === "main" || raw === "1") return true;
  if (typeof raw === "string" && raw.startsWith("sub:")) {
    const id = parseInt(raw.slice(4), 10);
    if (isNaN(id)) return false;
    const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.id, id));
    return !!admin && admin.isActive;
  }
  return false;
}

/**
 * True for the hardcoded "main" session AND for any active sub-admin whose
 * `isMain` flag has been set by the owner, granting them full main-admin rights.
 */
export async function isMainAdminSessionAsync(req: Request): Promise<boolean> {
  const raw = req.signedCookies?.[ADMIN_SESSION_COOKIE];
  if (!raw) return false;
  if (raw === "main" || raw === "1") return true;
  if (typeof raw === "string" && raw.startsWith("sub:")) {
    const id = parseInt(raw.slice(4), 10);
    if (isNaN(id)) return false;
    const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.id, id));
    return !!admin && admin.isActive && admin.isMain;
  }
  return false;
}

/** Synchronous check — ONLY for the hardcoded "main" cookie (owner session). */
export function isMainAdminSession(req: Request): boolean {
  const raw = req.signedCookies?.[ADMIN_SESSION_COOKIE];
  return raw === "main" || raw === "1";
}

export type AdminContext =
  | { kind: "main" }
  | { kind: "sub"; id: number; role: "sales" | "location" | "both"; isMain: boolean };

/**
 * Resolve the full admin context of the request: main admin, an ACTIVE
 * sub-admin (with their role re-read from the DB per request), or null when
 * there is no valid admin session.
 */
export async function getAdminContext(req: Request): Promise<AdminContext | null> {
  const raw = req.signedCookies?.[ADMIN_SESSION_COOKIE];
  if (!raw) return null;
  if (raw === "main" || raw === "1") return { kind: "main" };
  if (typeof raw === "string" && raw.startsWith("sub:")) {
    const id = parseInt(raw.slice(4), 10);
    if (isNaN(id)) return null;
    const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.id, id));
    if (!admin || !admin.isActive) return null;
    return {
      kind: "sub",
      id,
      role: admin.role === "location" ? "location" : admin.role === "both" ? "both" : "sales",
      isMain: admin.isMain,
    };
  }
  return null;
}

function requireRole(role: "sales" | "location") {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const ctx = await getAdminContext(req);
    if (!ctx) {
      res.status(401).json({ authenticated: false });
      return;
    }
    // The main admin (owner or isMain sub-admin) passes every role gate.
    // A "both"-role sub-admin passes BOTH the sales and location gates.
    const effectivelyMain = ctx.kind === "main" || (ctx.kind === "sub" && ctx.isMain);
    if (!effectivelyMain && ctx.kind === "sub" && ctx.role !== role && ctx.role !== "both") {
      res.status(403).json({ error: "Forbidden for this admin role" });
      return;
    }
    next();
  };
}

/** Location sub-admins (field placers) and the main admin. */
export const requireLocationAdmin = requireRole("location");
/** Sales sub-admins (describe/price/publish) and the main admin. */
export const requireSalesAdmin = requireRole("sales");

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!(await verifyAdminSession(req))) {
    res.status(401).json({ authenticated: false });
    return;
  }
  next();
}

/**
 * Only the main admin (owner) or a sub-admin with `isMain = true` may pass.
 * Used to lock down owner-level areas: managing admin accounts, wallet addresses,
 * feature flags, and referral config.
 */
export async function requireMainAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!(await isMainAdminSessionAsync(req))) {
    const hasSession = await verifyAdminSession(req);
    res.status(hasSession ? 403 : 401).json(
      hasSession
        ? { error: "Only the main admin can perform this action" }
        : { authenticated: false },
    );
    return;
  }
  next();
}
