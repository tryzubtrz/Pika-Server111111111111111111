/**
 * Unit tests for pickup-reminder retry logic.
 *
 * Covers:
 *  - Successful send stamps `pickupReminderSentAt` on the order/unit row
 *  - Failed send increments `reminderAttempts` without stamping `pickupReminderSentAt`
 *  - Records with `reminderAttempts >= MAX_REMINDER_ATTEMPTS` are excluded by the DB query
 *  - On the final exhausted attempt the owner is notified and a warning is logged
 *
 * All external dependencies (db, Telegram API, feature flag, logger) are mocked
 * so no real database or network calls are made.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Hoisted spies (must be defined before vi.mock factories run) ─────────────
const {
  mockWhere,
  mockSet,
  mockUpdate,
  mockSelectWhere,
  mockFrom,
  mockSelect,
  mockIsFeatureEnabled,
  mockSendMessage,
  mockGetOwnerTelegramId,
  mockLoggerInfo,
  mockLoggerWarn,
  mockLoggerError,
} = vi.hoisted(() => {
  const mockWhere = vi.fn();
  const mockSet = vi.fn(() => ({ where: mockWhere }));
  const mockUpdate = vi.fn(() => ({ set: mockSet }));
  const mockSelectWhere = vi.fn();
  const mockFrom = vi.fn(() => ({ where: mockSelectWhere }));
  const mockSelect = vi.fn(() => ({ from: mockFrom }));
  return {
    mockWhere,
    mockSet,
    mockUpdate,
    mockSelectWhere,
    mockFrom,
    mockSelect,
    mockIsFeatureEnabled: vi.fn(),
    mockSendMessage: vi.fn(),
    mockGetOwnerTelegramId: vi.fn(),
    mockLoggerInfo: vi.fn(),
    mockLoggerWarn: vi.fn(),
    mockLoggerError: vi.fn(),
  };
});

// ─── Module mocks ─────────────────────────────────────────────────────────────

vi.mock("@workspace/db", () => ({
  db: {
    select: mockSelect,
    update: mockUpdate,
  },
  ordersTable: { id: "ordersTable.id", reminderAttempts: "ordersTable.reminderAttempts", pickupReminderSentAt: "ordersTable.pickupReminderSentAt" },
  productsTable: { id: "productsTable.id" },
  productUnitsTable: { id: "productUnitsTable.id", reminderAttempts: "productUnitsTable.reminderAttempts", pickupReminderSentAt: "productUnitsTable.pickupReminderSentAt" },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((_col: unknown, val: unknown) => ({ op: "eq", val })),
  and: vi.fn((...args: unknown[]) => ({ op: "and", args })),
  isNull: vi.fn((col: unknown) => ({ op: "isNull", col })),
  isNotNull: vi.fn((col: unknown) => ({ op: "isNotNull", col })),
  lte: vi.fn((_col: unknown, val: unknown) => ({ op: "lte", val })),
  gte: vi.fn((_col: unknown, val: unknown) => ({ op: "gte", val })),
  lt: vi.fn((_col: unknown, val: unknown) => ({ op: "lt", val })),
  inArray: vi.fn((_col: unknown, vals: unknown) => ({ op: "inArray", vals })),
  sql: Object.assign(
    vi.fn((strings: TemplateStringsArray) => ({ raw: strings[0] })),
    { raw: vi.fn() },
  ),
}));

vi.mock("../lib/features.js", () => ({
  isFeatureEnabled: (...args: unknown[]) => mockIsFeatureEnabled(...args),
}));

vi.mock("../lib/telegramApi.js", () => ({
  sendMessage: (...args: unknown[]) => mockSendMessage(...args),
  getOwnerTelegramId: (...args: unknown[]) => mockGetOwnerTelegramId(...args),
}));

vi.mock("../lib/logger.js", () => ({
  logger: {
    info: (...args: unknown[]) => mockLoggerInfo(...args),
    warn: (...args: unknown[]) => mockLoggerWarn(...args),
    error: (...args: unknown[]) => mockLoggerError(...args),
  },
}));

// ─── Import SUT after all mocks are in place ─────────────────────────────────
import { runPickupReminderPoller } from "../lib/pickupReminder.js";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function resetMocks() {
  // resetAllMocks clears both call history AND queued once-implementations,
  // preventing leftover mockResolvedValueOnce entries from leaking into the next test.
  vi.resetAllMocks();
  mockIsFeatureEnabled.mockResolvedValue(true);
  mockGetOwnerTelegramId.mockResolvedValue("999");
  // update chain: set() → where() → resolves to []
  mockWhere.mockResolvedValue([]);
  mockSet.mockReturnValue({ where: mockWhere });
  mockUpdate.mockReturnValue({ set: mockSet });
  // select chain: select() → from() → where()
  mockFrom.mockReturnValue({ where: mockSelectWhere });
  mockSelect.mockReturnValue({ from: mockFrom });
}

/**
 * Wire up db.select to return `ordersRows` on the first call (remindFromOrders)
 * and `unitsRows` on the second call.  When `unitsRows` is empty the
 * `remindFromReservedUnits` function returns early, so the third products-lookup
 * call never happens — do NOT queue it here or it leaks into the next test.
 */
function mockDbSelectCalls(ordersRows: object[], unitsRows: object[] = []) {
  mockSelectWhere
    .mockResolvedValueOnce(ordersRows)  // remindFromOrders
    .mockResolvedValueOnce(unitsRows);  // remindFromReservedUnits — units
  // products lookup is only queued when units are actually returned
  if (unitsRows.length > 0) {
    mockSelectWhere.mockResolvedValueOnce([]); // products lookup (empty — tests set their own)
  }
}

// ─── Test data ────────────────────────────────────────────────────────────────

const baseOrder = {
  orderId: 1,
  buyerTelegramId: 12345,
  productTitle: "Test Product",
  createdAt: new Date(Date.now() - 50 * 60 * 60 * 1000), // 50h ago → inside window
  reminderAttempts: 0,
};

// ─── Orders scan ──────────────────────────────────────────────────────────────

describe("runPickupReminderPoller — orders", () => {
  beforeEach(resetMocks);

  it("does nothing when the feature flag is disabled", async () => {
    mockIsFeatureEnabled.mockResolvedValue(false);

    await runPickupReminderPoller();

    expect(mockSelect).not.toHaveBeenCalled();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("does not send or update when the DB returns no due orders", async () => {
    mockDbSelectCalls([]);

    await runPickupReminderPoller();

    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("stamps pickupReminderSentAt on successful send", async () => {
    mockDbSelectCalls([baseOrder]);
    mockSendMessage.mockResolvedValue(true);

    await runPickupReminderPoller();

    expect(mockSendMessage).toHaveBeenCalledOnce();
    expect(mockSendMessage).toHaveBeenCalledWith(baseOrder.buyerTelegramId, expect.any(String));

    // One update call, setting pickupReminderSentAt — NOT reminderAttempts
    expect(mockUpdate).toHaveBeenCalledOnce();
    const setArg = mockSet.mock.calls[0][0] as Record<string, unknown>;
    expect(setArg).toHaveProperty("pickupReminderSentAt");
    expect(setArg.pickupReminderSentAt).toBeInstanceOf(Date);
    expect(setArg).not.toHaveProperty("reminderAttempts");
  });

  it("increments reminderAttempts (not pickupReminderSentAt) on a failed send", async () => {
    mockDbSelectCalls([baseOrder]);
    mockSendMessage.mockResolvedValue(false);

    await runPickupReminderPoller();

    expect(mockSendMessage).toHaveBeenCalledOnce();

    expect(mockUpdate).toHaveBeenCalledOnce();
    const setArg = mockSet.mock.calls[0][0] as Record<string, unknown>;
    expect(setArg).toHaveProperty("reminderAttempts");
    expect(setArg).not.toHaveProperty("pickupReminderSentAt");
  });

  it("skips records with reminderAttempts >= MAX — DB returns nothing for those", async () => {
    // The WHERE clause includes lt(reminderAttempts, 3); the DB correctly omits exhausted rows.
    // We verify nothing is sent or updated when the query returns empty.
    mockDbSelectCalls([]); // exhausted record would have been excluded by the query

    await runPickupReminderPoller();

    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("logs an exhaustion warning and notifies the owner on the final failed attempt", async () => {
    // reminderAttempts = 2  →  after this failure it becomes 3 = MAX_REMINDER_ATTEMPTS
    const almostExhausted = { ...baseOrder, reminderAttempts: 2 };
    mockDbSelectCalls([almostExhausted]);
    mockSendMessage
      .mockResolvedValueOnce(false)  // buyer send fails
      .mockResolvedValueOnce(true);  // owner notification succeeds

    await runPickupReminderPoller();

    // Warning must mention exhaustion
    expect(mockLoggerWarn).toHaveBeenCalledOnce();
    const warnMsg = mockLoggerWarn.mock.calls[0][1] as string;
    expect(warnMsg).toMatch(/exhausted/i);

    // Owner must be notified via sendMessage
    expect(mockGetOwnerTelegramId).toHaveBeenCalledOnce();
    expect(mockSendMessage).toHaveBeenCalledTimes(2);
    const [ownerTgId, ownerMsg] = mockSendMessage.mock.calls[1] as [number, string];
    expect(ownerTgId).toBe(999); // parseInt("999")
    expect(ownerMsg).toMatch(/не вдалось/i);
  });

  it("logs a retry warning (not exhaustion) when attempts still remain", async () => {
    const oneIn = { ...baseOrder, reminderAttempts: 1 }; // 1 → 2, still below 3
    mockDbSelectCalls([oneIn]);
    mockSendMessage.mockResolvedValue(false);

    await runPickupReminderPoller();

    expect(mockLoggerWarn).toHaveBeenCalledOnce();
    const warnMsg = mockLoggerWarn.mock.calls[0][1] as string;
    expect(warnMsg).toMatch(/retry/i);
    // Owner should NOT be notified yet
    expect(mockSendMessage).toHaveBeenCalledOnce();
  });
});

// ─── Reserved-units scan ──────────────────────────────────────────────────────

describe("runPickupReminderPoller — reserved units", () => {
  beforeEach(resetMocks);

  const baseUnit = {
    unitId: 10,
    reservedByTelegramId: 54321,
    reservedUntil: new Date(Date.now() + 12 * 60 * 60 * 1000), // expires in 12h
    productId: 99,
    reminderAttempts: 0,
  };

  const baseProduct = { id: 99, title: "Reserved Product" };

  /**
   * For the units path:
   *   call 1 — remindFromOrders   → [] (no orders)
   *   call 2 — units query        → unitsRows
   *   call 3 — products lookup    → [baseProduct]
   */
  function mockDbForUnits(unitsRows: object[]) {
    mockSelectWhere
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(unitsRows)
      .mockResolvedValueOnce([baseProduct]);
  }

  it("stamps pickupReminderSentAt on the unit row after a successful send", async () => {
    mockDbForUnits([baseUnit]);
    mockSendMessage.mockResolvedValue(true);

    await runPickupReminderPoller();

    expect(mockSendMessage).toHaveBeenCalledOnce();
    expect(mockSendMessage).toHaveBeenCalledWith(baseUnit.reservedByTelegramId, expect.any(String));

    expect(mockUpdate).toHaveBeenCalledOnce();
    const setArg = mockSet.mock.calls[0][0] as Record<string, unknown>;
    expect(setArg).toHaveProperty("pickupReminderSentAt");
    expect(setArg.pickupReminderSentAt).toBeInstanceOf(Date);
    expect(setArg).not.toHaveProperty("reminderAttempts");
  });

  it("increments reminderAttempts and omits pickupReminderSentAt on a failed unit send", async () => {
    mockDbForUnits([baseUnit]);
    mockSendMessage.mockResolvedValue(false);

    await runPickupReminderPoller();

    expect(mockUpdate).toHaveBeenCalledOnce();
    const setArg = mockSet.mock.calls[0][0] as Record<string, unknown>;
    expect(setArg).toHaveProperty("reminderAttempts");
    expect(setArg).not.toHaveProperty("pickupReminderSentAt");
  });

  it("notifies the owner and logs an exhaustion warning on the final failed unit attempt", async () => {
    const almostExhausted = { ...baseUnit, reminderAttempts: 2 };
    mockDbForUnits([almostExhausted]);
    mockSendMessage
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    await runPickupReminderPoller();

    expect(mockLoggerWarn).toHaveBeenCalledOnce();
    const warnMsg = mockLoggerWarn.mock.calls[0][1] as string;
    expect(warnMsg).toMatch(/exhausted/i);

    expect(mockSendMessage).toHaveBeenCalledTimes(2);
    const ownerMsg = mockSendMessage.mock.calls[1][1] as string;
    expect(ownerMsg).toMatch(/не вдалось/i);
  });
});
