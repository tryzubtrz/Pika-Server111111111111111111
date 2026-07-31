import { useState, useEffect } from "react";
import { X, Download, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { useToast } from "@/hooks/use-toast";

const DISMISS_KEY = "pwa_banner_dismissed";
const DISMISS_DURATION = 7 * 24 * 60 * 60 * 1000; // 7 days

function isTelegramWebApp(): boolean {
  return !!(window.Telegram?.WebApp?.initData && window.Telegram.WebApp.initData.length > 0);
}

function isMobileBrowser(): boolean {
  return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
}

export function InstallBanner() {
  const { canInstall, isInstalled, prompt } = useInstallPrompt();
  const { toast } = useToast();
  const [visible, setVisible] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    if (isTelegramWebApp()) return;
    if (isInstalled) return;

    const dismissedAt = localStorage.getItem(DISMISS_KEY);
    if (dismissedAt) {
      const elapsed = Date.now() - parseInt(dismissedAt, 10);
      if (elapsed < DISMISS_DURATION) return;
    }

    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    setIsIOS(ios);

    // Show if: installable via browser prompt OR mobile browser user who hasn't installed
    if (canInstall || isMobileBrowser()) {
      setVisible(true);
    }
  }, [canInstall, isInstalled]);

  const handleInstall = async () => {
    if (canInstall) {
      const accepted = await prompt();
      if (accepted) {
        setVisible(false);
        localStorage.setItem(DISMISS_KEY, Date.now().toString());
      }
      return;
    } else if (isIOS) {
      toast({
        title: "Встановлення на iPhone",
        description: 'Натисніть кнопку "Поділитися" → "На екран «Початок»" у Safari.',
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

  const handleDismiss = () => {
    setVisible(false);
    localStorage.setItem(DISMISS_KEY, Date.now().toString());
  };

  if (!visible) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-[100] animate-in slide-in-from-top duration-300">
      <div className="bg-card border-b border-primary/30 shadow-lg backdrop-blur-xl">
        <div className="max-w-md mx-auto px-4 py-3 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-primary/20 flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm leading-tight">Скачати програму</p>
            <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">
              {isIOS
                ? 'Натисніть Share → "На головний екран"'
                : "Додайте PikaDrop на головний екран"}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              onClick={handleInstall}
              size="sm"
              className="h-8 px-3 text-xs bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Download className="w-3 h-3 mr-1" />
              {isIOS ? "Як?" : "Скачати"}
            </Button>
            <button
              onClick={handleDismiss}
              className="text-muted-foreground hover:text-foreground transition-colors p-1.5 rounded-lg hover:bg-muted"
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
