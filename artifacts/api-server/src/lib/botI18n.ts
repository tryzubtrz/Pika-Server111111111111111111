import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

/**
 * The Telegram bot speaks the SAME 8 languages as the Mini App shop. This module
 * is the single source of truth for every bot-facing string in each language,
 * plus the logic that decides which language to use for a given user.
 *
 * Language resolution (see resolveBotLang): the language the user explicitly
 * picked in the shop (persisted to users.appLanguage) wins; otherwise the
 * Telegram-supplied users.languageCode; otherwise English.
 */

export const BOT_LANGS = ["en", "uk", "ru", "es", "fr", "pl", "zh", "hi"] as const;
export type BotLang = (typeof BOT_LANGS)[number];

const DEFAULT_LANG: BotLang = "en";

/** Map a raw language code (e.g. "en-US", "zh-Hans", "uk") to a supported BotLang. */
export function normalizeLang(code?: string | null): BotLang | null {
  if (!code) return null;
  const base = code.toLowerCase().split(/[-_]/)[0]!;
  if (base === "zh") return "zh";
  return (BOT_LANGS as readonly string[]).includes(base) ? (base as BotLang) : null;
}

/**
 * Decide which language to reply to a given Telegram user in:
 *   1. their explicit shop choice (users.appLanguage),
 *   2. the Telegram `language_code` on the incoming message (runtime hint —
 *      covers bot-only users who never opened the Mini App, so have no row),
 *   3. their stored Telegram language (users.languageCode),
 *   4. English.
 */
export async function resolveBotLang(
  telegramId: number,
  messageLanguageCode?: string | null,
): Promise<BotLang> {
  const [u] = await db
    .select({ appLanguage: usersTable.appLanguage, languageCode: usersTable.languageCode })
    .from(usersTable)
    .where(eq(usersTable.telegramId, telegramId));
  return (
    normalizeLang(u?.appLanguage) ??
    normalizeLang(messageLanguageCode) ??
    normalizeLang(u?.languageCode) ??
    DEFAULT_LANG
  );
}

export interface BotStrings {
  // Reply-keyboard button labels
  requestButton: string;
  requestsAdminButton: string;
  passwordButton: string;
  // Guide / start
  guideGreeting: string;
  guideShopWithLink: (url: string) => string;
  guideShopNoLink: string;
  guideSupportHint: string;
  roleOwner: string;
  roleAdmin: string;
  // Support flow
  supportPrompt: string;
  supportThanks: (id: string) => string;
  cancelled: string;
  // Sub-admin login flow
  loginPrivateOnly: string;
  loginPrompt: string;
  loginBadFormat: string;
  loginLocked: string;
  loginWrong: (attemptsLeft: number | null) => string;
  loginSuccess: (username: string) => string;
  // Requests review (admin)
  requestsAdminOnlyLogin: string;
  requestsAdminOnly: string;
  requestsEmpty: string;
  requestsHeader: (count: number, body: string) => string;
  resolveSpecify: string;
  resolveNotFound: (id: number) => string;
  resolveClosed: (id: number) => string;
  // Owner password
  ownerOnly: string;
  passwordMessage: (password: string) => string;
  // Bot command menu descriptions
  cmdStart: string;
  cmdLogin: string;
  cmdRequests: string;
  cmdPassword: string;
}

const STRINGS: Record<BotLang, BotStrings> = {
  en: {
    requestButton: "📩 Leave a request",
    requestsAdminButton: "📋 Requests",
    passwordButton: "🔐 Get password",
    guideGreeting: "👋 <b>Welcome to PikaDrop!</b>\n\n",
    guideShopWithLink: (url) => `🛍️ <b>The shop</b> is our app. Open it: ${url}\n\n`,
    guideShopNoLink: "🛍️ <b>The shop</b> is our app (Mini App).\n\n",
    guideSupportHint:
      "📩 If you have a payment problem or a question — tap <b>«📩 Leave a request»</b> and describe it in a single message. Our team will review it and get back to you.",
    roleOwner:
      "\n\n👑 You are the owner. The «🔐 Get password» button logs you into the admin panel, «📋 Requests» shows user requests.",
    roleAdmin:
      "\n\n🛡️ You are an administrator. The «📋 Requests» button shows user requests.",
    supportPrompt:
      "✍️ Describe your request in a single message (e.g. «I paid but my order wasn't confirmed»). To cancel — /cancel.",
    supportThanks: (id) =>
      `✅ Thank you! Your request #${id} has been received. Our team will review it shortly.`,
    cancelled: "Cancelled.",
    loginPrivateOnly: "⛔ Login is only available in a private chat with the bot.",
    loginPrompt:
      "🔑 Send your login and password (the same as in the app) in one message, separated by a space:\n<code>login password</code>\n\nThe message with the password will be deleted immediately. To cancel — /cancel.",
    loginBadFormat: "⛔ Invalid format. Try again: /login",
    loginLocked:
      "⛔ Account locked after several failed attempts. Contact the main administrator.",
    loginWrong: (n) =>
      `⛔ Wrong login or password.${n != null ? ` Attempts left: ${n}.` : ""}`,
    loginSuccess: (username) =>
      `✅ Logged in, <b>${username}</b>. You can now see requests right here.`,
    requestsAdminOnlyLogin: "⛔ This action is for administrators only. Login: /login",
    requestsAdminOnly: "⛔ This action is for administrators only.",
    requestsEmpty: "📭 No new requests 🎉",
    requestsHeader: (count, body) =>
      `📋 <b>New requests (${count})</b>\n\n${body}\n\n———\nTo close a request: <code>/resolve NUMBER</code>`,
    resolveSpecify: "⛔ Specify the number: <code>/resolve 12</code>",
    resolveNotFound: (id) => `⚠️ Request #${id} not found or already closed.`,
    resolveClosed: (id) => `✅ Request #${id} closed.`,
    ownerOnly: "⛔ This action is available to the owner only.",
    passwordMessage: (password) =>
      `🔐 <b>Temporary admin password</b>\n\nPassword: <code>${password}</code>\n\n⏳ Valid for <b>5 minutes</b> and for a single login only. After use or after 5 minutes it is deleted — it can no longer be used.`,
    cmdStart: "Start the bot",
    cmdLogin: "Administrator login",
    cmdRequests: "User requests (admin)",
    cmdPassword: "Get a temporary admin password",
  },
  uk: {
    requestButton: "📩 Залишити заявку",
    requestsAdminButton: "📋 Заявки",
    passwordButton: "🔐 Отримати пароль",
    guideGreeting: "👋 <b>Вітаємо в PikaDrop!</b>\n\n",
    guideShopWithLink: (url) => `🛍️ <b>Магазин</b> — це наш застосунок. Відкрити: ${url}\n\n`,
    guideShopNoLink: "🛍️ <b>Магазин</b> — це наш застосунок (Mini App).\n\n",
    guideSupportHint:
      "📩 Якщо у вас проблема з оплатою або питання — натисніть <b>«📩 Залишити заявку»</b> і опишіть її одним повідомленням. Адміністрація перегляне та звʼяжеться з вами.",
    roleOwner:
      "\n\n👑 Ви власник. Кнопка «🔐 Отримати пароль» — вхід в адмінку, «📋 Заявки» — заявки користувачів.",
    roleAdmin:
      "\n\n🛡️ Ви адміністратор. Кнопка «📋 Заявки» — перегляд заявок користувачів.",
    supportPrompt:
      "✍️ Опишіть вашу заявку одним повідомленням (наприклад: «Оплатив, але замовлення не підтвердилось»). Щоб скасувати — /cancel.",
    supportThanks: (id) =>
      `✅ Дякуємо! Вашу заявку №${id} прийнято. Адміністрація перегляне її найближчим часом.`,
    cancelled: "Скасовано.",
    loginPrivateOnly: "⛔ Вхід доступний лише в приватному чаті з ботом.",
    loginPrompt:
      "🔑 Надішліть свій логін і пароль (ті самі, що в застосунку) одним повідомленням через пробіл:\n<code>логін пароль</code>\n\nПовідомлення з паролем буде одразу видалено. Скасувати — /cancel.",
    loginBadFormat: "⛔ Невірний формат. Спробуйте ще раз: /login",
    loginLocked:
      "⛔ Акаунт заблоковано після кількох невдалих спроб. Зверніться до головного адміністратора.",
    loginWrong: (n) =>
      `⛔ Невірний логін або пароль.${n != null ? ` Залишилось спроб: ${n}.` : ""}`,
    loginSuccess: (username) =>
      `✅ Вхід виконано, <b>${username}</b>. Тепер ви бачите заявки прямо тут.`,
    requestsAdminOnlyLogin: "⛔ Ця дія доступна лише адміністрації. Вхід: /login",
    requestsAdminOnly: "⛔ Ця дія доступна лише адміністрації.",
    requestsEmpty: "📭 Немає нових заявок 🎉",
    requestsHeader: (count, body) =>
      `📋 <b>Нові заявки (${count})</b>\n\n${body}\n\n———\nЩоб закрити заявку: <code>/resolve НОМЕР</code>`,
    resolveSpecify: "⛔ Вкажіть номер: <code>/resolve 12</code>",
    resolveNotFound: (id) => `⚠️ Заявку №${id} не знайдено або вже закрито.`,
    resolveClosed: (id) => `✅ Заявку №${id} закрито.`,
    ownerOnly: "⛔ Ця дія доступна лише власнику.",
    passwordMessage: (password) =>
      `🔐 <b>Тимчасовий пароль адмінки</b>\n\nПароль: <code>${password}</code>\n\n⏳ Дійсний <b>5 хвилин</b> і лише для одного входу. Після використання або через 5 хвилин він видаляється — зайти по ньому більше не можна.`,
    cmdStart: "Запустити бота",
    cmdLogin: "Вхід для адміністраторів",
    cmdRequests: "Заявки користувачів (адмін)",
    cmdPassword: "Отримати тимчасовий пароль адмінки",
  },
  ru: {
    requestButton: "📩 Оставить заявку",
    requestsAdminButton: "📋 Заявки",
    passwordButton: "🔐 Получить пароль",
    guideGreeting: "👋 <b>Добро пожаловать в PikaDrop!</b>\n\n",
    guideShopWithLink: (url) => `🛍️ <b>Магазин</b> — это наше приложение. Открыть: ${url}\n\n`,
    guideShopNoLink: "🛍️ <b>Магазин</b> — это наше приложение (Mini App).\n\n",
    guideSupportHint:
      "📩 Если у вас проблема с оплатой или вопрос — нажмите <b>«📩 Оставить заявку»</b> и опишите её одним сообщением. Администрация рассмотрит и свяжется с вами.",
    roleOwner:
      "\n\n👑 Вы владелец. Кнопка «🔐 Получить пароль» — вход в админку, «📋 Заявки» — заявки пользователей.",
    roleAdmin:
      "\n\n🛡️ Вы администратор. Кнопка «📋 Заявки» — просмотр заявок пользователей.",
    supportPrompt:
      "✍️ Опишите вашу заявку одним сообщением (например: «Оплатил, но заказ не подтвердился»). Чтобы отменить — /cancel.",
    supportThanks: (id) =>
      `✅ Спасибо! Ваша заявка №${id} принята. Администрация рассмотрит её в ближайшее время.`,
    cancelled: "Отменено.",
    loginPrivateOnly: "⛔ Вход доступен только в личном чате с ботом.",
    loginPrompt:
      "🔑 Отправьте свой логин и пароль (те же, что в приложении) одним сообщением через пробел:\n<code>логин пароль</code>\n\nСообщение с паролем будет сразу удалено. Отменить — /cancel.",
    loginBadFormat: "⛔ Неверный формат. Попробуйте ещё раз: /login",
    loginLocked:
      "⛔ Аккаунт заблокирован после нескольких неудачных попыток. Обратитесь к главному администратору.",
    loginWrong: (n) =>
      `⛔ Неверный логин или пароль.${n != null ? ` Осталось попыток: ${n}.` : ""}`,
    loginSuccess: (username) =>
      `✅ Вход выполнен, <b>${username}</b>. Теперь вы видите заявки прямо здесь.`,
    requestsAdminOnlyLogin: "⛔ Это действие доступно только администрации. Вход: /login",
    requestsAdminOnly: "⛔ Это действие доступно только администрации.",
    requestsEmpty: "📭 Нет новых заявок 🎉",
    requestsHeader: (count, body) =>
      `📋 <b>Новые заявки (${count})</b>\n\n${body}\n\n———\nЧтобы закрыть заявку: <code>/resolve НОМЕР</code>`,
    resolveSpecify: "⛔ Укажите номер: <code>/resolve 12</code>",
    resolveNotFound: (id) => `⚠️ Заявка №${id} не найдена или уже закрыта.`,
    resolveClosed: (id) => `✅ Заявка №${id} закрыта.`,
    ownerOnly: "⛔ Это действие доступно только владельцу.",
    passwordMessage: (password) =>
      `🔐 <b>Временный пароль админки</b>\n\nПароль: <code>${password}</code>\n\n⏳ Действителен <b>5 минут</b> и только для одного входа. После использования или через 5 минут он удаляется — войти по нему больше нельзя.`,
    cmdStart: "Запустить бота",
    cmdLogin: "Вход для администраторов",
    cmdRequests: "Заявки пользователей (админ)",
    cmdPassword: "Получить временный пароль админки",
  },
  es: {
    requestButton: "📩 Enviar solicitud",
    requestsAdminButton: "📋 Solicitudes",
    passwordButton: "🔐 Obtener contraseña",
    guideGreeting: "👋 <b>¡Bienvenido a PikaDrop!</b>\n\n",
    guideShopWithLink: (url) => `🛍️ <b>La tienda</b> es nuestra app. Ábrela: ${url}\n\n`,
    guideShopNoLink: "🛍️ <b>La tienda</b> es nuestra app (Mini App).\n\n",
    guideSupportHint:
      "📩 Si tienes un problema con el pago o una pregunta, toca <b>«📩 Enviar solicitud»</b> y descríbela en un solo mensaje. Nuestro equipo la revisará y te contactará.",
    roleOwner:
      "\n\n👑 Eres el propietario. El botón «🔐 Obtener contraseña» te da acceso al panel de administración, «📋 Solicitudes» muestra las solicitudes de los usuarios.",
    roleAdmin:
      "\n\n🛡️ Eres administrador. El botón «📋 Solicitudes» muestra las solicitudes de los usuarios.",
    supportPrompt:
      "✍️ Describe tu solicitud en un solo mensaje (por ejemplo: «Pagué pero mi pedido no se confirmó»). Para cancelar — /cancel.",
    supportThanks: (id) =>
      `✅ ¡Gracias! Tu solicitud n.º ${id} ha sido recibida. Nuestro equipo la revisará pronto.`,
    cancelled: "Cancelado.",
    loginPrivateOnly: "⛔ El inicio de sesión solo está disponible en un chat privado con el bot.",
    loginPrompt:
      "🔑 Envía tu usuario y contraseña (los mismos que en la app) en un solo mensaje, separados por un espacio:\n<code>usuario contraseña</code>\n\nEl mensaje con la contraseña se eliminará de inmediato. Para cancelar — /cancel.",
    loginBadFormat: "⛔ Formato inválido. Inténtalo de nuevo: /login",
    loginLocked:
      "⛔ Cuenta bloqueada tras varios intentos fallidos. Contacta al administrador principal.",
    loginWrong: (n) =>
      `⛔ Usuario o contraseña incorrectos.${n != null ? ` Intentos restantes: ${n}.` : ""}`,
    loginSuccess: (username) =>
      `✅ Sesión iniciada, <b>${username}</b>. Ahora puedes ver las solicitudes aquí mismo.`,
    requestsAdminOnlyLogin: "⛔ Esta acción es solo para administradores. Acceso: /login",
    requestsAdminOnly: "⛔ Esta acción es solo para administradores.",
    requestsEmpty: "📭 No hay solicitudes nuevas 🎉",
    requestsHeader: (count, body) =>
      `📋 <b>Solicitudes nuevas (${count})</b>\n\n${body}\n\n———\nPara cerrar una solicitud: <code>/resolve NÚMERO</code>`,
    resolveSpecify: "⛔ Indica el número: <code>/resolve 12</code>",
    resolveNotFound: (id) => `⚠️ Solicitud n.º ${id} no encontrada o ya cerrada.`,
    resolveClosed: (id) => `✅ Solicitud n.º ${id} cerrada.`,
    ownerOnly: "⛔ Esta acción solo está disponible para el propietario.",
    passwordMessage: (password) =>
      `🔐 <b>Contraseña temporal de administración</b>\n\nContraseña: <code>${password}</code>\n\n⏳ Válida durante <b>5 minutos</b> y para un solo inicio de sesión. Tras usarla o pasados 5 minutos se elimina — ya no se puede usar.`,
    cmdStart: "Iniciar el bot",
    cmdLogin: "Acceso para administradores",
    cmdRequests: "Solicitudes de usuarios (admin)",
    cmdPassword: "Obtener una contraseña temporal de administración",
  },
  fr: {
    requestButton: "📩 Envoyer une demande",
    requestsAdminButton: "📋 Demandes",
    passwordButton: "🔐 Obtenir le mot de passe",
    guideGreeting: "👋 <b>Bienvenue sur PikaDrop !</b>\n\n",
    guideShopWithLink: (url) => `🛍️ <b>La boutique</b> est notre application. Ouvrir : ${url}\n\n`,
    guideShopNoLink: "🛍️ <b>La boutique</b> est notre application (Mini App).\n\n",
    guideSupportHint:
      "📩 En cas de problème de paiement ou de question, appuyez sur <b>«📩 Envoyer une demande»</b> et décrivez-la en un seul message. Notre équipe l'examinera et vous recontactera.",
    roleOwner:
      "\n\n👑 Vous êtes le propriétaire. Le bouton «🔐 Obtenir le mot de passe» ouvre le panneau d'administration, «📋 Demandes» affiche les demandes des utilisateurs.",
    roleAdmin:
      "\n\n🛡️ Vous êtes administrateur. Le bouton «📋 Demandes» affiche les demandes des utilisateurs.",
    supportPrompt:
      "✍️ Décrivez votre demande en un seul message (par exemple : «J'ai payé mais ma commande n'a pas été confirmée»). Pour annuler — /cancel.",
    supportThanks: (id) =>
      `✅ Merci ! Votre demande n° ${id} a bien été reçue. Notre équipe l'examinera sous peu.`,
    cancelled: "Annulé.",
    loginPrivateOnly: "⛔ La connexion n'est possible que dans un chat privé avec le bot.",
    loginPrompt:
      "🔑 Envoyez votre identifiant et votre mot de passe (les mêmes que dans l'application) en un seul message, séparés par un espace :\n<code>identifiant mot_de_passe</code>\n\nLe message contenant le mot de passe sera supprimé immédiatement. Pour annuler — /cancel.",
    loginBadFormat: "⛔ Format invalide. Réessayez : /login",
    loginLocked:
      "⛔ Compte verrouillé après plusieurs tentatives échouées. Contactez l'administrateur principal.",
    loginWrong: (n) =>
      `⛔ Identifiant ou mot de passe incorrect.${n != null ? ` Tentatives restantes : ${n}.` : ""}`,
    loginSuccess: (username) =>
      `✅ Connecté, <b>${username}</b>. Vous pouvez désormais voir les demandes ici même.`,
    requestsAdminOnlyLogin: "⛔ Cette action est réservée aux administrateurs. Connexion : /login",
    requestsAdminOnly: "⛔ Cette action est réservée aux administrateurs.",
    requestsEmpty: "📭 Aucune nouvelle demande 🎉",
    requestsHeader: (count, body) =>
      `📋 <b>Nouvelles demandes (${count})</b>\n\n${body}\n\n———\nPour clôturer une demande : <code>/resolve NUMÉRO</code>`,
    resolveSpecify: "⛔ Indiquez le numéro : <code>/resolve 12</code>",
    resolveNotFound: (id) => `⚠️ Demande n° ${id} introuvable ou déjà clôturée.`,
    resolveClosed: (id) => `✅ Demande n° ${id} clôturée.`,
    ownerOnly: "⛔ Cette action est réservée au propriétaire.",
    passwordMessage: (password) =>
      `🔐 <b>Mot de passe admin temporaire</b>\n\nMot de passe : <code>${password}</code>\n\n⏳ Valable <b>5 minutes</b> et pour une seule connexion. Après utilisation ou au bout de 5 minutes, il est supprimé — il ne peut plus être utilisé.`,
    cmdStart: "Démarrer le bot",
    cmdLogin: "Connexion administrateur",
    cmdRequests: "Demandes des utilisateurs (admin)",
    cmdPassword: "Obtenir un mot de passe admin temporaire",
  },
  pl: {
    requestButton: "📩 Zostaw zgłoszenie",
    requestsAdminButton: "📋 Zgłoszenia",
    passwordButton: "🔐 Uzyskaj hasło",
    guideGreeting: "👋 <b>Witamy w PikaDrop!</b>\n\n",
    guideShopWithLink: (url) => `🛍️ <b>Sklep</b> to nasza aplikacja. Otwórz: ${url}\n\n`,
    guideShopNoLink: "🛍️ <b>Sklep</b> to nasza aplikacja (Mini App).\n\n",
    guideSupportHint:
      "📩 Jeśli masz problem z płatnością lub pytanie — naciśnij <b>«📩 Zostaw zgłoszenie»</b> i opisz je w jednej wiadomości. Administracja rozpatrzy je i skontaktuje się z Tobą.",
    roleOwner:
      "\n\n👑 Jesteś właścicielem. Przycisk «🔐 Uzyskaj hasło» — logowanie do panelu administracyjnego, «📋 Zgłoszenia» — zgłoszenia użytkowników.",
    roleAdmin:
      "\n\n🛡️ Jesteś administratorem. Przycisk «📋 Zgłoszenia» — przegląd zgłoszeń użytkowników.",
    supportPrompt:
      "✍️ Opisz swoje zgłoszenie w jednej wiadomości (np.: «Zapłaciłem, ale zamówienie nie zostało potwierdzone»). Aby anulować — /cancel.",
    supportThanks: (id) =>
      `✅ Dziękujemy! Twoje zgłoszenie nr ${id} zostało przyjęte. Administracja rozpatrzy je wkrótce.`,
    cancelled: "Anulowano.",
    loginPrivateOnly: "⛔ Logowanie jest dostępne tylko na czacie prywatnym z botem.",
    loginPrompt:
      "🔑 Wyślij swój login i hasło (te same co w aplikacji) w jednej wiadomości, oddzielone spacją:\n<code>login hasło</code>\n\nWiadomość z hasłem zostanie natychmiast usunięta. Aby anulować — /cancel.",
    loginBadFormat: "⛔ Nieprawidłowy format. Spróbuj ponownie: /login",
    loginLocked:
      "⛔ Konto zablokowane po kilku nieudanych próbach. Skontaktuj się z głównym administratorem.",
    loginWrong: (n) =>
      `⛔ Nieprawidłowy login lub hasło.${n != null ? ` Pozostało prób: ${n}.` : ""}`,
    loginSuccess: (username) =>
      `✅ Zalogowano, <b>${username}</b>. Teraz widzisz zgłoszenia tutaj.`,
    requestsAdminOnlyLogin: "⛔ Ta akcja jest dostępna tylko dla administracji. Logowanie: /login",
    requestsAdminOnly: "⛔ Ta akcja jest dostępna tylko dla administracji.",
    requestsEmpty: "📭 Brak nowych zgłoszeń 🎉",
    requestsHeader: (count, body) =>
      `📋 <b>Nowe zgłoszenia (${count})</b>\n\n${body}\n\n———\nAby zamknąć zgłoszenie: <code>/resolve NUMER</code>`,
    resolveSpecify: "⛔ Podaj numer: <code>/resolve 12</code>",
    resolveNotFound: (id) => `⚠️ Zgłoszenia nr ${id} nie znaleziono lub już zamknięto.`,
    resolveClosed: (id) => `✅ Zgłoszenie nr ${id} zamknięto.`,
    ownerOnly: "⛔ Ta akcja jest dostępna tylko dla właściciela.",
    passwordMessage: (password) =>
      `🔐 <b>Tymczasowe hasło administratora</b>\n\nHasło: <code>${password}</code>\n\n⏳ Ważne <b>5 minut</b> i tylko do jednego logowania. Po użyciu lub po 5 minutach zostaje usunięte — nie można go już użyć.`,
    cmdStart: "Uruchom bota",
    cmdLogin: "Logowanie dla administratorów",
    cmdRequests: "Zgłoszenia użytkowników (admin)",
    cmdPassword: "Uzyskaj tymczasowe hasło administratora",
  },
  zh: {
    requestButton: "📩 提交请求",
    requestsAdminButton: "📋 请求",
    passwordButton: "🔐 获取密码",
    guideGreeting: "👋 <b>欢迎来到 PikaDrop！</b>\n\n",
    guideShopWithLink: (url) => `🛍️ <b>商店</b>就是我们的应用。打开：${url}\n\n`,
    guideShopNoLink: "🛍️ <b>商店</b>就是我们的应用（Mini App）。\n\n",
    guideSupportHint:
      "📩 如果你在付款方面遇到问题或有疑问，请点击 <b>«📩 提交请求»</b> 并用一条消息描述。管理团队会查看并与你联系。",
    roleOwner:
      "\n\n👑 你是店主。«🔐 获取密码» 按钮用于登录管理后台，«📋 请求» 查看用户请求。",
    roleAdmin: "\n\n🛡️ 你是管理员。«📋 请求» 按钮用于查看用户请求。",
    supportPrompt:
      "✍️ 请用一条消息描述你的请求（例如：«已付款但订单未确认»）。取消请发送 /cancel。",
    supportThanks: (id) => `✅ 谢谢！你的请求 #${id} 已收到。管理团队会尽快处理。`,
    cancelled: "已取消。",
    loginPrivateOnly: "⛔ 只能在与机器人的私聊中登录。",
    loginPrompt:
      "🔑 请在一条消息中发送你的用户名和密码（与应用中相同），用空格分隔：\n<code>用户名 密码</code>\n\n含密码的消息将被立即删除。取消请发送 /cancel。",
    loginBadFormat: "⛔ 格式无效。请重试：/login",
    loginLocked: "⛔ 多次登录失败，账号已被锁定。请联系主管理员。",
    loginWrong: (n) => `⛔ 用户名或密码错误。${n != null ? ` 剩余尝试次数：${n}。` : ""}`,
    loginSuccess: (username) => `✅ 已登录，<b>${username}</b>。现在你可以在这里查看请求。`,
    requestsAdminOnlyLogin: "⛔ 此操作仅限管理员。登录：/login",
    requestsAdminOnly: "⛔ 此操作仅限管理员。",
    requestsEmpty: "📭 没有新请求 🎉",
    requestsHeader: (count, body) =>
      `📋 <b>新请求（${count}）</b>\n\n${body}\n\n———\n关闭请求：<code>/resolve 编号</code>`,
    resolveSpecify: "⛔ 请指定编号：<code>/resolve 12</code>",
    resolveNotFound: (id) => `⚠️ 未找到请求 #${id} 或已关闭。`,
    resolveClosed: (id) => `✅ 请求 #${id} 已关闭。`,
    ownerOnly: "⛔ 此操作仅限店主。",
    passwordMessage: (password) =>
      `🔐 <b>临时管理员密码</b>\n\n密码：<code>${password}</code>\n\n⏳ 有效期 <b>5 分钟</b>，且仅可登录一次。使用后或 5 分钟后即删除——无法再使用。`,
    cmdStart: "启动机器人",
    cmdLogin: "管理员登录",
    cmdRequests: "用户请求（管理员）",
    cmdPassword: "获取临时管理员密码",
  },
  hi: {
    requestButton: "📩 अनुरोध भेजें",
    requestsAdminButton: "📋 अनुरोध",
    passwordButton: "🔐 पासवर्ड पाएं",
    guideGreeting: "👋 <b>PikaDrop में आपका स्वागत है!</b>\n\n",
    guideShopWithLink: (url) => `🛍️ <b>दुकान</b> हमारा ऐप है। खोलें: ${url}\n\n`,
    guideShopNoLink: "🛍️ <b>दुकान</b> हमारा ऐप है (Mini App)।\n\n",
    guideSupportHint:
      "📩 अगर आपको भुगतान में समस्या है या कोई सवाल है — <b>«📩 अनुरोध भेजें»</b> दबाएं और उसे एक ही संदेश में लिखें। हमारी टीम उसे देखकर आपसे संपर्क करेगी।",
    roleOwner:
      "\n\n👑 आप मालिक हैं। «🔐 पासवर्ड पाएं» बटन एडमिन पैनल में लॉगिन के लिए है, «📋 अनुरोध» उपयोगकर्ताओं के अनुरोध दिखाता है।",
    roleAdmin: "\n\n🛡️ आप एडमिन हैं। «📋 अनुरोध» बटन उपयोगकर्ताओं के अनुरोध दिखाता है।",
    supportPrompt:
      "✍️ अपना अनुरोध एक ही संदेश में लिखें (उदाहरण: «भुगतान कर दिया पर ऑर्डर की पुष्टि नहीं हुई»)। रद्द करने के लिए — /cancel।",
    supportThanks: (id) =>
      `✅ धन्यवाद! आपका अनुरोध #${id} प्राप्त हो गया है। हमारी टीम इसे जल्द ही देखेगी।`,
    cancelled: "रद्द कर दिया गया।",
    loginPrivateOnly: "⛔ लॉगिन केवल बॉट के साथ निजी चैट में उपलब्ध है।",
    loginPrompt:
      "🔑 अपना लॉगिन और पासवर्ड (जो ऐप में हैं वही) एक ही संदेश में स्पेस से अलग करके भेजें:\n<code>लॉगिन पासवर्ड</code>\n\nपासवर्ड वाला संदेश तुरंत हटा दिया जाएगा। रद्द करने के लिए — /cancel।",
    loginBadFormat: "⛔ गलत प्रारूप। फिर से कोशिश करें: /login",
    loginLocked:
      "⛔ कई असफल प्रयासों के बाद खाता लॉक कर दिया गया। मुख्य एडमिन से संपर्क करें।",
    loginWrong: (n) =>
      `⛔ गलत लॉगिन या पासवर्ड।${n != null ? ` शेष प्रयास: ${n}।` : ""}`,
    loginSuccess: (username) =>
      `✅ लॉगिन हो गया, <b>${username}</b>। अब आप अनुरोध यहीं देख सकते हैं।`,
    requestsAdminOnlyLogin: "⛔ यह क्रिया केवल एडमिन के लिए है। लॉगिन: /login",
    requestsAdminOnly: "⛔ यह क्रिया केवल एडमिन के लिए है।",
    requestsEmpty: "📭 कोई नया अनुरोध नहीं 🎉",
    requestsHeader: (count, body) =>
      `📋 <b>नए अनुरोध (${count})</b>\n\n${body}\n\n———\nअनुरोध बंद करने के लिए: <code>/resolve नंबर</code>`,
    resolveSpecify: "⛔ नंबर बताएं: <code>/resolve 12</code>",
    resolveNotFound: (id) => `⚠️ अनुरोध #${id} नहीं मिला या पहले ही बंद हो चुका है।`,
    resolveClosed: (id) => `✅ अनुरोध #${id} बंद कर दिया गया।`,
    ownerOnly: "⛔ यह क्रिया केवल मालिक के लिए उपलब्ध है।",
    passwordMessage: (password) =>
      `🔐 <b>अस्थायी एडमिन पासवर्ड</b>\n\nपासवर्ड: <code>${password}</code>\n\n⏳ <b>5 मिनट</b> के लिए और केवल एक बार लॉगिन के लिए मान्य। उपयोग के बाद या 5 मिनट बाद यह हट जाता है — फिर इससे लॉगिन नहीं हो सकता।`,
    cmdStart: "बॉट शुरू करें",
    cmdLogin: "एडमिन लॉगिन",
    cmdRequests: "उपयोगकर्ता अनुरोध (एडमिन)",
    cmdPassword: "अस्थायी एडमिन पासवर्ड पाएं",
  },
};

/** Get the full string set for a language. */
export function t(lang: BotLang): BotStrings {
  return STRINGS[lang] ?? STRINGS[DEFAULT_LANG];
}

/**
 * A reply-keyboard button sends its LABEL text back when tapped. Because a user
 * may have an older keyboard rendered in a previous language, a tap can arrive
 * with the label in any language — so button detection must match the label
 * across ALL languages, not just the user's current one.
 */
function labelSet(pick: (s: BotStrings) => string): ReadonlySet<string> {
  return new Set(BOT_LANGS.map((l) => pick(STRINGS[l])));
}

const REQUEST_BUTTON_LABELS = labelSet((s) => s.requestButton);
const REQUESTS_ADMIN_LABELS = labelSet((s) => s.requestsAdminButton);
const PASSWORD_BUTTON_LABELS = labelSet((s) => s.passwordButton);

export function isRequestButton(text: string): boolean {
  return REQUEST_BUTTON_LABELS.has(text);
}
export function isRequestsAdminButton(text: string): boolean {
  return REQUESTS_ADMIN_LABELS.has(text);
}
export function isPasswordButton(text: string): boolean {
  return PASSWORD_BUTTON_LABELS.has(text);
}
