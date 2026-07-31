/**
 * Feature Flags ("Constructor") — owner controls which capabilities are active.
 *
 * Each feature is stored as a `settings` row with key `feature:<name>`.
 * The value is JSON `{"enabled": true|false}`. If no row exists the feature
 * defaults to ENABLED (opt-out model — nothing breaks on first deploy).
 *
 * Only the main admin (owner) may toggle feature flags. Sub-admins and buyers
 * are silently affected: disabled features return 403 "feature_disabled" to
 * callers, and the frontend hides the corresponding UI.
 */

import { db, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

export interface FeatureDefinition {
  key: string;
  label: string;
  description: string;
  /** Hard-default when no settings row exists (all features default to true). */
  defaultEnabled: boolean;
  /** Feature group for display purposes. */
  group: "catalog" | "payments" | "social" | "admin" | "security";
}

/** All known feature flags. Add new capabilities here. */
export const FEATURE_DEFINITIONS: FeatureDefinition[] = [
  // --- Catalog ---
  {
    key: "reviews",
    label: "Відгуки покупців",
    description: "Покупці можуть залишати відгуки на придбані товари.",
    defaultEnabled: true,
    group: "catalog",
  },
  {
    key: "wishlist",
    label: "Список бажань",
    description: "Покупці можуть додавати товари до списку бажань.",
    defaultEnabled: true,
    group: "catalog",
  },
  // --- Payments ---
  {
    key: "wallet",
    label: "Внутрішній гаманець",
    description: "Внутрішній USD-баланс: поповнення, оплата, виведення.",
    defaultEnabled: true,
    group: "payments",
  },
  {
    key: "wallet_topup",
    label: "Поповнення гаманця",
    description: "Покупці можуть поповнювати баланс через TON/TRON.",
    defaultEnabled: true,
    group: "payments",
  },
  {
    key: "wallet_balance_pay",
    label: "Оплата з балансу",
    description: "Кнопка «Оплатити з балансу» на сторінці товару.",
    defaultEnabled: true,
    group: "payments",
  },
  {
    key: "wallet_withdraw",
    label: "Виведення коштів",
    description: "Покупці можуть подавати заявки на виведення балансу.",
    defaultEnabled: true,
    group: "payments",
  },
  {
    key: "discounts",
    label: "Промокоди знижок",
    description: "Покупці можуть застосовувати промокоди під час оплати.",
    defaultEnabled: true,
    group: "payments",
  },
  {
    key: "referrals",
    label: "Реферальна програма",
    description: "Рефовод отримує % від покупок запрошених друзів готівкою.",
    defaultEnabled: true,
    group: "payments",
  },
  // --- Social / Notifications ---
  {
    key: "notifications",
    label: "Сповіщення покупців",
    description: "Покупці можуть підписатися на Telegram-сповіщення.",
    defaultEnabled: true,
    group: "social",
  },
  {
    key: "auto_notify_new_product",
    label: "Авто-сповіщення про новий товар",
    description: "Бот автоматично повідомляє підписників при публікації нового дропу.",
    defaultEnabled: true,
    group: "social",
  },
  {
    key: "broadcast",
    label: "Ручна розсилка",
    description: "Адмін може надіслати повідомлення всім підписникам або конкретному користувачу.",
    defaultEnabled: true,
    group: "social",
  },
  // --- Admin / Security ---
  {
    key: "captcha",
    label: "CAPTCHA на вході адміна",
    description: "Захист входу в адмін-панель CAPTCHA-перевіркою.",
    defaultEnabled: true,
    group: "security",
  },
  {
    key: "qr_check_enabled",
    label: "QR-скан підтвердження підбирання",
    description: "Покупці сканують QR-код на місці, щоб підтвердити отримання дропу. Вимкнено за замовчуванням — функція в розробці.",
    defaultEnabled: false,
    group: "admin",
  },
  {
    key: "newcomer_free_drop",
    label: "Безкоштовний дроп для новачків",
    description: "Новий покупець може забрати один позначений дроп безкоштовно. Кожен користувач може скористатися лише раз.",
    defaultEnabled: false,
    group: "social",
  },
];

const FEATURE_KEY_PREFIX = "feature:";

function settingsKey(featureKey: string): string {
  return `${FEATURE_KEY_PREFIX}${featureKey}`;
}

/** Returns whether a feature is enabled (reads from DB, falls back to defaultEnabled). */
export async function isFeatureEnabled(key: string): Promise<boolean> {
  const def = FEATURE_DEFINITIONS.find((f) => f.key === key);
  const defaultEnabled = def?.defaultEnabled ?? true;
  try {
    const [row] = await db
      .select({ value: settingsTable.value })
      .from(settingsTable)
      .where(eq(settingsTable.key, settingsKey(key)));
    if (!row) return defaultEnabled;
    const parsed = JSON.parse(row.value) as { enabled?: boolean };
    return parsed.enabled ?? defaultEnabled;
  } catch {
    return defaultEnabled;
  }
}

export interface FeatureState extends FeatureDefinition {
  enabled: boolean;
}

/** List all features with their current enabled state. */
export async function listFeatures(): Promise<FeatureState[]> {
  const rows = await db
    .select()
    .from(settingsTable)
    .then((all: (typeof settingsTable.$inferSelect)[]) =>
      all.filter((r: typeof settingsTable.$inferSelect) => r.key.startsWith(FEATURE_KEY_PREFIX)),
    );

  const overrides = new Map<string, boolean>();
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value) as { enabled?: boolean };
      if (typeof parsed.enabled === "boolean") {
        overrides.set(row.key.slice(FEATURE_KEY_PREFIX.length), parsed.enabled);
      }
    } catch {
      logger.warn({ key: row.key }, "Could not parse feature flag value");
    }
  }

  return FEATURE_DEFINITIONS.map((def) => ({
    ...def,
    enabled: overrides.has(def.key) ? overrides.get(def.key)! : def.defaultEnabled,
  }));
}

/** Set a feature's enabled state. Only call this from requireMainAdmin routes. */
export async function setFeatureEnabled(key: string, enabled: boolean): Promise<void> {
  const value = JSON.stringify({ enabled });
  await db
    .insert(settingsTable)
    .values({ key: settingsKey(key), value })
    .onConflictDoUpdate({
      target: settingsTable.key,
      set: { value, updatedAt: new Date() },
    });
}

// ---------------------------------------------------------------------------
// Module definitions (constructor-specific — per-user / per-admin toggleable)
// ---------------------------------------------------------------------------

export interface ModuleDefinition {
  key: string;
  label: string;
  description: string;
  defaultEnabled: boolean;
  group: "buyer" | "buyer_privacy" | "products" | "security" | "bot" | "admin_sales" | "admin_location" | "payments_config";
  /** who this module applies to */
  scope: "buyer" | "admin" | "global" | "admin_only";
}

export const MODULE_DEFINITIONS: ModuleDefinition[] = [
  // ── Buyer modules ──────────────────────────────────────────────────────
  {
    key: "buyer_anonymous_browse",
    label: "Анонімний перегляд",
    description: "Перегляд каталогу без входу в акаунт. Вимкніть якщо хочете обов'язковий вхід.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_pseudo_name",
    label: "Псевдонім замість імені",
    description: "Відображати рандомний псевдонім замість Telegram username у всіх місцях.",
    defaultEnabled: false,
    group: "buyer_privacy",
    scope: "buyer",
  },
  {
    key: "buyer_auto_delete_history",
    label: "Авто-очищення історії",
    description: "Покупець може налаштувати автовидалення покупок старше 30/60/90 днів.",
    defaultEnabled: false,
    group: "buyer_privacy",
    scope: "buyer",
  },
  {
    key: "buyer_encrypted_notes",
    label: "Зашифровані нотатки до ордеру",
    description: "Особиста нотатка до ордеру — бачить тільки покупець.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_anonymous_reviews",
    label: "Анонімні відгуки",
    description: "Відгуки без імені — тільки текст, без прив'язки до акаунту.",
    defaultEnabled: false,
    group: "buyer_privacy",
    scope: "buyer",
  },
  {
    key: "buyer_pickup_timer",
    label: "Таймер на пікап",
    description: "Покупцю показується скільки часу залишилось забрати товар (авто-архів після закінчення).",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_address_auto_destroy",
    label: "Авто-знищення адреси після перегляду",
    description: "Адреса показується один раз і зникає після підтвердження покупцем.",
    defaultEnabled: false,
    group: "buyer_privacy",
    scope: "buyer",
  },
  {
    key: "buyer_pickup_confirmation",
    label: "Підтвердження пікапу",
    description: "Покупець натискає 'Забрав' — адреса зникає, ордер закривається.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_drop_alerts",
    label: "Алерт на новий дроп у районі",
    description: "Покупець отримує сповіщення коли з'являється новий товар у його районі.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_anonymous_support",
    label: "Анонімна підтримка",
    description: "Повідомлення в підтримку без прив'язки до акаунту покупця.",
    defaultEnabled: false,
    group: "buyer_privacy",
    scope: "buyer",
  },
  {
    key: "buyer_hide_from_leaderboard",
    label: "Режим «Тільки я бачу»",
    description: "Покупець може приховати себе з лідерборду та рефералів.",
    defaultEnabled: true,
    group: "buyer_privacy",
    scope: "buyer",
  },
  {
    key: "buyer_multi_wallet",
    label: "Мульти-гаманець",
    description: "Оплачувати різні ордери з різних гаманців.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_product_subscription",
    label: "Підписка на тип товару",
    description: "«Сповісти коли буде новий Supreme Hoodie» — покупець підписується на категорію.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_auto_cancel",
    label: "Авто-скасування непідтвердженого пікапу",
    description: "Якщо покупець не підтвердив пікап за 72 год — ордер скасовується автоматично.",
    defaultEnabled: false,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_account_delete",
    label: "Видалення акаунту з очищенням",
    description: "Покупець може подати запит на видалення всіх своїх даних (GDPR).",
    defaultEnabled: true,
    group: "buyer_privacy",
    scope: "buyer",
  },
  {
    key: "buyer_no_avatar",
    label: "Режим без аватара",
    description: "Заблокувати будь-яку аватарку — тільки анонімний квадрат.",
    defaultEnabled: false,
    group: "buyer_privacy",
    scope: "buyer",
  },
  {
    key: "buyer_gifts_received",
    label: "Отримані подарунки",
    description: "Секція «Мої подарунки» у профілі покупця.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_referral_card",
    label: "Реферальна картка (шеред-пост)",
    description: "Красивий пост з реферальним кодом для поширення у соцмережах.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_repeat_order",
    label: "Повторити замовлення",
    description: "Кнопка «Купити знову» для того ж типу товару.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  {
    key: "buyer_support_photos",
    label: "Фото в зверненні до підтримки",
    description: "Покупець може прикріпити скріншот до тікету підтримки.",
    defaultEnabled: true,
    group: "buyer",
    scope: "buyer",
  },
  // ── Products ───────────────────────────────────────────────────────────
  {
    key: "products_units_system",
    label: "Система Units (1 адреса = 1 продаж)",
    description: "Кожна одиниця товару має свою унікальну адресу. Виключає ситуацію коли двоє отримують одне місце.",
    defaultEnabled: true,
    group: "products",
    scope: "global",
  },
  {
    key: "products_auto_archive",
    label: "Авто-архів проданих units",
    description: "Після продажу юніт автоматично йде в архів через налаштований час.",
    defaultEnabled: true,
    group: "products",
    scope: "global",
  },
  {
    key: "products_conflict_detection",
    label: "Виявлення конфлікту адрес",
    description: "Попередження адміну якщо два товари мають однакову адресу.",
    defaultEnabled: true,
    group: "products",
    scope: "global",
  },
  {
    key: "products_watermark",
    label: "Водяний знак на фото товарів",
    description: "Авто-вотермарк на всі зображення товарів.",
    defaultEnabled: false,
    group: "products",
    scope: "global",
  },
  {
    key: "products_time_lock",
    label: "Часовий замок (товар видно лише в певні години)",
    description: "Товар відображається в каталозі тільки між вказаними годинами.",
    defaultEnabled: false,
    group: "products",
    scope: "global",
  },
  {
    key: "products_bulk_upload",
    label: "Масове завантаження товарів (CSV)",
    description: "Адмін може імпортувати багато товарів одночасно через CSV/Excel файл.",
    defaultEnabled: false,
    group: "products",
    scope: "global",
  },
  // ── Security ───────────────────────────────────────────────────────────
  {
    key: "security_shadow_ban",
    label: "Shadow-ban",
    description: "Юзер думає що купує нормально, але ордер ніколи не підтверджується. Для виявлення шахраїв.",
    defaultEnabled: true,
    group: "security",
    scope: "global",
  },
  {
    key: "security_honeypot",
    label: "Honeypot пастки",
    description: "Фейкові товари для виявлення скрепперів та шпигунів.",
    defaultEnabled: false,
    group: "security",
    scope: "global",
  },
  {
    key: "security_ip_rate_limit",
    label: "IP rate limiting",
    description: "Ліміт кількості запитів з одного IP. Захист від атак.",
    defaultEnabled: true,
    group: "security",
    scope: "global",
  },
  {
    key: "security_geo_block",
    label: "Geo-блокування",
    description: "Дозволити доступ тільки з певних країн/регіонів.",
    defaultEnabled: false,
    group: "security",
    scope: "global",
  },
  {
    key: "security_fraud_detection",
    label: "Виявлення шахрайства",
    description: "Авто-флаг: один юзер відкрив 5+ ордерів одночасно або інші підозрілі патерни.",
    defaultEnabled: true,
    group: "security",
    scope: "global",
  },
  // ── Bot ────────────────────────────────────────────────────────────────
  {
    key: "bot_pickup_reminder",
    label: "Авто-нагадування пікапу",
    description: "Бот пише покупцю: «Нагадуємо — у вас 24 год щоб забрати товар».",
    defaultEnabled: true,
    group: "bot",
    scope: "global",
  },
  {
    key: "bot_auto_faq",
    label: "Авто-відповіді на підтримку (FAQ)",
    description: "Бот автоматично відповідає на типові питання перед передачею адміну.",
    defaultEnabled: false,
    group: "bot",
    scope: "global",
  },
  {
    key: "bot_custom_commands",
    label: "Кастомні команди бота",
    description: "Адмін може додати власні команди в бот без зміни коду.",
    defaultEnabled: false,
    group: "bot",
    scope: "global",
  },
  // ── Admin — Sales ──────────────────────────────────────────────────────
  {
    key: "admin_sales_view_orders",
    label: "Перегляд замовлень",
    description: "Продажник може бачити список усіх замовлень.",
    defaultEnabled: true,
    group: "admin_sales",
    scope: "admin",
  },
  {
    key: "admin_sales_confirm_payments",
    label: "Підтвердження ручних оплат",
    description: "Продажник може підтверджувати ручні платежі (Interac, Zelle, manual).",
    defaultEnabled: true,
    group: "admin_sales",
    scope: "admin",
  },
  {
    key: "admin_sales_chat_buyer",
    label: "Чат з покупцем",
    description: "Продажник може писати покупцям через систему повідомлень (анонімно).",
    defaultEnabled: true,
    group: "admin_sales",
    scope: "admin",
  },
  {
    key: "admin_sales_ban_user",
    label: "Бан/розбан покупців",
    description: "Продажник може тимчасово заблокувати покупця.",
    defaultEnabled: false,
    group: "admin_sales",
    scope: "admin",
  },
  {
    key: "admin_sales_view_addresses",
    label: "Перегляд адрес товарів",
    description: "Продажник бачить фізичні адреси закладок (за замовчуванням приховано).",
    defaultEnabled: false,
    group: "admin_sales",
    scope: "admin",
  },
  {
    key: "admin_sales_escalate",
    label: "Виклик головного адміна",
    description: "Продажник може ескалювати ордер до головного адміна.",
    defaultEnabled: true,
    group: "admin_sales",
    scope: "admin",
  },
  // ── Admin — Location (Кладмен) ─────────────────────────────────────────
  {
    key: "admin_location_add_via_bot",
    label: "Додати unit через бот",
    description: "Кладмен може додати закладку прямо в Telegram без входу на сайт.",
    defaultEnabled: true,
    group: "admin_location",
    scope: "admin",
  },
  {
    key: "admin_location_view_map",
    label: "Карта своїх закладок",
    description: "Кладмен бачить всі свої локації на інтерактивній карті.",
    defaultEnabled: true,
    group: "admin_location",
    scope: "admin",
  },
  {
    key: "admin_location_photo_confirm",
    label: "Фото підтвердження закладки",
    description: "Кладмен робить фото товару на місці — підтвердження для головного адміна.",
    defaultEnabled: true,
    group: "admin_location",
    scope: "admin",
  },
  {
    key: "admin_location_see_buyer",
    label: "Бачити хто купив",
    description: "Кладмен може бачити Telegram-нік покупця для своїх закладок.",
    defaultEnabled: false,
    group: "admin_location",
    scope: "admin",
  },
  {
    key: "admin_location_replace_address",
    label: "Замінити адресу закладки",
    description: "Кладмен може змінити адресу якщо місце недоступне (без повторного продажу).",
    defaultEnabled: true,
    group: "admin_location",
    scope: "admin",
  },
];

// ---------------------------------------------------------------------------
// Auth mode (telegram_only | email_only | both)
// ---------------------------------------------------------------------------

const AUTH_MODE_SETTING_KEY = "auth_mode";

export type AuthModeValue = "telegram_only" | "email_only" | "both";

/**
 * Get the current auth mode from DB.
 * Defaults to "both" if not configured — allows login via Telegram and Email.
 */
export async function getAuthMode(): Promise<AuthModeValue> {
  try {
    const [row] = await db
      .select({ value: settingsTable.value })
      .from(settingsTable)
      .where(eq(settingsTable.key, AUTH_MODE_SETTING_KEY));
    const val = row?.value;
    if (val === "telegram_only" || val === "email_only" || val === "both") return val;
  } catch {
    // ignore — fall through to default
  }
  return "both";
}

// ---------------------------------------------------------------------------
// Max open invoices per buyer
// ---------------------------------------------------------------------------

const MAX_OPEN_INVOICES_KEY = "max_open_invoices";

/** Get the configured max concurrent pending invoices per buyer (default: 5). */
export async function getMaxOpenInvoices(): Promise<number> {
  try {
    const [row] = await db
      .select({ value: settingsTable.value })
      .from(settingsTable)
      .where(eq(settingsTable.key, MAX_OPEN_INVOICES_KEY));
    const n = parseInt(row?.value ?? "", 10);
    if (!isNaN(n) && n >= 1) return n;
  } catch { /* ignore */ }
  return 5;
}

/** Persist the max open invoices limit. */
export async function setMaxOpenInvoices(n: number): Promise<void> {
  await db
    .insert(settingsTable)
    .values({ key: MAX_OPEN_INVOICES_KEY, value: String(n) })
    .onConflictDoUpdate({
      target: settingsTable.key,
      set: { value: String(n), updatedAt: new Date() },
    });
}

/** Persist the auth mode. Only main admin may call this. */
export async function setAuthMode(mode: AuthModeValue): Promise<void> {
  await db
    .insert(settingsTable)
    .values({ key: AUTH_MODE_SETTING_KEY, value: mode })
    .onConflictDoUpdate({
      target: settingsTable.key,
      set: { value: mode, updatedAt: new Date() },
    });
}
