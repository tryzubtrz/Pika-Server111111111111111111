import { useState, useEffect, useRef } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __pwaInstallPrompt: BeforeInstallPromptEvent | null;
  }
}

export function useInstallPrompt() {
  const [canInstall, setCanInstall] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    // Check if already installed (standalone mode)
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches;
    const isIOSStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isStandalone || isIOSStandalone) {
      setIsInstalled(true);
      return;
    }

    // The event may have fired before React mounted — grab it from window immediately
    if (window.__pwaInstallPrompt) {
      deferredPromptRef.current = window.__pwaInstallPrompt;
      setCanInstall(true);
    }

    // Also listen for future fires (e.g. re-navigation) and our custom relay event
    const handleBeforeInstall = (e: Event) => {
      (e as BeforeInstallPromptEvent).preventDefault?.();
      deferredPromptRef.current = (e as BeforeInstallPromptEvent);
      window.__pwaInstallPrompt = deferredPromptRef.current;
      setCanInstall(true);
    };

    const handlePromptReady = () => {
      if (window.__pwaInstallPrompt) {
        deferredPromptRef.current = window.__pwaInstallPrompt;
        setCanInstall(true);
      }
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("pwa-prompt-ready", handlePromptReady);

    const handleAppInstalled = () => {
      setCanInstall(false);
      setIsInstalled(true);
      deferredPromptRef.current = null;
      window.__pwaInstallPrompt = null;
    };

    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("pwa-prompt-ready", handlePromptReady);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const prompt = async () => {
    if (!deferredPromptRef.current) return false;

    try {
      await deferredPromptRef.current.prompt();
      const choiceResult = await deferredPromptRef.current.userChoice;
      deferredPromptRef.current = null;
      window.__pwaInstallPrompt = null;

      if (choiceResult.outcome === "accepted") {
        setCanInstall(false);
        return true;
      }
      return false;
    } catch (err) {
      console.error("Install prompt failed:", err);
      return false;
    }
  };

  return { canInstall, isInstalled, prompt };
}
