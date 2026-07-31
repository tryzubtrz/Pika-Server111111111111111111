import React, { useEffect, useRef, useState } from "react";
import { Lock, Loader2, RefreshCw, Mail, Eye, EyeOff, AlertCircle, CheckCircle, Send, MessageCircle } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useQueryClient } from "@tanstack/react-query";
import { getGetUserSessionQueryKey } from "@workspace/api-client-react";

type AuthMode = "telegram_only" | "email_only" | "both";
type EmailTab = "login" | "register" | "telegram";
type RegStep = "email" | "verify";
type ForgotStep = "form" | "sent";

interface LoginGateProps {
  loading?: boolean;
  restartNeeded?: boolean;
}

function apiBase() {
  return `${import.meta.env.BASE_URL}api`.replace(/\/+/g, "/").replace(":/", "://");
}

async function apiFetch(path: string, body: unknown) {
  const res = await fetch(`${apiBase()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    credentials: "include",
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export default function LoginGate({ loading = false, restartNeeded = false }: LoginGateProps) {
  const { t } = useI18n();
  const qc = useQueryClient();

  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [activeTab, setActiveTab] = useState<EmailTab>("login");
  const [regStep, setRegStep] = useState<RegStep>("email");
  const [forgotStep, setForgotStep] = useState<ForgotStep | null>(null);

  // Shared form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [age, setAge] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");

  useEffect(() => {
    fetch(`${apiBase()}/auth/mode`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setAuthMode((d as { authMode: AuthMode }).authMode ?? "telegram_only"))
      .catch(() => setAuthMode("telegram_only"));
  }, []);

  function invalidateSession() {
    void qc.invalidateQueries({ queryKey: getGetUserSessionQueryKey() });
  }

  // ── Login form ────────────────────────────────────────────────────────────
  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const { ok, data } = await apiFetch("/auth/email-login", { email, password });
      if (!ok) {
        const code = (data as { code?: string }).code;
        if (code === "not_verified") setError(t("email.notVerified"));
        else if (code === "banned") setError(t("email.banned"));
        else setError(t("email.loginError"));
        return;
      }
      invalidateSession();
    } catch {
      setError(t("email.genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  // ── Register step 1: send code ────────────────────────────────────────────
  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const { ok, data } = await apiFetch("/auth/register", { email });
      if (!ok) {
        const errData = data as { code?: string; retryAfterSeconds?: number };
        if (errData.code === "already_exists") {
          setError(t("email.alreadyExists"));
        } else if (errData.code === "rate_limited") {
          const mins = Math.ceil((errData.retryAfterSeconds ?? 600) / 60);
          setError(t("email.rateLimited").replace("{n}", String(mins)));
        } else {
          setError(t("email.genericError"));
        }
        return;
      }
      const d = data as { codeForDev?: string };
      if (d?.codeForDev) {
        setCode(d.codeForDev);
        setDevCode(d.codeForDev);
      } else {
        setDevCode(null);
      }
      setPendingEmail(email);
      setRegStep("verify");
    } catch {
      setError(t("email.genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  // ── Register step 2: verify code + complete profile ───────────────────────
  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) { setError(t("email.passwordMin")); return; }
    if (password !== confirmPw) { setError(t("email.passwordMismatch")); return; }
    if (!displayName.trim()) { setError(t("email.displayName")); return; }
    setSubmitting(true);
    try {
      const ageNum = parseInt(age, 10);
      const { ok, data } = await apiFetch("/auth/verify-email", {
        email: pendingEmail,
        code,
        displayName: displayName.trim(),
        username: username.trim() || undefined,
        age: !isNaN(ageNum) && ageNum > 0 ? ageNum : undefined,
        password,
      });
      if (!ok) {
        const errCode = (data as { code?: string }).code;
        if (errCode === "wrong_code") setError(t("email.wrongCode"));
        else if (errCode === "expired") setError(t("email.expired"));
        else setError(t("email.genericError"));
        return;
      }
      invalidateSession();
    } catch {
      setError(t("email.genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  // ── Forgot password ───────────────────────────────────────────────────────
  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await apiFetch("/auth/forgot-password", { email });
      setForgotStep("sent");
    } catch {
      setError(t("email.genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  const isEmailMode = authMode === "email_only" || authMode === "both";
  const isTelegramMode = authMode === "telegram_only" || authMode === "both";
  const hasBothModes = authMode === "both";

  // Check if we're in Telegram Mini App context
  const isTelegramWebApp = !!(
    typeof window !== "undefined" &&
    window.Telegram?.WebApp?.initData &&
    window.Telegram.WebApp.initData.length > 0
  );

  // ── Telegram-only loading / waiting screen ────────────────────────────────
  if (loading || authMode === null) {
    return <SplashScreen><Loader2 className="h-10 w-10 text-primary animate-spin" /></SplashScreen>;
  }

  // ── Telegram-only mode ───────────────────────────────────────────────────
  if (authMode === "telegram_only") {
    // In Mini App context: show the usual "open in Telegram" splash (auth is
    // handled by the initData flow automatically — LoginGate only renders when
    // that flow hasn't resolved yet, e.g. restart needed).
    // NOTE: restartNeeded is ignored here for plain browsers — only actual
    // Mini App sessions need the restart prompt.
    if (isTelegramWebApp) {
      const title = restartNeeded ? t("login.restartTitle") : t("login.title");
      return (
        <SplashScreen>
          <div className="flex h-20 w-20 items-center justify-center rounded-3xl border border-primary/40 bg-primary/10">
            {restartNeeded ? <RefreshCw className="h-10 w-10 text-primary" /> : <Lock className="h-10 w-10 text-primary" />}
          </div>
          <div className="space-y-2 text-center">
            <h1 className="text-3xl font-display font-black tracking-tight bg-gradient-to-br from-primary via-primary to-fuchsia-400 bg-clip-text text-transparent">
              {title}
            </h1>
            <p className="text-muted-foreground">
              {restartNeeded ? t("login.restartMessage") : t("login.message")}
            </p>
          </div>
          {restartNeeded ? (
            <Button variant="outline" className="rounded-2xl gap-2" onClick={() => window.location.reload()}>
              <RefreshCw className="w-4 h-4" /> {t("login.restartButton")}
            </Button>
          ) : (
            <div className="w-full rounded-2xl border border-border/50 bg-card/40 backdrop-blur-xl px-4 py-3">
              <p className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground">{t("login.hint")}</p>
            </div>
          )}
        </SplashScreen>
      );
    }

    // In a regular browser: use the Telegram-ID OTP flow.
    return (
      <div className="relative min-h-[100dvh] w-full flex flex-col items-center justify-center p-6 overflow-hidden bg-background text-foreground">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute top-1/3 left-1/2 -translate-x-1/2 h-[400px] w-[400px] rounded-full bg-primary/20 blur-[120px]" />
        </div>
        <div className="relative z-10 w-full max-w-sm space-y-6 animate-in fade-in zoom-in duration-500">
          <div className="flex flex-col items-center gap-3">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/40 bg-primary/10">
              <MessageCircle className="h-8 w-8 text-primary" />
            </div>
            <h1 className="text-2xl font-black tracking-tight">PikaDrop</h1>
            <p className="text-sm text-muted-foreground text-center">Вхід через Telegram</p>
          </div>
          <TelegramIdFlow qc={qc} />
        </div>
      </div>
    );
  }

  // ── Email or Both mode ────────────────────────────────────────────────────
  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col items-center justify-center p-6 overflow-hidden bg-background text-foreground">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 h-[400px] w-[400px] rounded-full bg-primary/20 blur-[120px]" />
      </div>
      <div className="relative z-10 w-full max-w-sm space-y-5 animate-in fade-in zoom-in duration-500">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/40 bg-primary/10">
            <Mail className="h-8 w-8 text-primary" />
          </div>
          <h1 className="text-2xl font-black tracking-tight">PikaDrop</h1>
        </div>

        {/* Tab bar for "both" mode */}
        {hasBothModes && (
          <div className="flex rounded-xl border border-border overflow-hidden">
            <button
              className={`flex-1 py-2 text-sm font-medium transition-colors ${activeTab === "telegram" ? "bg-primary text-primary-foreground" : "bg-transparent text-muted-foreground"}`}
              onClick={() => { setActiveTab("telegram"); setForgotStep(null); setError(""); }}
            >
              {t("email.tgTab")}
            </button>
            <button
              className={`flex-1 py-2 text-sm font-medium transition-colors ${activeTab !== "telegram" ? "bg-primary text-primary-foreground" : "bg-transparent text-muted-foreground"}`}
              onClick={() => { setActiveTab("login"); setForgotStep(null); setError(""); }}
            >
              {t("email.emailTab")}
            </button>
          </div>
        )}

        {/* Telegram tab content in "both" mode */}
        {hasBothModes && activeTab === "telegram" ? (
          <TelegramIdFlow qc={qc} />
        ) : null}

        {/* Forgot password flow */}
        {hasBothModes && activeTab === "telegram" ? null : forgotStep !== null ? (
          forgotStep === "sent" ? (
            <div className="space-y-4 text-center">
              <CheckCircle className="mx-auto h-12 w-12 text-green-500" />
              <p className="text-sm text-muted-foreground">{t("email.resetSent")}</p>
              <Button variant="outline" className="w-full" onClick={() => { setForgotStep(null); setError(""); }}>
                {t("email.backToEmail")}
              </Button>
            </div>
          ) : (
            <form onSubmit={handleForgot} className="space-y-4">
              <p className="text-sm text-muted-foreground">{t("email.forgotPassword")}</p>
              <div className="space-y-1">
                <Label>{t("email.emailLabel")}</Label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
              </div>
              <ErrorBox msg={error} />
              <Button type="submit" className="w-full" disabled={submitting}>{submitting ? t("email.loading") : t("email.sendReset")}</Button>
              <button type="button" className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors" onClick={() => { setForgotStep(null); setError(""); }}>
                {t("email.backToEmail")}
              </button>
            </form>
          )
        ) : isEmailMode && activeTab === "login" ? (
          /* ── Login form ─────────────────────────────────────────── */
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1">
              <Label>{t("email.emailLabel")}</Label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" autoComplete="email" />
            </div>
            <div className="space-y-1">
              <Label>{t("email.password")}</Label>
              <PasswordInput value={password} onChange={setPassword} show={showPw} onToggle={() => setShowPw((p) => !p)} t={t} />
            </div>
            <ErrorBox msg={error} />
            <Button type="submit" className="w-full" disabled={submitting}>{submitting ? t("email.loading") : t("email.signIn")}</Button>
            <div className="flex justify-between text-xs text-muted-foreground">
              <button type="button" className="hover:text-foreground transition-colors" onClick={() => { setForgotStep("form"); setError(""); }}>{t("email.forgotPassword")}</button>
              <button type="button" className="hover:text-foreground transition-colors" onClick={() => { setActiveTab("register"); setRegStep("email"); setError(""); }}>{t("email.noAccount")}</button>
            </div>
          </form>
        ) : isEmailMode && activeTab === "register" && regStep === "email" ? (
          /* ── Register step 1: email ─────────────────────────────── */
          <form onSubmit={handleSendCode} className="space-y-4">
            <div className="space-y-1">
              <Label>{t("email.emailLabel")}</Label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" autoComplete="email" />
            </div>
            <ErrorBox msg={error} />
            <Button type="submit" className="w-full" disabled={submitting}>{submitting ? t("email.loading") : t("email.sendCode")}</Button>
            <div className="text-center text-xs text-muted-foreground">
              <button type="button" className="hover:text-foreground transition-colors" onClick={() => { setActiveTab("login"); setError(""); }}>{t("email.alreadyHaveAccount")}</button>
            </div>
          </form>
        ) : isEmailMode && activeTab === "register" && regStep === "verify" ? (
          /* ── Register step 2: verify + profile ──────────────────── */
          <form onSubmit={handleVerify} className="space-y-4">
            {devCode ? (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-center space-y-1">
                <p className="text-xs text-amber-400 font-medium">⚠️ Email не надіслано — RESEND_API_KEY не налаштований</p>
                <p className="text-xs text-muted-foreground">Ваш код підтвердження (тільки для тестування):</p>
                <p className="text-2xl font-mono font-bold tracking-widest text-amber-400">{devCode}</p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground text-center">{t("email.codeHint")}</p>
            )}
            <div className="space-y-1">
              <Label>{t("email.codeLabel")}</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("email.codePlaceholder")} required maxLength={6} inputMode="numeric" />
            </div>
            <div className="space-y-1">
              <Label>{t("email.displayName")}</Label>
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required placeholder="Your Name" />
            </div>
            <div className="space-y-1">
              <Label>{t("email.username")}</Label>
              <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@handle" />
            </div>
            <div className="space-y-1">
              <Label>{t("email.age")}</Label>
              <Input type="number" min={13} max={120} value={age} onChange={(e) => setAge(e.target.value)} placeholder="18" inputMode="numeric" />
            </div>
            <div className="space-y-1">
              <Label>{t("email.password")}</Label>
              <PasswordInput value={password} onChange={setPassword} show={showPw} onToggle={() => setShowPw((p) => !p)} t={t} />
            </div>
            <div className="space-y-1">
              <Label>{t("email.confirmPassword")}</Label>
              <Input type={showPw ? "text" : "password"} value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} required placeholder={t("email.confirmPassword")} />
            </div>
            <ErrorBox msg={error} />
            <Button type="submit" className="w-full" disabled={submitting}>{submitting ? t("email.loading") : t("email.verify")}</Button>
            <button type="button" className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors" onClick={() => { setRegStep("email"); setError(""); }}>
              {t("email.backToEmail")}
            </button>
          </form>
        ) : null}

        {/* Telegram hint in both mode */}
        {hasBothModes && restartNeeded && (
          <p className="text-xs text-center text-muted-foreground">{t("email.tgHint")}</p>
        )}
      </div>
    </div>
  );
}

function SplashScreen({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col items-center justify-center p-6 overflow-hidden bg-background text-foreground">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 h-[400px] w-[400px] rounded-full bg-primary/20 blur-[120px]" />
      </div>
      <div className="relative z-10 w-full max-w-sm flex flex-col items-center text-center gap-6 animate-in fade-in zoom-in duration-500">
        {children}
      </div>
    </div>
  );
}

function PasswordInput({
  value,
  onChange,
  show,
  onToggle,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  onToggle: () => void;
  t: (key: string) => string;
}) {
  return (
    <div className="relative">
      <Input
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        minLength={8}
        placeholder={t("email.passwordMin")}
        autoComplete="new-password"
      />
      <button
        type="button"
        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
        onClick={onToggle}
      >
        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

function ErrorBox({ msg }: { msg: string }) {
  if (!msg) return null;
  return (
    <div className="flex items-center gap-2 p-3 rounded-xl bg-destructive/10 text-destructive text-sm">
      <AlertCircle className="w-4 h-4 shrink-0" />
      <span>{msg}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// NEW: Telegram-ID OTP flow
// User types their numeric Telegram ID → bot sends code → code verified →
// new users fill profile, returning users get session immediately.
// ---------------------------------------------------------------------------
type TgIdStep = "id" | "code" | "profile";

function TelegramIdFlow({ qc }: { qc: ReturnType<typeof useQueryClient> }) {
  const [step, setStep] = useState<TgIdStep>("id");
  const [telegramId, setTelegramId] = useState("");
  const [code, setCode] = useState("");
  const [firstName, setFirstName] = useState("");
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [botLink, setBotLink] = useState("");

  function invalidate() { void qc.invalidateQueries({ queryKey: getGetUserSessionQueryKey() }); }

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setBotLink("");
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase()}/auth/tg-id/send-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telegramId: parseInt(telegramId, 10) }),
        credentials: "include",
      });
      const data = await res.json() as { ok?: boolean; code?: string; error?: string; botLink?: string };
      if (!res.ok) {
        setError(data.error ?? "Помилка. Спробуйте ще раз.");
        if (data.code === "not_started" && data.botLink) setBotLink(data.botLink);
        return;
      }
      setStep("code");
    } catch { setError("Помилка мережі. Спробуйте ще раз."); }
    finally { setSubmitting(false); }
  }

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase()}/auth/tg-id/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telegramId: parseInt(telegramId, 10), code: code.trim() }),
        credentials: "include",
      });
      const data = await res.json() as { authenticated?: boolean; needsProfile?: boolean; code?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Помилка перевірки.");
        return;
      }
      if (data.authenticated) { invalidate(); }
      else if (data.needsProfile) { setStep("profile"); }
    } catch { setError("Помилка мережі. Спробуйте ще раз."); }
    finally { setSubmitting(false); }
  }

  async function handleCompleteProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!firstName.trim()) { setError("Введіть своє ім'я."); return; }
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase()}/auth/tg-id/complete-profile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          telegramId: parseInt(telegramId, 10),
          code: code.trim(),
          firstName: firstName.trim(),
          username: username.trim().replace(/^@/, "") || undefined,
        }),
        credentials: "include",
      });
      const data = await res.json() as { authenticated?: boolean; code?: string; error?: string };
      if (!res.ok) { setError(data.error ?? "Помилка реєстрації."); return; }
      invalidate();
    } catch { setError("Помилка мережі. Спробуйте ще раз."); }
    finally { setSubmitting(false); }
  }

  if (step === "id") {
    return (
      <div className="space-y-4">
        <form onSubmit={handleSendCode} className="space-y-4">
          <div className="space-y-1">
            <Label>Telegram ID</Label>
            <Input
              type="text"
              inputMode="numeric"
              value={telegramId}
              onChange={e => { setTelegramId(e.target.value.replace(/\D/g, "")); setBotLink(""); setError(""); }}
              placeholder="123456789"
              required
              autoFocus
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Не знаєш свій ID?{" "}
            <a href="https://t.me/userinfobot" target="_blank" rel="noopener noreferrer" className="underline text-primary">
              Напиши @userinfobot у Telegram
            </a>{" "}
            і скопіюй число.
          </p>
          {error && (
            <div className="space-y-2">
              <ErrorBox msg={error} />
              {botLink && (
                <Button type="button" variant="outline" className="w-full gap-2" onClick={() => window.open(botLink, "_blank")}>
                  <Send className="w-4 h-4" /> Запустити бота
                </Button>
              )}
            </div>
          )}
          <Button type="submit" className="w-full" disabled={submitting || telegramId.length < 5}>
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Надіслати код →"}
          </Button>
        </form>
      </div>
    );
  }

  if (step === "code") {
    return (
      <form onSubmit={handleVerifyCode} className="space-y-4">
        <div className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-center space-y-1">
          <p className="text-sm font-medium">✅ Код надіслано!</p>
          <p className="text-xs text-muted-foreground">Перевір Telegram — бот щойно надіслав тобі 6-значний код.</p>
        </div>
        <div className="space-y-1">
          <Label>6-значний код</Label>
          <Input
            value={code}
            onChange={e => { setCode(e.target.value.replace(/\D/g, "")); setError(""); }}
            placeholder="123456"
            maxLength={6}
            inputMode="numeric"
            className="text-center text-xl font-mono tracking-widest"
            autoFocus
            required
          />
        </div>
        {error && <ErrorBox msg={error} />}
        <Button type="submit" className="w-full" disabled={submitting || code.length < 6}>
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Підтвердити →"}
        </Button>
        <button type="button" className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors" onClick={() => { setStep("id"); setCode(""); setError(""); }}>
          ← Інший ID / Надіслати ще раз
        </button>
      </form>
    );
  }

  // step === "profile"
  return (
    <form onSubmit={handleCompleteProfile} className="space-y-4">
      <div className="text-center space-y-1">
        <p className="text-sm font-medium">👋 Ласкаво просимо до PikaDrop!</p>
        <p className="text-xs text-muted-foreground">Заповни профіль для завершення реєстрації.</p>
      </div>
      <div className="space-y-1">
        <Label>Ім'я <span className="text-destructive">*</span></Label>
        <Input value={firstName} onChange={e => setFirstName(e.target.value)} placeholder="Твоє ім'я" required autoFocus />
      </div>
      <div className="space-y-1">
        <Label>Нікнейм (необов'язково)</Label>
        <Input value={username} onChange={e => setUsername(e.target.value)} placeholder="@handle" />
      </div>
      {error && <ErrorBox msg={error} />}
      <Button type="submit" className="w-full" disabled={submitting || !firstName.trim()}>
        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Завершити реєстрацію →"}
      </Button>
    </form>
  );
}

/**
 * Telegram login via bot code.
 * 1. Frontend requests a token → gets a deep link to the bot.
 * 2. User opens the link → bot sends them a 6-digit code via Telegram message.
 * 3. User types the code here → POST /auth/bot-otp/verify → session created.
 */
function TelegramBotOTPFlow({
  qc,
  restartNeeded,
  t,
}: {
  qc: ReturnType<typeof useQueryClient>;
  restartNeeded: boolean;
  t: (key: string) => string;
}) {
  const [token, setToken] = useState("");
  const [botLink, setBotLink] = useState("");
  const [polling, setPolling] = useState(false);
  const [codeRequired, setCodeRequired] = useState(false);
  const [code, setCode] = useState("");
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const requestOTP = async () => {
    setError("");
    setExpired(false);
    setPolling(false);
    setCodeRequired(false);
    setCode("");
    try {
      const res = await fetch(`${apiBase()}/auth/bot-otp/request`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Request failed");
      const data = await res.json() as { token?: string; botLink?: string };
      setToken(data.token ?? "");
      setBotLink(data.botLink ?? "");
      if (data.botLink) {
        setPolling(true);
      } else {
        setError("Спочатку налаштуйте бота в Constructor → ⚙️ Платформа");
      }
    } catch {
      setError("Помилка запиту. Спробуйте ще раз.");
    }
  };

  // Auto-request on mount
  useEffect(() => { void requestOTP(); }, []);

  // Poll until the user opens the bot (pending → coded)
  useEffect(() => {
    if (!polling || !token || codeRequired) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`${apiBase()}/auth/bot-otp/poll?token=${token}`, { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json() as { ready?: boolean; expired?: boolean; codeRequired?: boolean };
        if (data.codeRequired) { setPolling(false); setCodeRequired(true); }
        else if (data.expired) { setPolling(false); setExpired(true); }
      } catch { /* silently retry */ }
    }, 2000);
    return () => clearInterval(interval);
  }, [polling, token, codeRequired]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !token) return;
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase()}/auth/bot-otp/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, code: code.trim() }),
        credentials: "include",
      });
      const data = await res.json() as { code?: string };
      if (!res.ok) {
        if (data.code === "expired") { setError("Код прострочений."); setCodeRequired(false); setExpired(true); }
        else if (data.code === "wrong_code") setError("Невірний код — перевірте повідомлення від бота.");
        else setError("Помилка перевірки.");
        return;
      }
      void qc.invalidateQueries({ queryKey: getGetUserSessionQueryKey() });
    } catch {
      setError("Помилка мережі. Спробуйте ще раз.");
    } finally {
      setSubmitting(false);
    }
  };

  // Only show the restart prompt when the user actually opened us inside the
  // Telegram Mini App and initData is missing (Telegram bug / cold start).
  // In a regular browser window.Telegram is undefined, so we never show it.
  const isInsideTelegramMiniApp =
    typeof window !== "undefined" && !!window.Telegram?.WebApp;
  if (restartNeeded && isInsideTelegramMiniApp) {
    return (
      <div className="space-y-4 text-center">
        <p className="text-sm text-muted-foreground">{t("login.restartMessage")}</p>
        <Button variant="outline" className="w-full gap-2" onClick={() => window.location.reload()}>
          <RefreshCw className="w-4 h-4" /> {t("login.restartButton")}
        </Button>
      </div>
    );
  }

  if (error && !botLink) {
    return <div className="space-y-4"><ErrorBox msg={error} /></div>;
  }

  if (expired) {
    return (
      <div className="space-y-4 text-center">
        <p className="text-sm text-muted-foreground">Час вийшов. Спробуйте ще раз.</p>
        <Button variant="outline" className="w-full gap-2" onClick={requestOTP}>
          <RefreshCw className="w-4 h-4" /> Оновити
        </Button>
      </div>
    );
  }

  if (!botLink) {
    return <div className="flex items-center justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-4">
      {/* Step 1: open the bot to receive the code */}
      <Button
        variant={codeRequired ? "outline" : "default"}
        className="w-full gap-2"
        onClick={() => window.open(botLink, "_blank")}
      >
        <Send className="w-4 h-4" />
        {codeRequired ? "Відкрити бота ще раз" : "Відкрити @бот → отримати код"}
      </Button>

      {/* While waiting for user to open the bot */}
      {polling && !codeRequired && (
        <div className="flex items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          <p className="text-sm">Чекаємо, поки ви відкриєте бота…</p>
        </div>
      )}

      {/* Step 2: enter the code the bot sent */}
      {codeRequired && (
        <form onSubmit={handleVerify} className="space-y-3">
          <p className="text-sm text-muted-foreground text-center">
            ✅ Бот надіслав вам код. Введіть його нижче:
          </p>
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="123456"
            maxLength={6}
            inputMode="numeric"
            className="text-center text-xl font-mono tracking-widest"
            autoFocus
            required
          />
          {error && <ErrorBox msg={error} />}
          <Button type="submit" className="w-full" disabled={submitting || code.trim().length < 6}>
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Підтвердити"}
          </Button>
        </form>
      )}

      {error && codeRequired === false && botLink && <ErrorBox msg={error} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Telegram Login Widget (web OAuth via official widget.telegram.org script)
// ---------------------------------------------------------------------------

// Extend window to hold the global callback Telegram's widget script expects.
declare global {
  interface Window {
    onTelegramWidgetAuth?: (user: Record<string, string>) => void;
  }
}

/**
 * Renders the official Telegram Login Widget button.
 * On successful auth, POSTs the widget payload to /auth/telegram-web for
 * HMAC verification and session creation.
 */
function TelegramWidgetLogin({ onSuccess }: { onSuccess: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [botUsername, setBotUsername] = useState<string | null | undefined>(undefined); // undefined = loading
  const [error, setError] = useState("");
  const [scriptFailed, setScriptFailed] = useState(false);

  // Fetch the bot username from the public platform-info endpoint.
  useEffect(() => {
    fetch(`${apiBase()}/platform-info`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        const u = (d as Record<string, string | null>).telegram_bot_username;
        setBotUsername(u ?? null);
      })
      .catch(() => {
        setBotUsername(null);
      });
  }, []);

  // Once we have a username, inject the widget script into the container div.
  useEffect(() => {
    if (!botUsername || !containerRef.current) return;

    // Register the global callback that Telegram's script will invoke.
    window.onTelegramWidgetAuth = async (user: Record<string, string>) => {
      setError("");
      try {
        const res = await fetch(`${apiBase()}/auth/telegram-web`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(user),
          credentials: "include",
        });
        if (res.ok) {
          onSuccess();
        } else {
          const data = await res.json().catch(() => ({}));
          const msg = (data as { error?: string }).error ?? "Помилка авторизації";
          setError(msg);
        }
      } catch {
        setError("Помилка мережі. Спробуйте ще раз.");
      }
    };

    // Build and inject the widget <script> tag.
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.setAttribute("data-telegram-login", botUsername);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-onauth", "onTelegramWidgetAuth(user)");
    script.setAttribute("data-request-access", "write");
    script.async = true;
    script.onerror = () => setScriptFailed(true);
    containerRef.current.appendChild(script);

    return () => {
      // Clean up: remove the script and the global callback on unmount.
      if (containerRef.current) containerRef.current.innerHTML = "";
      delete window.onTelegramWidgetAuth;
    };
  }, [botUsername, onSuccess]);

  if (botUsername === undefined) {
    // Still loading platform-info.
    return (
      <div className="flex items-center justify-center py-6">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!botUsername) {
    return (
      <div className="rounded-xl border border-border/50 bg-card/40 px-4 py-4 space-y-2 text-center">
        <p className="text-sm text-muted-foreground">
          Telegram-вхід ще не налаштований.
        </p>
        <p className="text-xs text-muted-foreground">
          Власник магазину має вказати username бота в Constructor → Платформа.
        </p>
      </div>
    );
  }

  if (scriptFailed) {
    return (
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-4 space-y-2">
        <p className="text-sm font-semibold text-amber-300">⚠️ Виджет Telegram не завантажився</p>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Telegram Login Widget вимагає авторизованого домену. Власник магазину має:
        </p>
        <ol className="text-xs text-muted-foreground space-y-1 list-none">
          <li>1. Відкрити <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" className="text-primary underline">@BotFather</a></li>
          <li>2. Надіслати <span className="font-mono text-amber-300">/setdomain</span></li>
          <li>3. Обрати бота і вказати URL цього сайту</li>
        </ol>
        <p className="text-xs text-muted-foreground">
          Після цього оновіть сторінку.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && <ErrorBox msg={error} />}
      <div
        ref={containerRef}
        className="flex justify-center items-center min-h-[48px]"
      />
    </div>
  );
}
