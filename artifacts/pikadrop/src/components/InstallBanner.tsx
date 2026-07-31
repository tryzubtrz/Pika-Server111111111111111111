import { useState, useEffect } from "react";
import { X, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";

const DISMISS_KEY = "pwa_banner_dismissed";
const DISMISS_DURATION = 7 * 24 * 60 * 60 * 1000; // 7 days

export function InstallBanner() {
  const { canInstall, prompt } = useInstallPrompt();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Check if we're in Telegram WebApp context
    const isTelegramWebApp = !!(
      window.Telegram?.WebApp?.initData &&
      window.Telegram.WebApp.initData.length > 0
    );

    if (isTelegramWebApp) {
      setVisible(false);
      return;
    }

    // Check if dismissed recently
    const dismissedAt = localStorage.getItem(DISMISS_KEY);
    if (dismissedAt) {
      const elapsed = Date.now() - parseInt(dismissedAt, 10);
      if (elapsed < DISMISS_DURATION) {
        setVisible(false);
        return;
      }
    }

    // Show banner if installable
    if (canInstall) {
      setVisible(true);
    }
  }, [canInstall]);

  const handleInstall = async () => {
    await prompt();
    setVisible(false);
    localStorage.setItem(DISMISS_KEY, Date.now().toString());
  };

  const handleDismiss = () => {
    setVisible(false);
    localStorage.setItem(DISMISS_KEY, Date.now().toString());
  };

  if (!visible) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 p-4 pb-safe animate-in slide-in-from-bottom duration-300">
      <div className="max-w-md mx-auto rounded-2xl bg-card border border-primary/30 shadow-2xl backdrop-blur-xl overflow-hidden">
        <div className="p-4 flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-primary/20 flex items-center justify-center shrink-0">
            <Download className="w-6 h-6 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm">PikaDrop</p>
            <p className="text-xs text-muted-foreground">
              Встановити додаток на головний екран
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              onClick={handleInstall}
              size="sm"
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              Встановити
            </Button>
            <button
              onClick={handleDismiss}
              className="text-muted-foreground hover:text-foreground transition-colors p-1"
              aria-label="Закрити"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
