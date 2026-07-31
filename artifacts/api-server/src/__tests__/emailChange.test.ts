/**
 * Unit tests for the POST /me/change-email endpoint.
 *
 * Covers:
 *  - Email delivery failure in production returns 502 (not a false "sent: true")
 *  - Email delivery failure in dev returns { sent: false, codeForDev } so the
 *    flow stays testable without a mail provider
 *  - Successful send returns { sent: true }
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Hoisted spies ──────────────────────────────────────────────────────────────
const {
  mockSendEmail,
  mockStartEmailChange,
  mockVerifyPassword,
  mockDbSelect,
} = vi.hoisted(() => {
  return {
    mockSendEmail: vi.fn(),
    mockStartEmailChange: vi.fn(),
    mockVerifyPassword: vi.fn(),
    mockDbSelect: vi.fn(),
  };
});

// ── Module mocks ───────────────────────────────────────────────────────────────

vi.mock("../lib/sendEmail", () => ({
  sendEmail: mockSendEmail,
}));

vi.mock("../lib/emailAuth", () => ({
  startEmailChange: mockStartEmailChange,
  verifyPassword: mockVerifyPassword,
  changeEmailUserPassword: vi.fn(),
  confirmEmailChange: vi.fn(),
}));

vi.mock("../lib/emailTemplates", () => ({
  emailChangeEmail: vi.fn(() => "<html>code</html>"),
}));

// Minimal db mock — select chain returns a row with a passwordHash.
const mockLimit = vi.fn();
const mockWhere = vi.fn(() => ({ limit: mockLimit }));
const mockFrom = vi.fn(() => ({ where: mockWhere }));
vi.mock("@workspace/db", () => ({
  db: {
    select: vi.fn(() => ({ from: mockFrom })),
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn() })) })),
  },
  emailUsersTable: { id: "id", passwordHash: "passwordHash" },
}));

vi.mock("../middlewares/telegramAuth", () => ({
  USER_SESSION_COOKIE: "pikadrop_user_session",
  EMAIL_SESSION_COOKIE: "pikadrop_email_session",
  requireAnyUser: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireTelegramUser: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireEmailUser: (_req: unknown, _res: unknown, next: () => void) => next(),
  getTelegramUserFromRequest: vi.fn(() => null),
  getEmailUserFromRequest: vi.fn(() => ({ id: 1, email: "old@example.com" })),
  setEmailSession: vi.fn(),
  clearEmailSession: vi.fn(),
  validateInitData: vi.fn(() => null),
  parseInitData: vi.fn(),
}));

vi.mock("../lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

async function callChangeEmail(
  body: Record<string, unknown>,
  env: Record<string, string> = {},
) {
  // Temporarily set environment variables.
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }

  // Dynamically import router to pick up the mocked modules.
  const { default: router } = await import("../routes/me");

  // Find the POST /me/change-email handler.
  const layer = (router.stack as Array<{ route?: { path: string; stack: Array<{ handle: Function; method?: string }> } }>)
    .find((l) => l.route?.path === "/me/change-email" && l.route.stack.some((h) => h.method === "post"));

  const handlers = layer?.route?.stack ?? [];

  const req = {
    body,
    headers: {},
    signedCookies: {},
  } as unknown as import("express").Request;

  let statusCode = 200;
  const jsonBody: Record<string, unknown>[] = [];

  const res = {
    status(code: number) { statusCode = code; return this; },
    json(body: unknown) { jsonBody.push(body as Record<string, unknown>); return this; },
    cookie: vi.fn(),
  } as unknown as import("express").Response;

  for (const h of handlers) {
    if (typeof h.handle === "function" && h.method === "post") {
      await h.handle(req, res, () => {});
    }
  }

  // Restore env.
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }

  return { statusCode, body: jsonBody[0] ?? {} };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("POST /me/change-email — sendEmail failure handling", () => {
  beforeEach(() => {
    vi.resetModules();
    mockVerifyPassword.mockResolvedValue(true);
    mockLimit.mockResolvedValue([{ passwordHash: "hashed" }]);
    mockStartEmailChange.mockResolvedValue({ status: "ok", plainCode: "123456" });
    delete process.env.REPLIT_DEPLOYMENT;
    delete process.env.NODE_ENV;
  });

  it("returns 502 in production when sendEmail fails", async () => {
    mockSendEmail.mockResolvedValue(false);
    const { statusCode, body } = await callChangeEmail(
      { newEmail: "new@example.com", password: "password123" },
      { NODE_ENV: "production" },
    );
    expect(statusCode).toBe(502);
    expect((body as Record<string, unknown>).code).toBe("email_send_failed");
    expect((body as Record<string, unknown>).sent).toBeUndefined();
  });

  it("returns { sent: false, codeForDev } in dev when sendEmail fails", async () => {
    mockSendEmail.mockResolvedValue(false);
    const { statusCode, body } = await callChangeEmail(
      { newEmail: "new@example.com", password: "password123" },
      { NODE_ENV: "development" },
    );
    expect(statusCode).toBe(200);
    expect((body as Record<string, unknown>).sent).toBe(false);
    expect((body as Record<string, unknown>).codeForDev).toBe("123456");
  });

  it("returns { sent: true } when sendEmail succeeds", async () => {
    mockSendEmail.mockResolvedValue(true);
    const { statusCode, body } = await callChangeEmail(
      { newEmail: "new@example.com", password: "password123" },
      { NODE_ENV: "development" },
    );
    expect(statusCode).toBe(200);
    expect((body as Record<string, unknown>).sent).toBe(true);
    expect((body as Record<string, unknown>).codeForDev).toBeUndefined();
  });

  it("returns email_taken when target email already exists as an unverified row", async () => {
    mockStartEmailChange.mockResolvedValue({ status: "email_taken" });
    const { statusCode, body } = await callChangeEmail(
      { newEmail: "unverified@example.com", password: "password123" },
      { NODE_ENV: "development" },
    );
    expect(statusCode).toBe(400);
    expect((body as Record<string, unknown>).code).toBe("email_taken");
  });
});
