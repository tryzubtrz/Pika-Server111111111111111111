import { useEffect, useState } from "react";
import { useGetUserSession, useTelegramLogin } from "@workspace/api-client-react";
import type { TelegramUser } from "@workspace/api-client-react";

export interface TelegramAuthState {
  user: TelegramUser | null;
  isLoading: boolean;
  isTelegram: boolean;
  initDataMissing: boolean;
  isBanned: boolean;
  bannedReason: string | null;
}

function getTelegramWebApp(): { initData: string } | undefined {
  const w = window as unknown as Record<string, unknown>;
  const tg = w?.Telegram as Record<string, unknown> | undefined;
  return tg?.WebApp as { initData: string } | undefined;
}

const POLL_INTERVAL_MS = 300;
const POLL_TIMEOUT_MS = 6000;

export function useTelegramAuth(): TelegramAuthState {
  const { data: session, isLoading: sessionLoading } = useGetUserSession();
  const login = useTelegramLogin();
  const [autoTriggered, setAutoTriggered] = useState(false);

  // Track whether we've resolved initData availability.
  // null = still waiting/polling; true = initData available; false = timed out (no initData)
  const [initDataStatus, setInitDataStatus] = useState<null | "available" | "missing">(null);

  // Poll for initData — Telegram SDK injects window.Telegram.WebApp with a
  // variable delay across iOS/Android WebView versions. Never bail immediately
  // if the object isn't found on the first frame; always poll to timeout.
  //
  // Exception: if window.Telegram doesn't exist at all we're in a plain browser
  // (not a Telegram WebView), so we skip the wait and resolve immediately.
  useEffect(() => {
    // Check immediately first to skip the interval on fast clients.
    const webApp = getTelegramWebApp();
    if (webApp?.initData) {
      setInitDataStatus("available");
      return;
    }

    // If window.Telegram itself is absent we're in a regular browser — no point
    // waiting 6 seconds for an SDK that will never arrive.
    const w = window as unknown as Record<string, unknown>;
    if (!w.Telegram) {
      setInitDataStatus("missing");
      return;
    }

    let elapsed = 0;
    const interval = setInterval(() => {
      elapsed += POLL_INTERVAL_MS;
      const app = getTelegramWebApp();
      if (app?.initData) {
        setInitDataStatus("available");
        clearInterval(interval);
      } else if (elapsed >= POLL_TIMEOUT_MS) {
        setInitDataStatus("missing");
        clearInterval(interval);
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(interval);
  }, []);

  // Trigger the login mutation once initData is available and session check is done
  useEffect(() => {
    if (autoTriggered) return;
    if (sessionLoading) return;
    if (initDataStatus !== "available") return;

    const webApp = getTelegramWebApp();
    const initData = webApp?.initData;
    if (!initData) return;

    if (!session?.authenticated) {
      setAutoTriggered(true);
      login.mutate({ data: { initData } });
    }
  }, [sessionLoading, session, autoTriggered, login, initDataStatus]);

  const user = session?.authenticated ? session.user ?? null : null;
  // isTelegram: true once we've confirmed the WebApp is present (either live or via polling).
  const isTelegram = initDataStatus === "available" || !!getTelegramWebApp();

  // Still loading while: session fetch pending, login pending, OR polling hasn't resolved yet.
  // Keep the spinner up during the full polling window so we never flash "Sign in required".
  const isLoading = sessionLoading || login.isPending || initDataStatus === null;

  const isBanned = !!session?.isBanned || !!login.data?.isBanned;
  const bannedReason = session?.bannedReason ?? login.data?.bannedReason ?? null;

  // initDataMissing = polling timed out without finding initData inside a Telegram WebApp.
  const initDataMissing = initDataStatus === "missing" && isTelegram;

  return {
    user: user as TelegramUser | null,
    isLoading,
    isTelegram,
    initDataMissing,
    isBanned,
    bannedReason,
  };
}
