import React, { useState } from "react";
import { useSearch, useLocation } from "wouter";
import { Lock, CheckCircle, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "../lib/i18n";

type Phase = "form" | "success" | "error";

export default function ResetPassword() {
  const { t } = useI18n();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const token = params.get("token") ?? "";
  const [, setLocation] = useLocation();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [phase, setPhase] = useState<Phase>("form");
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      setErrorMsg(t("email.passwordMin"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg(t("email.passwordMismatch"));
      return;
    }
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.code === "expired") setErrorMsg(t("email.resetExpired"));
        else if (data.code === "invalid_token") setErrorMsg(t("email.resetInvalid"));
        else setErrorMsg(t("email.genericError"));
        return;
      }
      setPhase("success");
    } catch {
      setErrorMsg(t("email.genericError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center p-6 bg-background text-foreground">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/40 bg-primary/10">
            {phase === "success" ? (
              <CheckCircle className="h-8 w-8 text-green-500" />
            ) : (
              <Lock className="h-8 w-8 text-primary" />
            )}
          </div>
          <h1 className="text-2xl font-black tracking-tight">
            {phase === "success" ? t("email.resetSuccess") : t("email.resetPassword")}
          </h1>
          {phase === "success" && (
            <p className="text-sm text-muted-foreground">{t("email.resetSuccessText")}</p>
          )}
        </div>

        {phase === "form" && !token && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-destructive/10 text-destructive text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{t("email.resetInvalid")}</span>
          </div>
        )}

        {phase === "form" && token && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>{t("email.newPassword")}</Label>
              <div className="relative">
                <Input
                  type={showPw ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={t("email.passwordMin")}
                  minLength={8}
                  required
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground"
                  onClick={() => setShowPw((p) => !p)}
                >
                  {showPw ? t("email.hide") : t("email.show")}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <Label>{t("email.confirmPassword")}</Label>
              <Input
                type={showPw ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t("email.confirmPassword")}
                required
              />
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-destructive/10 text-destructive text-sm">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? t("email.loading") : t("email.setPassword")}
            </Button>
          </form>
        )}

        {phase === "success" && (
          <Button className="w-full" onClick={() => setLocation("/catalog")}>
            {t("email.goToCatalog")}
          </Button>
        )}
      </div>
    </div>
  );
}
