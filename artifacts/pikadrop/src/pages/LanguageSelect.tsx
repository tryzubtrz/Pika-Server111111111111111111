import { useEffect } from "react";
import { useLocation } from "wouter";
import { useI18n } from "../lib/i18n";
import { useTelegramAuthContext } from "../lib/TelegramAuthContext";

const LANGUAGES = [
  { code: "en", name: "English", flag: "🇬🇧" },
  { code: "uk", name: "Українська", flag: "🇺🇦" },
  { code: "ru", name: "Русский", flag: "🇷🇺" },
  { code: "es", name: "Español", flag: "🇪🇸" },
  { code: "fr", name: "Français", flag: "🇫🇷" },
  { code: "pl", name: "Polski", flag: "🇵🇱" },
  { code: "zh", name: "中文", flag: "🇨🇳" },
  { code: "hi", name: "हिन्दी", flag: "🇮🇳" },
] as const;

export default function LanguageSelect() {
  const [, setLocation] = useLocation();
  const { language, setLanguage } = useI18n();
  const { isBanned } = useTelegramAuthContext();

  useEffect(() => {
    if (language && !isBanned) {
      setLocation("/catalog");
    }
  }, [language, isBanned, setLocation]);

  if (language && !isBanned) return null;

  return (
    <div className="relative flex-1 flex flex-col items-center justify-center p-6 overflow-hidden">
      {/* Ambient glow backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-1/4 left-1/2 -translate-x-1/2 h-[420px] w-[420px] rounded-full bg-primary/25 blur-[120px]" />
        <div className="absolute bottom-0 right-0 h-[300px] w-[300px] rounded-full bg-fuchsia-500/20 blur-[120px]" />
      </div>

      <div className="relative z-10 w-full max-w-sm flex flex-col gap-10 animate-in fade-in slide-in-from-bottom-4 duration-700">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[10px] font-mono uppercase tracking-[0.25em] text-primary">
            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
            Live Drops
          </div>
          <h1 className="text-5xl font-display font-black tracking-tight bg-gradient-to-br from-primary via-primary to-fuchsia-400 bg-clip-text text-transparent drop-shadow-[0_0_25px_rgba(var(--primary-rgb,168,85,247),0.35)]">
            PIKADROP
          </h1>
          <p className="text-muted-foreground font-mono text-xs uppercase tracking-[0.3em]">
            Select Language
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              className="group relative h-16 rounded-2xl border border-border/50 bg-card/40 backdrop-blur-xl overflow-hidden transition-all duration-200 hover:border-primary hover:bg-primary/10 hover:-translate-y-0.5 active:translate-y-0"
              onClick={() => {
                setLanguage(l.code as never);
                setLocation("/catalog");
              }}
            >
              <div className="flex items-center justify-center gap-2.5 h-full">
                <span className="text-2xl">{l.flag}</span>
                <span className="text-base font-bold group-hover:text-primary transition-colors">
                  {l.name}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
