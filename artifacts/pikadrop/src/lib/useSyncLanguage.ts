import { useEffect, useRef } from "react";
import { useSetMyLanguage } from "@workspace/api-client-react";
import { useI18n } from "./i18n";
import { useTelegramAuthContext } from "./TelegramAuthContext";

/**
 * Persist the shop language the user picked to the server, so the Telegram BOT
 * replies in the SAME language. Fires whenever an authenticated user has a
 * chosen language (on first pick and once on load for returning users), and
 * de-dupes so we don't re-send the same value.
 */
export function useSyncLanguage(): void {
  const { language } = useI18n();
  const { user } = useTelegramAuthContext();
  const { mutate } = useSetMyLanguage();
  // The value we've SUCCESSFULLY persisted. Only set on success so a transient
  // failure doesn't permanently suppress retries; an in-flight guard prevents
  // duplicate concurrent requests for the same value.
  const lastSynced = useRef<string | null>(null);
  const inFlight = useRef<string | null>(null);

  useEffect(() => {
    if (!user || !language) return;
    const key = `${user.telegramId}:${language}`;
    if (lastSynced.current === key || inFlight.current === key) return;
    inFlight.current = key;
    mutate(
      { data: { language } },
      {
        onSuccess: () => {
          lastSynced.current = key;
          inFlight.current = null;
        },
        onError: () => {
          inFlight.current = null;
        },
      },
    );
  }, [user, language, mutate]);
}
