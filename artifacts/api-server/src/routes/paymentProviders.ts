/**
 * Payment Providers — pluggable payment system.
 * Owner configures payment methods (enable/disable, wallets, API keys, timeouts)
 * through the Site Constructor without touching code.
 */

import { Router } from "express";
import { db, paymentProvidersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireMainAdmin } from "../middlewares/adminAuth";

const router = Router();

/** Default payment provider definitions seeded on first access */
const DEFAULT_PROVIDERS = [
  {
    type: "ton",
    label: "TON (USDT)",
    description: "Оплата через мережу TON. USDT на адресу гаманця.",
    autonomous: true,
    forPhysical: true,
    forDigital: true,
    requiresVerification: false,
    sortOrder: 1,
    timeoutMinutes: 60,
    region: "global",
    adminSetupHint: "1. Вкажіть адресу TON-гаманця.\n2. Система автоматично генерує унікальні суми для ідентифікації платежів.\n3. Бот перевіряє мережу кожні 30 секунд.",
    buyerInstructions: "Переведіть точну суму USDT на адресу TON-гаманця. Платіж підтверджується автоматично (~1–2 хв).",
    config: {},
  },
  {
    type: "tron",
    label: "TRON (USDT)",
    description: "Оплата через мережу TRON (TRC-20 USDT).",
    autonomous: true,
    forPhysical: true,
    forDigital: true,
    requiresVerification: false,
    sortOrder: 2,
    timeoutMinutes: 60,
    region: "global",
    adminSetupHint: "1. Вкажіть TRON-адресу гаманця (починається з T).\n2. Система призначає унікальну суму кожному ордеру (мікро-хвіст).\n3.Ніколи не округлюйте суму — мікро-хвіст є ключем ідентифікації.",
    buyerInstructions: "Переведіть точну суму USDT (TRC-20) на вказану адресу. Підтвердження ~1 хв.",
    config: {},
  },
  {
    type: "telegram_stars",
    label: "Telegram Stars ⭐",
    description: "Вбудована оплата зіркочками Telegram. Тільки для цифрових товарів.",
    autonomous: true,
    forPhysical: false,
    forDigital: true,
    requiresVerification: false,
    sortOrder: 3,
    timeoutMinutes: 10,
    region: "global",
    adminSetupHint: "1. Відкрийте @BotFather → /mybots → ваш бот → Payments → Telegram Stars.\n2. Вставте отриманий токен у поле нижче.\n⚠️ Telegram Stars підходять ТІЛЬКИ для цифрових товарів — не для фізичних дропів.",
    buyerInstructions: "Оплатіть через Telegram Stars. Підтвердження миттєве.",
    config: {},
  },
  {
    type: "cryptobot",
    label: "CryptoBot (@CryptoBot)",
    description: "Telegram-нативний крипто-гаманець. USDT/TON/BTC/ETH. Автономний.",
    autonomous: true,
    forPhysical: true,
    forDigital: true,
    requiresVerification: false,
    sortOrder: 4,
    timeoutMinutes: 30,
    region: "global",
    adminSetupHint: "1. Відкрийте @CryptoBot → Pay → Create App.\n2. Отримайте API-токен і вставте нижче.\n3. Виберіть прийнятні валюти (USDT рекомендовано).",
    buyerInstructions: "Оплатіть через CryptoBot. Підтвердження автоматичне після оплати.",
    config: {},
  },
  {
    type: "monero",
    label: "Monero (XMR)",
    description: "Максимально приватна криптовалюта. Автономна перевірка через viewkey.",
    autonomous: true,
    forPhysical: true,
    forDigital: true,
    requiresVerification: false,
    sortOrder: 5,
    timeoutMinutes: 120,
    region: "global",
    adminSetupHint: "1. Вкажіть адресу Monero-гаманця.\n2. Вставте View Key (тільки для читання) — він дозволяє боту перевіряти вхідні транзакції без доступу до коштів.\n3. Кількість підтверджень: рекомендовано 10 (~20 хв).\n⚠️ Встановіть таймаут мінімум 120 хв.",
    buyerInstructions: "Переведіть точну суму XMR на вказану адресу. Потрібно 10 підтверджень (~20–30 хв). Не закривайте — ви можете повернутися пізніше.",
    config: {},
  },
  {
    type: "lightning",
    label: "Lightning Network (BTC)",
    description: "Миттєві Bitcoin-платежі через Lightning. Підходить для малих сум.",
    autonomous: true,
    forPhysical: true,
    forDigital: true,
    requiresVerification: false,
    sortOrder: 6,
    timeoutMinutes: 20,
    region: "global",
    adminSetupHint: "1. Підключіть BTCPay Server або LNbits.\n2. Вставте API URL та ключ нижче.\n3. Lightning-платежі миттєві але є ліміт суми (~1000 USD).",
    buyerInstructions: "Скануйте QR-код або скопіюйте Lightning-інвойс. Оплата миттєва.",
    config: {},
  },
  {
    type: "nowpayments",
    label: "NOWPayments (Картка → Крипта)",
    description: "Покупець платить карткою/PayPal, ви отримуєте крипту на гаманець. Webhook авто-підтвердження.",
    autonomous: true,
    forPhysical: true,
    forDigital: true,
    requiresVerification: false,
    sortOrder: 7,
    timeoutMinutes: 60,
    region: "global",
    adminSetupHint: "1. Зареєструйтесь на nowpayments.io.\n2. Отримайте API Key у Dashboard.\n3. Вкажіть адресу криптогаманця для отримання.\n4. Налаштуйте webhook URL: <ваш домен>/api/webhooks/nowpayments",
    buyerInstructions: "Оплатіть карткою або іншим зручним способом. Ваш платіж автоматично конвертується в крипту.",
    config: {},
  },
  {
    type: "coinbase",
    label: "Coinbase Commerce",
    description: "Приймає BTC/ETH/USDC/LTC. Webhook автопідтвердження. США/Канада/Європа.",
    autonomous: true,
    forPhysical: true,
    forDigital: true,
    requiresVerification: false,
    sortOrder: 8,
    timeoutMinutes: 60,
    region: "global",
    adminSetupHint: "1. Відкрийте commerce.coinbase.com → Settings → API Keys.\n2. Вставте API Key нижче.\n3. Додайте webhook secret для авто-підтвердження.\n4. Webhook URL: <ваш домен>/api/webhooks/coinbase",
    buyerInstructions: "Оплатіть криптовалютою через Coinbase. Підтримуються BTC, ETH, USDC та інші.",
    config: {},
  },
  {
    type: "stripe",
    label: "Stripe / Apple Pay / Google Pay",
    description: "Картка, Apple Pay, Google Pay. ⚠️ Потрібна KYC-верифікація бізнесу.",
    autonomous: true,
    forPhysical: true,
    forDigital: true,
    requiresVerification: true,
    sortOrder: 9,
    timeoutMinutes: 15,
    region: "global",
    adminSetupHint: "1. Зареєструйте бізнес-акаунт на stripe.com.\n2. Пройдіть верифікацію (KYC — потрібні документи бізнесу).\n3. Скопіюйте Publishable Key та Secret Key з Dashboard.\n4. Налаштуйте Webhook Endpoint.\n⚠️ Stripe вимагає верифікацію особи та бізнесу.",
    buyerInstructions: "Оплатіть карткою, Apple Pay або Google Pay. Безпечно через Stripe.",
    config: {},
  },
  {
    type: "interac",
    label: "Interac e-Transfer 🇨🇦",
    description: "Канадський банківський переказ. ❗ Потребує ручного підтвердження адміна.",
    autonomous: false,
    forPhysical: true,
    forDigital: false,
    requiresVerification: false,
    sortOrder: 10,
    timeoutMinutes: 1440,
    region: "canada",
    adminSetupHint: "1. Вкажіть email або номер телефону для Interac.\n2. Встановіть секретне питання та відповідь (покупець побачить їх після вибору методу).\n3. Адмін отримує сповіщення і вручну підтверджує кожен платіж.",
    buyerInstructions: "Надішліть Interac e-Transfer на вказаний email. Вкажіть замовлення #{orderId} як нотатку. Підтвердження адміном протягом 1–4 год.",
    config: {},
  },
  {
    type: "zelle",
    label: "Zelle 🇺🇸",
    description: "США — миттєвий переказ між банками. ❗ Потребує ручного підтвердження.",
    autonomous: false,
    forPhysical: true,
    forDigital: false,
    requiresVerification: false,
    sortOrder: 11,
    timeoutMinutes: 720,
    region: "usa",
    adminSetupHint: "1. Вкажіть email або телефон Zelle-акаунту.\n2. Адмін отримує сповіщення і вручну підтверджує платіж після надходження.",
    buyerInstructions: "Надішліть Zelle на вказаний номер/email. Вкажіть #{orderId} як примітку. Підтвердження адміном протягом 1–2 год.",
    config: {},
  },
  {
    type: "manual",
    label: "Ручна оплата (кастомна)",
    description: "Власні реквізити — готівка, банк, будь-що. ❗ Потребує ручного підтвердження.",
    autonomous: false,
    forPhysical: true,
    forDigital: false,
    requiresVerification: false,
    sortOrder: 12,
    timeoutMinutes: 1440,
    region: "global",
    adminSetupHint: "1. Напишіть власні інструкції для покупця (будь-які реквізити).\n2. Адмін отримує сповіщення і підтверджує кожен платіж вручну.\n3. Реквізити показуються покупцю тільки після вибору цього методу — конфіденційно.",
    buyerInstructions: "",
    config: {},
  },
];

/** Seed default providers if table is empty */
async function ensureProvidersSeeded() {
  const existing = await db.select({ type: paymentProvidersTable.type }).from(paymentProvidersTable);
  const existingTypes = new Set(existing.map((r) => r.type));

  const toInsert = DEFAULT_PROVIDERS.filter((p) => !existingTypes.has(p.type));
  if (toInsert.length === 0) return;

  await db.insert(paymentProvidersTable).values(
    toInsert.map((p) => ({
      ...p,
      config: p.config as Record<string, string | number | boolean>,
      enabled: false,
    })),
  );
}

// GET /admin/payment-providers
router.get("/admin/payment-providers", requireMainAdmin, async (_req, res): Promise<void> => {
  await ensureProvidersSeeded();
  const providers = await db
    .select({
      type: paymentProvidersTable.type,
      label: paymentProvidersTable.label,
      autonomous: paymentProvidersTable.autonomous,
      forPhysical: paymentProvidersTable.forPhysical,
      forDigital: paymentProvidersTable.forDigital,
      timeoutMinutes: paymentProvidersTable.timeoutMinutes,
      buyerInstructions: paymentProvidersTable.buyerInstructions,
    })
    .from(paymentProvidersTable)
    .where(eq(paymentProvidersTable.enabled, true))
    .orderBy(paymentProvidersTable.sortOrder);
  res.json(providers);
});

// GET /admin/payment-providers/:type
router.get("/admin/payment-providers/:type", requireMainAdmin, async (req, res): Promise<void> => {
  await ensureProvidersSeeded();
  const [provider] = await db
    .select()
    .from(paymentProvidersTable)
    .where(eq(paymentProvidersTable.type, String(req.params.type)));
  if (!provider) { res.status(404).json({ error: "Provider not found" }); return; }
  res.json(provider);
});

// PUT /admin/payment-providers/:type
router.put("/admin/payment-providers/:type", requireMainAdmin, async (req, res): Promise<void> => {
  await ensureProvidersSeeded();
  const type = String(req.params.type);
  const body = req.body as {
    enabled?: boolean;
    timeoutMinutes?: number;
    config?: Record<string, string | number | boolean>;
    buyerInstructions?: string;
    label?: string;
  };

  const update: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof body.enabled === "boolean") update.enabled = body.enabled;
  if (typeof body.timeoutMinutes === "number" && body.timeoutMinutes > 0) update.timeoutMinutes = body.timeoutMinutes;
  if (body.config && typeof body.config === "object") update.config = body.config;
  if (typeof body.buyerInstructions === "string") update.buyerInstructions = body.buyerInstructions;
  if (typeof body.label === "string") update.label = body.label;

  const [updated] = await db
    .update(paymentProvidersTable)
    .set(update)
    .where(eq(paymentProvidersTable.type, String(type)))
    .returning();

  if (!updated) { res.status(404).json({ error: "Provider not found" }); return; }
  res.json(updated);
});

// GET /payment-providers (public — list enabled providers for checkout)
router.get("/payment-providers", async (_req, res): Promise<void> => {
  await ensureProvidersSeeded();
  const providers = await db
    .select({
      type: paymentProvidersTable.type,
      label: paymentProvidersTable.label,
      autonomous: paymentProvidersTable.autonomous,
      forPhysical: paymentProvidersTable.forPhysical,
      forDigital: paymentProvidersTable.forDigital,
      timeoutMinutes: paymentProvidersTable.timeoutMinutes,
      buyerInstructions: paymentProvidersTable.buyerInstructions,
    })
    .from(paymentProvidersTable)
    .where(eq(paymentProvidersTable.enabled, true))
    .orderBy(paymentProvidersTable.sortOrder);
  res.json(providers);
});

export default router;
