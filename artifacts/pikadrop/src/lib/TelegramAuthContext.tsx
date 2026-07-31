import React, { createContext, useContext } from "react";
import { useTelegramAuth } from "./telegramAuth";
import type { TelegramUser } from "@workspace/api-client-react";

interface TelegramAuthContextValue {
  user: TelegramUser | null;
  isLoading: boolean;
  isTelegram: boolean;
  initDataMissing: boolean;
  isBanned: boolean;
  bannedReason: string | null;
}

const TelegramAuthContext = createContext<TelegramAuthContextValue>({
  user: null,
  isLoading: true,
  isTelegram: false,
  initDataMissing: false,
  isBanned: false,
  bannedReason: null,
});

export function TelegramAuthProvider({ children }: { children: React.ReactNode }) {
  const state = useTelegramAuth();
  return (
    <TelegramAuthContext.Provider value={state}>
      {children}
    </TelegramAuthContext.Provider>
  );
}

export function useTelegramAuthContext(): TelegramAuthContextValue {
  return useContext(TelegramAuthContext);
}
