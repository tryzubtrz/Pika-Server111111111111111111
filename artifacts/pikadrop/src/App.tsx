import React, { useState } from "react";
import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { useBranding } from "./lib/branding";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import ResetPassword from "./pages/ResetPassword";

import LanguageSelect from "./pages/LanguageSelect";
import Catalog from "./pages/Catalog";
import ProductDetail from "./pages/ProductDetail";
import Wishlist from "./pages/Wishlist";
import MyPurchases from "./pages/MyPurchases";
import Leaderboard from "./pages/Leaderboard";
import Referrals from "./pages/Referrals";
import SupportPage from "./pages/Support";
import InboxPage from "./pages/Inbox";
import WalletPage from "./pages/Wallet";
import Admin from "./pages/Admin";
import Profile from "./pages/Profile";
import { Layout } from "./components/Layout";
import { TelegramAuthProvider, useTelegramAuthContext } from "./lib/TelegramAuthContext";
import { useSyncLanguage } from "./lib/useSyncLanguage";
import BanScreen from "./pages/BanScreen";
import LoginGate from "./pages/LoginGate";
import { useUpdateMyNotifications } from "@workspace/api-client-react";
import { useI18n } from "./lib/i18n";
import { Button } from "@/components/ui/button";
import { InstallBanner } from "./components/InstallBanner";
import { GiftNotificationPoller } from "./components/GiftNotificationPoller";

const queryClient = new QueryClient();

/** Loads shop branding once and applies CSS custom-property overrides. */
function BrandingApplier() {
  useBranding();
  return null;
}

function NotificationConsentDialog({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const update = useUpdateMyNotifications();

  const handleChoice = (enabled: boolean) => {
    update.mutate({ data: { enabled } }, { onSettled: onDone });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-4">
      <div className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-4 shadow-xl">
        <p className="text-base font-bold text-center">{t("notif.consentTitle")}</p>
        <p className="text-sm text-muted-foreground text-center leading-relaxed">{t("notif.consentText")}</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="flex-1" onClick={() => handleChoice(false)} disabled={update.isPending}>
            {t("notif.skip")}
          </Button>
          <Button size="sm" className="flex-1" onClick={() => handleChoice(true)} disabled={update.isPending}>
            {t("notif.allow")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function getNotifAskedKey(telegramId: number) {
  return `pikadrop-notif-asked-${telegramId}`;
}

function Router() {
  const { isBanned, user, isLoading, initDataMissing } = useTelegramAuthContext();
  const [location] = useLocation();
  const [consentDone, setConsentDone] = useState(false);
  useSyncLanguage();

  // Password reset is a public page — never block it behind any auth gate.
  if (location.startsWith("/reset-password")) {
    return <ResetPassword />;
  }

  const alreadyAsked =
    consentDone ||
    (user ? localStorage.getItem(getNotifAskedKey(user.telegramId)) === "1" : true);

  const handleConsentDone = () => {
    if (user) localStorage.setItem(getNotifAskedKey(user.telegramId), "1");
    setConsentDone(true);
  };

  if (isBanned) {
    return <BanScreen />;
  }

  // Admin has its own password gate; never block it behind Telegram login.
  const isAdminRoute = location.startsWith("/admin");

  if (!isAdminRoute) {
    // Mandatory login gate: anonymous visitors cannot browse the catalog.
    if (isLoading) {
      return <LoginGate loading />;
    }
    if (!user) {
      return <LoginGate restartNeeded={initDataMissing} />;
    }
  }

  // Show notification consent dialog once for newly logged-in users whose
  // preference hasn't been explicitly set yet. Persisted in localStorage so
  // "Skip" never asks again.
  const showConsent =
    !isAdminRoute &&
    location !== "/" &&          // wait until language is chosen
    user != null &&
    user.notificationsEnabled === false &&
    !alreadyAsked;

  return (
    <>
      <Layout>
        <Switch>
          <Route path="/" component={LanguageSelect} />
          <Route path="/catalog" component={Catalog} />
          <Route path="/product/:id" component={ProductDetail} />
          <Route path="/wishlist" component={Wishlist} />
          <Route path="/purchases" component={MyPurchases} />
          <Route path="/profile" component={Profile} />
          <Route path="/leaderboard" component={Leaderboard} />
          <Route path="/wallet" component={WalletPage} />
          <Route path="/referral" component={Referrals} />
          <Route path="/support" component={SupportPage} />
          <Route path="/inbox" component={InboxPage} />
          <Route path="/admin" component={Admin} />
          <Route component={NotFound} />
        </Switch>
      </Layout>
      {showConsent && <NotificationConsentDialog onDone={handleConsentDone} />}
      <InstallBanner />
      <GiftNotificationPoller />
    </>
  );
}

function App() {
  // Enforce dark mode by default on body
  React.useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <BrandingApplier />
      <TooltipProvider>
        <TelegramAuthProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <Toaster />
        </TelegramAuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
