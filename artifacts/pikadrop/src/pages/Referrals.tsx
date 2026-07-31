import { useState } from "react";
import { Gift, Copy, Check, Users, Sparkles, Share2 } from "lucide-react";
import { useGetMyReferral } from "@workspace/api-client-react";
import { useI18n } from "../lib/i18n";
import { Button } from "@/components/ui/button";

export default function Referrals() {
  const { t } = useI18n();
  const { data: info, isLoading, isError } = useGetMyReferral();
  const [copied, setCopied] = useState(false);

  const copyLink = async () => {
    if (!info?.link) return;
    try {
      await navigator.clipboard.writeText(info.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const shareLink = async () => {
    if (!info?.link) return;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t("app.title"), url: info.link });
        return;
      } catch {
        /* share cancelled */
      }
    }
    copyLink();
  };

  return (
    <div className="flex-1 flex flex-col px-4 pt-6">
      <h1 className="text-3xl font-display font-black tracking-tight text-primary mb-1">
        {t("referral.title")}
      </h1>
      <p className="text-sm text-muted-foreground mb-5">{t("referral.subtitle")}</p>

      {isLoading ? (
        <p className="text-muted-foreground font-mono text-sm py-8 text-center">
          {t("admin.loading")}
        </p>
      ) : isError || !info ? (
        <p className="text-muted-foreground font-mono text-sm py-8 text-center">
          {t("referral.noLink")}
        </p>
      ) : (
        <div className="flex flex-col gap-4 pb-6">
          <div className="rounded-2xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/30 p-5 text-center space-y-1">
            <Sparkles className="w-7 h-7 text-primary mx-auto mb-1" />
            <p className="text-4xl font-display font-black text-primary tabular-nums">
              ${info.totalEarnedUsd.toFixed(2)}
            </p>
            <p className="text-xs font-bold uppercase tracking-widest text-primary/80">
              {t("referral.earned")}
            </p>
            <p className="text-[11px] text-muted-foreground pt-1">
              {t("referral.earnedHint")}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-card border border-border/50 p-4 text-center">
              <Users className="w-5 h-5 text-muted-foreground mx-auto mb-1.5" />
              <p className="text-2xl font-black tabular-nums">{info.referralsCount}</p>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">
                {t("referral.friends")}
              </p>
            </div>
            <div className="rounded-2xl bg-card border border-border/50 p-4 text-center">
              <Gift className="w-5 h-5 text-muted-foreground mx-auto mb-1.5" />
              <p className="text-2xl font-black tabular-nums">{info.rewardPercent}%</p>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">
                {t("referral.rewardRate")}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-card border border-border/50 p-4 space-y-3">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">
              {t("referral.yourLink")}
            </p>
            {info.link ? (
              <>
                <p className="font-mono text-xs break-all text-foreground/90">{info.link}</p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1 gap-2"
                    onClick={copyLink}
                  >
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copied ? t("referral.copied") : t("referral.copy")}
                  </Button>
                  <Button className="flex-1 gap-2" onClick={shareLink}>
                    <Share2 className="w-4 h-4" />
                    {t("referral.share")}
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">{t("referral.noLink")}</p>
            )}
          </div>

          <div className="rounded-2xl bg-card border border-border/50 p-4 space-y-3">
            <p className="text-sm font-bold">{t("referral.howItWorks")}</p>
            <ol className="space-y-2.5">
              {[
                t("referral.step1"),
                t("referral.step2"),
                t("referral.step3").replace("{p}", String(info.rewardPercent)),
              ].map((step, i) => (
                <li key={i} className="flex gap-3 text-sm text-muted-foreground">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-primary/15 text-primary font-bold text-xs flex items-center justify-center">
                    {i + 1}
                  </span>
                  <span className="leading-relaxed pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
