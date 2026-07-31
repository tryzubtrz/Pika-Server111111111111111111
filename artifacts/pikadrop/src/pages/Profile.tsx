import { useState, useRef, useCallback, useEffect } from "react";
import { Link } from "wouter";
import {
  User,
  Bell,
  BellOff,
  ChevronRight,
  Wallet,
  Package,
  CheckCircle2,
  Clock,
  XCircle,
  Shield,
  KeyRound,
  LinkIcon,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Briefcase,
  Paperclip,
  X,
  CheckCircle,
  Gift,
  Lock,
  TrendingUp,
  Calendar,
  Download,
  Smartphone,
} from "lucide-react";
import {
  useListMyPurchases,
  useUpdateMyNotifications,
  useGetMyWallet,
  useChangeMyPassword,
  useRelinkMyTelegram,
  useGetMyJobApplication,
  useSubmitJobApplication,
  useRequestUploadUrl,
  useListMyGifts,
  useAcknowledgeGift,
  getListMyGiftsQueryKey,
  useChangeMyEmail,
  useConfirmMyEmailChange,
  type Purchase,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useI18n } from "../lib/i18n";
import { useTelegramAuthContext } from "../lib/TelegramAuthContext";
import { formatPrice } from "../lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";

const LANGUAGES = [
  { code: "en", flag: "🇬🇧", name: "EN" },
  { code: "uk", flag: "🇺🇦", name: "UA" },
  { code: "ru", flag: "🇷🇺", name: "RU" },
  { code: "es", flag: "🇪🇸", name: "ES" },
  { code: "fr", flag: "🇫🇷", name: "FR" },
  { code: "pl", flag: "🇵🇱", name: "PL" },
  { code: "zh", flag: "🇨🇳", name: "ZH" },
  { code: "hi", flag: "🇮🇳", name: "HI" },
] as const;

function StatusBadge({ status }: { status: Purchase["status"] }) {
  const { t } = useI18n();
  if (status === "paid") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full">
        <CheckCircle2 className="w-3 h-3" />
        {t("purchases.paid")}
      </span>
    );
  }
  if (status === "expired") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-red-400 bg-red-400/10 px-2 py-0.5 rounded-full">
        <XCircle className="w-3 h-3" />
        {t("purchases.expired")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded-full">
      <Clock className="w-3 h-3" />
      {t("purchases.awaiting")}
    </span>
  );
}

function PasswordInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="pr-9 text-sm h-9"
        autoComplete="new-password"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        tabIndex={-1}
      >
        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

const ALLOWED_FILE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
const MAX_SIZE = 10 * 1024 * 1024;

function WorkWithUsSection() {
  const { t } = useI18n();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null);
  const [attachmentType, setAttachmentType] = useState<"image" | "file" | null>(null);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const { data: existing, isError: noExisting, isLoading: checkingExisting } = useGetMyJobApplication();
  const submitApp = useSubmitJobApplication();
  const requestUpload = useRequestUploadUrl();

  const hasExistingApp = !noExisting && !checkingExisting && !!existing;

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!e.target.files) return;
      e.target.value = "";
      if (!file) return;

      if (!ALLOWED_FILE_TYPES.includes(file.type)) {
        toast({ description: t("inbox.fileTypeError"), variant: "destructive" });
        return;
      }
      if (file.size > MAX_SIZE) {
        toast({ description: t("inbox.fileSizeError"), variant: "destructive" });
        return;
      }

      setUploading(true);
      try {
        const result = await new Promise<{ uploadURL: string; objectPath: string }>(
          (resolve, reject) => {
            requestUpload.mutate(
              { data: { name: file.name, size: file.size, contentType: file.type, prefix: "applications/" } },
              {
                onSuccess: (data) => resolve(data as { uploadURL: string; objectPath: string }),
                onError: reject,
              },
            );
          },
        );
        const uploadRes = await fetch(result.uploadURL, {
          method: "PUT",
          body: file,
          headers: { "Content-Type": file.type },
        });
        if (!uploadRes.ok) throw new Error("Upload failed");
        setAttachmentUrl(result.objectPath);
        setAttachmentType(ALLOWED_IMAGE_TYPES.includes(file.type) ? "image" : "file");
        setAttachmentName(file.name);
      } catch {
        toast({ description: t("inbox.uploadError"), variant: "destructive" });
      } finally {
        setUploading(false);
      }
    },
    [requestUpload, toast, t],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 20) {
      toast({ description: t("workWithUs.minLength"), variant: "destructive" });
      return;
    }

    submitApp.mutate(
      {
        data: {
          body: text.trim(),
          attachmentUrl: attachmentUrl ?? undefined,
          attachmentType: attachmentType ?? undefined,
        },
      },
      {
        onSuccess: () => {
          setSubmitted(true);
        },
        onError: () => {
          toast({ description: t("workWithUs.error"), variant: "destructive" });
        },
      },
    );
  };

  return (
    <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-3 p-4"
      >
        <div className="flex items-center gap-3">
          <Briefcase className="w-5 h-5 text-primary shrink-0" />
          <p className="font-medium text-sm">{t("workWithUs.title")}</p>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-border/50 p-4 space-y-3">
          {hasExistingApp || submitted ? (
            <div className="flex flex-col items-center gap-3 py-2">
              <CheckCircle className="w-8 h-8 text-emerald-400" />
              <p className="font-semibold text-sm text-center">
                {submitted ? t("workWithUs.success") : t("workWithUs.alreadyApplied")}
              </p>
              <p className="text-xs text-muted-foreground text-center leading-relaxed">
                {submitted ? t("workWithUs.successDetail") : t("workWithUs.alreadyAppliedDetail")}
              </p>
              <Link href="/inbox">
                <Button variant="outline" size="sm">
                  {t("workWithUs.viewThread")}
                </Button>
              </Link>
            </div>
          ) : (
            <>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t("workWithUs.subtitle")}
              </p>
              <form onSubmit={handleSubmit} className="space-y-3">
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t("workWithUs.placeholder")}
                  rows={5}
                  className="w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
                />
                {attachmentUrl ? (
                  <div className="flex items-center gap-2 bg-primary/10 rounded-lg px-3 py-2">
                    <Paperclip className="w-4 h-4 text-primary shrink-0" />
                    <p className="text-xs text-primary flex-1 truncate">{attachmentName}</p>
                    <button
                      type="button"
                      onClick={() => { setAttachmentUrl(null); setAttachmentType(null); setAttachmentName(null); }}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="flex items-center gap-2 text-xs text-muted-foreground hover:text-primary transition-colors disabled:opacity-40"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    {uploading ? "Uploading…" : t("workWithUs.attachResume")}
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_FILE_TYPES.join(",")}
                  className="hidden"
                  onChange={handleFileChange}
                />
                <Button
                  type="submit"
                  className="w-full"
                  size="sm"
                  disabled={submitApp.isPending || !text.trim()}
                >
                  {submitApp.isPending ? t("workWithUs.submitting") : t("workWithUs.submit")}
                </Button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function SecuritySection() {
  const { t } = useI18n();
  const { toast } = useToast();
  const { user } = useTelegramAuthContext();
  const changePassword = useChangeMyPassword();
  const relinkTelegram = useRelinkMyTelegram();
  const changeEmail = useChangeMyEmail();
  const confirmEmailChange = useConfirmMyEmailChange();

  const isEmailUser = user?.authType === "email";

  const [expanded, setExpanded] = useState(false);

  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwError, setPwError] = useState("");

  // Change-email state
  const [emailChangePw, setEmailChangePw] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [emailChangeError, setEmailChangeError] = useState("");
  const [emailChangeStep, setEmailChangeStep] = useState<"form" | "code">("form");
  const [emailCode, setEmailCode] = useState("");

  const [relinkId, setRelinkId] = useState("");
  const [relinkPw, setRelinkPw] = useState("");
  const [relinkError, setRelinkError] = useState("");
  const [relinkConfirm, setRelinkConfirm] = useState(false);

  const handleRequestEmailChange = (e: React.FormEvent) => {
    e.preventDefault();
    setEmailChangeError("");

    if (!newEmail.trim() || !newEmail.includes("@")) {
      setEmailChangeError(t("security.newEmailLabel") + " is required");
      return;
    }
    if (!emailChangePw) {
      setEmailChangeError(t("security.emailChangeWrongPassword"));
      return;
    }

    changeEmail.mutate(
      { data: { newEmail: newEmail.trim(), password: emailChangePw } },
      {
        onSuccess: () => {
          setEmailChangeStep("code");
          toast({ description: t("security.emailChangeSent") });
        },
        onError: (err: unknown) => {
          const code = (err as { data?: { code?: string } })?.data?.code;
          if (code === "same_email") setEmailChangeError(t("security.emailChangeSameEmail"));
          else if (code === "email_taken") setEmailChangeError(t("security.emailChangeTaken"));
          else if (code === "wrong_password") setEmailChangeError(t("security.emailChangeWrongPassword"));
          else if (code === "rate_limited") setEmailChangeError(t("email.rateLimited").replace("{n}", "10"));
          else setEmailChangeError(t("security.emailChangeError"));
        },
      },
    );
  };

  const handleConfirmEmailChange = (e: React.FormEvent) => {
    e.preventDefault();
    setEmailChangeError("");

    confirmEmailChange.mutate(
      { data: { code: emailCode.trim() } },
      {
        onSuccess: () => {
          toast({ description: t("security.emailChangeSuccess") });
          setEmailChangeStep("form");
          setNewEmail("");
          setEmailChangePw("");
          setEmailCode("");
        },
        onError: (err: unknown) => {
          const code = (err as { data?: { code?: string } })?.data?.code;
          if (code === "wrong_code") setEmailChangeError(t("security.emailChangeWrongCode"));
          else if (code === "expired") setEmailChangeError(t("security.emailChangeExpired"));
          else if (code === "no_pending") setEmailChangeError(t("security.emailChangeNoPending"));
          else if (code === "email_taken") setEmailChangeError(t("security.emailChangeTaken"));
          else setEmailChangeError(t("security.emailChangeError"));
        },
      },
    );
  };

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setPwError("");

    if (newPw.length < 8) {
      setPwError(t("security.passwordTooShort"));
      return;
    }
    if (newPw !== confirmPw) {
      setPwError(t("security.passwordMismatch"));
      return;
    }

    changePassword.mutate(
      { data: { oldPassword: oldPw || undefined, newPassword: newPw } },
      {
        onSuccess: () => {
          setOldPw(""); setNewPw(""); setConfirmPw("");
          toast({ description: t("security.passwordSaved") });
        },
        onError: (err: unknown) => {
          const code = (err as { data?: { code?: string } })?.data?.code;
          if (code === "weak_password") setPwError(t("security.passwordTooShort"));
          else if (code === "old_password_required" || code === "wrong_old_password") setPwError(t("security.wrongPassword"));
          else setPwError(t("security.passwordError"));
        },
      },
    );
  };

  const handleRelink = (e: React.FormEvent) => {
    e.preventDefault();
    setRelinkError("");

    const idNum = parseInt(relinkId.trim(), 10);
    if (isNaN(idNum) || idNum <= 0) {
      setRelinkError(t("security.invalidTelegramId"));
      return;
    }

    if (!relinkConfirm) {
      setRelinkConfirm(true);
      return;
    }

    relinkTelegram.mutate(
      { data: { newTelegramId: idNum, password: relinkPw || undefined } },
      {
        onSuccess: () => {
          toast({ description: t("security.relinkSuccess") });
          setRelinkId(""); setRelinkPw(""); setRelinkConfirm(false);
        },
        onError: (err: unknown) => {
          const code = (err as { data?: { code?: string } })?.data?.code;
          if (code === "already_linked") setRelinkError(t("security.alreadyLinked"));
          else if (code === "wrong_password") setRelinkError(t("security.wrongPassword"));
          else if (code === "same_id") setRelinkError(t("security.sameId"));
          else setRelinkError(t("security.relinkError"));
          setRelinkConfirm(false);
        },
      },
    );
  };

  return (
    <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-3 p-4"
      >
        <div className="flex items-center gap-3">
          <Shield className="w-5 h-5 text-primary shrink-0" />
          <p className="font-medium text-sm">{t("security.title")}</p>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-border/50 divide-y divide-border/30">
          {/* Change password */}
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
              <KeyRound className="w-3.5 h-3.5" />
              {t("security.changePassword")}
            </div>
            <form onSubmit={handleChangePassword} className="space-y-2">
              <PasswordInput
                value={oldPw}
                onChange={setOldPw}
                placeholder={t("security.currentPassword")}
              />
              <p className="text-[10px] text-muted-foreground">{t("security.currentPasswordHint")}</p>
              <PasswordInput
                value={newPw}
                onChange={setNewPw}
                placeholder={t("security.newPassword")}
              />
              <PasswordInput
                value={confirmPw}
                onChange={setConfirmPw}
                placeholder={t("security.confirmPassword")}
              />
              {pwError && (
                <p className="text-xs text-destructive">{pwError}</p>
              )}
              <Button
                type="submit"
                size="sm"
                className="w-full"
                disabled={changePassword.isPending || !newPw}
              >
                {t("security.savePassword")}
              </Button>
            </form>
          </div>

          {/* Change email — email users only */}
          {isEmailUser && (
            <div className="p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                <KeyRound className="w-3.5 h-3.5" />
                {t("security.changeEmail")}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t("security.changeEmailDescription")}
              </p>

              {emailChangeStep === "form" ? (
                <form onSubmit={handleRequestEmailChange} className="space-y-2">
                  <Input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder={t("security.newEmailPlaceholder")}
                    className="text-sm h-9"
                    autoComplete="email"
                  />
                  <PasswordInput
                    value={emailChangePw}
                    onChange={setEmailChangePw}
                    placeholder={t("security.currentPassword")}
                  />
                  {emailChangeError && (
                    <p className="text-xs text-destructive">{emailChangeError}</p>
                  )}
                  <Button
                    type="submit"
                    size="sm"
                    className="w-full"
                    disabled={changeEmail.isPending || !newEmail.trim() || !emailChangePw}
                  >
                    {t("security.sendEmailCode")}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleConfirmEmailChange} className="space-y-2">
                  <p className="text-xs text-emerald-400 font-medium border border-emerald-400/30 rounded-lg px-3 py-2 bg-emerald-400/5">
                    ✉️ {t("security.emailChangeSent")}
                  </p>
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={emailCode}
                    onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder={t("security.emailCodePlaceholder")}
                    className="text-sm h-9 font-mono tracking-widest text-center"
                    maxLength={6}
                    autoComplete="one-time-code"
                  />
                  {emailChangeError && (
                    <p className="text-xs text-destructive">{emailChangeError}</p>
                  )}
                  <Button
                    type="submit"
                    size="sm"
                    className="w-full"
                    disabled={confirmEmailChange.isPending || emailCode.length !== 6}
                  >
                    {t("security.confirmEmailChange")}
                  </Button>
                  <button
                    type="button"
                    className="w-full text-xs text-muted-foreground hover:text-foreground py-1"
                    onClick={() => { setEmailChangeStep("form"); setEmailChangeError(""); setEmailCode(""); }}
                  >
                    ← {t("email.backToEmail")}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Relink Telegram */}
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
              <LinkIcon className="w-3.5 h-3.5" />
              {t("security.relinkTelegram")}
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("security.relinkDescription")}
            </p>
            <form onSubmit={handleRelink} className="space-y-2">
              <Input
                type="number"
                value={relinkId}
                onChange={(e) => { setRelinkId(e.target.value); setRelinkConfirm(false); }}
                placeholder={t("security.newTelegramId")}
                className="text-sm h-9 font-mono"
              />
              <PasswordInput
                value={relinkPw}
                onChange={setRelinkPw}
                placeholder={t("security.passwordForRelink")}
              />
              {relinkError && (
                <p className="text-xs text-destructive">{relinkError}</p>
              )}
              {relinkConfirm && (
                <p className="text-xs text-amber-500 font-medium border border-amber-500/30 rounded-lg px-3 py-2 bg-amber-500/5">
                  ⚠️ {t("security.relinkConfirmWarning")}
                </p>
              )}
              <Button
                type="submit"
                size="sm"
                variant={relinkConfirm ? "destructive" : "outline"}
                className="w-full"
                disabled={relinkTelegram.isPending || !relinkId}
              >
                {relinkConfirm ? t("security.relinkConfirmButton") : t("security.relinkButton")}
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function MyGiftsSection() {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: gifts, isLoading, refetch } = useListMyGifts();
  const acknowledge = useAcknowledgeGift();

  const [expanded, setExpanded] = useState(false);

  // Auto-expand when unacknowledged gifts are present so navigating from the
  // banner drops the buyer straight into an open gift list.
  useEffect(() => {
    if ((gifts?.filter((g) => !g.acknowledged).length ?? 0) > 0) {
      setExpanded(true);
    }
  }, [gifts]);

  const handleOpen = (giftId: number) => {
    acknowledge.mutate(
      { id: giftId },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getListMyGiftsQueryKey() });
          refetch();
          toast({ description: "Подарунок відкрито!" });
        },
        onError: () => {
          toast({ description: "Помилка відкриття подарунку", variant: "destructive" });
        },
      }
    );
  };

  const unacknowledgedCount = gifts?.filter((g) => !g.acknowledged).length ?? 0;

  return (
    <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-3 p-4"
      >
        <div className="flex items-center gap-3">
          <Gift className="w-5 h-5 text-primary shrink-0" />
          <div>
            <p className="font-medium text-sm">Мої подарунки</p>
            {unacknowledgedCount > 0 && (
              <p className="text-xs text-primary font-bold">{unacknowledgedCount} нових!</p>
            )}
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-border/50 p-4 space-y-3">
          {isLoading ? (
            <p className="text-xs text-muted-foreground text-center py-4">Завантаження…</p>
          ) : !gifts?.length ? (
            <div className="flex flex-col items-center gap-2 py-4">
              <Gift className="w-8 h-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">Немає подарунків</p>
            </div>
          ) : (
            gifts.map((gift) => (
              <div
                key={gift.id}
                className="rounded-xl bg-background border border-border/50 p-3 space-y-2"
              >
                <div className="flex items-center gap-2">
                  {gift.productImageUrl ? (
                    <img
                      src={gift.productImageUrl}
                      alt={gift.productTitle ?? ""}
                      className="w-10 h-10 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <Gift className="w-4 h-4 text-primary shrink-0" />
                  )}
                  <p className="font-semibold text-sm flex-1">
                    {gift.productTitle ?? `Товар #${gift.productId}`}
                  </p>
                  {gift.acknowledged ? (
                    <span className="text-[9px] font-black px-2 py-1 rounded bg-emerald-500/20 text-emerald-400">
                      ВІДКРИТО
                    </span>
                  ) : (
                    <span className="text-[9px] font-black px-2 py-1 rounded bg-amber-500/20 text-amber-400">
                      НОВИЙ
                    </span>
                  )}
                </div>
                {gift.message && (
                  <p className="text-xs text-muted-foreground italic">"{gift.message}"</p>
                )}
                <p className="text-[10px] text-muted-foreground font-mono">
                  {new Date(gift.createdAt).toLocaleDateString()}
                </p>
                {!gift.acknowledged && (
                  <Button
                    onClick={() => handleOpen(gift.id)}
                    disabled={acknowledge.isPending}
                    size="sm"
                    className="w-full"
                  >
                    Відкрити подарунок
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function PrivacyAndStatsSection() {
  const { user } = useTelegramAuthContext();
  const { data: wallet } = useGetMyWallet();
  const { data: purchases } = useListMyPurchases();

  const [expanded, setExpanded] = useState(false);

  const purchaseCount = purchases?.filter((p) => p.status === "paid").length ?? 0;
  const referralEarnings = wallet?.transactions
    .filter((t) => t.type === "referral")
    .reduce((sum, t) => sum + t.amountUsd, 0) ?? 0;

  const memberSince = "—"; // createdAt not available on TelegramUser type

  return (
    <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-3 p-4"
      >
        <div className="flex items-center gap-3">
          <Lock className="w-5 h-5 text-primary shrink-0" />
          <p className="font-medium text-sm">Приватність і статистика</p>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-border/50 divide-y divide-border/30">
          {/* Privacy Section */}
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
              <Shield className="w-3.5 h-3.5" />
              Приватність
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Налаштування приватності керуються через Конструктор адміністратором. Поточний
              стан модулів відображається тут автоматично.
            </p>
          </div>

          {/* Stats Section */}
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
              <TrendingUp className="w-3.5 h-3.5" />
              Статистика
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-background/50 p-3">
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-1">
                  Купівель
                </p>
                <p className="text-2xl font-display font-black text-primary">{purchaseCount}</p>
              </div>
              <div className="rounded-lg bg-background/50 p-3">
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-1">
                  Реферали
                </p>
                <p className="text-2xl font-display font-black text-emerald-400">
                  ${referralEarnings.toFixed(2)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Calendar className="w-3.5 h-3.5" />
              <span>Учасник з {memberSince}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Profile() {
  const { t, language, setLanguage } = useI18n();
  const { user } = useTelegramAuthContext();
  const { toast } = useToast();
  const { canInstall, isInstalled, prompt } = useInstallPrompt();

  const { data: wallet } = useGetMyWallet();
  const { data: purchases, isLoading: purchasesLoading } = useListMyPurchases();
  const updateNotif = useUpdateMyNotifications();

  const [notifEnabled, setNotifEnabled] = useState<boolean>(
    user?.notificationsEnabled ?? false,
  );

  const balance = wallet?.balanceUsd ?? 0;
  const recentPurchases = (purchases ?? []).slice(0, 3);

  const isTelegramWebApp = !!(
    typeof window !== "undefined" &&
    window.Telegram?.WebApp?.initData &&
    window.Telegram.WebApp.initData.length > 0
  );

  const handleNotifToggle = () => {
    const next = !notifEnabled;
    setNotifEnabled(next);
    updateNotif.mutate(
      { data: { enabled: next } },
      {
        onError: () => {
          setNotifEnabled(!next);
          toast({ description: t("profile.notifError"), variant: "destructive" });
        },
      },
    );
  };

  const isAndroid = /android/i.test(navigator.userAgent);
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

  const handleInstall = async () => {
    if (canInstall) {
      const accepted = await prompt();
      if (accepted) toast({ description: "✅ PikaDrop встановлено на головний екран!" });
      return;
    } else if (isIOS) {
      toast({
        title: "Встановлення на iPhone",
        description: 'Натисніть кнопку "Поділитися" → "На екран "Початок"" у Safari.',
        duration: 6000,
      });
    } else {
      toast({
        title: "Додати на головний екран",
        description: 'Відкрийте меню браузера (⋮) → "Додати на головний екран" або "Встановити програму".',
        duration: 6000,
      });
    }
  };

  return (
    <div className="flex-1 flex flex-col px-4 pt-6 pb-6 gap-5">
      {/* Header */}
      <h1 className="text-3xl font-display font-black tracking-tight text-primary">
        {t("profile.title")}
      </h1>

      {/* User card */}
      {user && (
        <div className="rounded-2xl bg-card border border-border/50 p-4 flex items-center gap-4">
          {user.photoUrl ? (
            <img
              src={user.photoUrl}
              alt=""
              className="w-16 h-16 rounded-full object-cover border-2 border-primary/30 shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
              <User className="w-8 h-8 text-primary" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="font-bold text-base truncate">
              {[user.firstName, user.lastName].filter(Boolean).join(" ") ||
                user.username ||
                t("nav.user")}
            </p>
            {user.username && (
              <p className="text-sm text-muted-foreground truncate">@{user.username}</p>
            )}
            <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
              ID: {user.telegramId}
            </p>
          </div>
        </div>
      )}

      {/* Install App */}
      {(canInstall || !isTelegramWebApp) && !isInstalled && (
        <div className="rounded-2xl bg-gradient-to-br from-primary/10 to-primary/5 border border-primary/20 p-4 space-y-2">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-primary/20 flex items-center justify-center shrink-0">
              <Smartphone className="w-6 h-6 text-primary" />
            </div>
            <div className="flex-1">
              <p className="font-bold text-sm">📱 Встановити PikaDrop</p>
              <p className="text-xs text-muted-foreground">
                Додайте застосунок на головний екран для швидкого доступу
              </p>
            </div>
          </div>
          <Button onClick={handleInstall} className="w-full gap-2" size="sm">
            <Download className="w-4 h-4" />
            {isIOS ? "Як встановити?" : "Встановити"}
          </Button>
        </div>
      )}

      {isInstalled && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/20 p-4 flex items-center gap-3">
          <CheckCircle className="w-6 h-6 text-emerald-400 shrink-0" />
          <div>
            <p className="font-bold text-sm text-emerald-400">✓ Додаток встановлено</p>
            <p className="text-xs text-muted-foreground">PikaDrop доступний з головного екрану</p>
          </div>
        </div>
      )}

      {/* Wallet balance */}
      <Link href="/wallet">
        <div className="rounded-2xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/30 p-4 flex items-center gap-3 active:scale-[0.99] transition-transform cursor-pointer">
          <Wallet className="w-6 h-6 text-primary shrink-0" />
          <div className="flex-1">
            <p className="text-[10px] uppercase tracking-widest text-primary/80 font-bold">
              {t("wallet.balance")}
            </p>
            <p className="text-2xl font-display font-black text-primary tabular-nums">
              ${balance.toFixed(2)}
            </p>
          </div>
          <ChevronRight className="w-5 h-5 text-primary/50" />
        </div>
      </Link>

      {/* Notifications */}
      <div className="rounded-2xl bg-card border border-border/50 p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {notifEnabled ? (
            <Bell className="w-5 h-5 text-primary shrink-0" />
          ) : (
            <BellOff className="w-5 h-5 text-muted-foreground shrink-0" />
          )}
          <div>
            <p className="font-medium text-sm">{t("profile.notifications")}</p>
            <p className="text-[11px] text-muted-foreground">
              {notifEnabled ? t("profile.notifOn") : t("profile.notifOff")}
            </p>
          </div>
        </div>
        <button
          onClick={handleNotifToggle}
          disabled={updateNotif.isPending}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none disabled:opacity-50 ${
            notifEnabled ? "bg-primary" : "bg-input"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-background shadow-lg ring-0 transition-transform ${
              notifEnabled ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      {/* Language */}
      <div className="rounded-2xl bg-card border border-border/50 p-4 space-y-3">
        <p className="font-medium text-sm">{t("profile.language")}</p>
        <div className="grid grid-cols-4 gap-2">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              onClick={() => setLanguage(l.code as never)}
              className={`h-10 rounded-xl border text-xs font-bold transition-colors flex items-center justify-center gap-1 ${
                language === l.code
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border/50 bg-background text-muted-foreground hover:border-primary/50"
              }`}
            >
              <span>{l.flag}</span>
              <span>{l.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Security */}
      <SecuritySection />

      {/* Work With Us */}
      <WorkWithUsSection />

      {/* My Gifts */}
      <MyGiftsSection />

      {/* Privacy & Stats */}
      <PrivacyAndStatsSection />

      {/* Recent Purchases */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="font-bold text-sm uppercase tracking-widest text-muted-foreground">
            {t("profile.recentPurchases")}
          </p>
          <Link href="/purchases">
            <span className="text-xs text-primary font-bold">{t("profile.viewAll")} →</span>
          </Link>
        </div>

        {purchasesLoading ? (
          <p className="text-muted-foreground font-mono text-sm py-4 text-center">
            {t("admin.loading")}
          </p>
        ) : recentPurchases.length === 0 ? (
          <div className="rounded-2xl bg-card border border-border/50 p-6 flex flex-col items-center gap-3">
            <Package className="w-8 h-8 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">{t("profile.noPurchases")}</p>
            <Link href="/catalog">
              <Button variant="outline" size="sm">
                {t("purchases.browse")}
              </Button>
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {recentPurchases.map((p) => (
              <Link
                key={p.id}
                href={`/product/${p.productId}`}
                className="rounded-xl bg-card border border-border/50 p-3 flex items-center gap-3 active:scale-[0.99] transition-transform"
              >
                <div className="flex-1 min-w-0 space-y-1">
                  <StatusBadge status={p.status} />
                  <p className="font-medium text-sm truncate">{p.productTitle}</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    {formatPrice(p.amount)} {p.currency} ·{" "}
                    {new Date(p.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground/50 shrink-0" />
              </Link>
            ))}
            <Link href="/purchases">
              <Button variant="outline" className="w-full h-10 mt-1">
                {t("profile.viewAll")}
              </Button>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
