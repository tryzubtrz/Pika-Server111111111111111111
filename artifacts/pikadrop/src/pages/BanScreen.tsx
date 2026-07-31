import { ShieldX } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useTelegramAuthContext } from "../lib/TelegramAuthContext";

export default function BanScreen() {
  const { t } = useI18n();
  const { bannedReason } = useTelegramAuthContext();

  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col items-center justify-center p-6 overflow-hidden bg-background text-foreground">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 h-[400px] w-[400px] rounded-full bg-red-600/20 blur-[120px]" />
      </div>

      <div className="relative z-10 w-full max-w-sm flex flex-col items-center text-center gap-6 animate-in fade-in zoom-in duration-500">
        <div className="flex h-20 w-20 items-center justify-center rounded-3xl border border-red-500/40 bg-red-500/10">
          <ShieldX className="h-10 w-10 text-red-500" />
        </div>
        <div className="space-y-2">
          <h1 className="text-3xl font-display font-black tracking-tight text-red-500">
            {t("ban.title")}
          </h1>
          <p className="text-muted-foreground">{t("ban.message")}</p>
        </div>
        {bannedReason && (
          <div className="w-full rounded-2xl border border-border/50 bg-card/40 backdrop-blur-xl px-4 py-3 text-left">
            <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              {t("ban.reason")}
            </p>
            <p className="mt-1 text-sm font-medium">{bannedReason}</p>
          </div>
        )}
      </div>
    </div>
  );
}
