import React, { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { PackageSearch, Heart, ShieldAlert, UserCircle, Package, Gift, Wallet, MessageSquare, Trophy } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useTelegramAuthContext } from "../lib/TelegramAuthContext";
import { useListMyConversations, useListMyGifts } from "@workspace/api-client-react";
import { OwnerPasswordButton } from "./OwnerPasswordButton";
import { BadgeStrip } from "./BadgeStrip";

/** Inbox nav icon with unread badge. Isolated so the hook always runs at the same depth. */
function InboxNavItem({ active }: { active: boolean }) {
  const { t } = useI18n();
  const { data: convs = [], refetch: refetchConvs } = useListMyConversations();
  useEffect(() => {
    const id = setInterval(refetchConvs, 30000);
    return () => clearInterval(id);
  }, [refetchConvs]);
  const unread = convs.reduce((sum, c) => sum + c.unreadByUser, 0);
  return (
    <Link
      href="/inbox"
      className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 transition-colors relative ${active ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
    >
      <div className="relative">
        <MessageSquare className="w-5 h-5" />
        {unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-0.5 rounded-full bg-primary text-primary-foreground text-[9px] font-bold flex items-center justify-center">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </div>
      <span className="text-[8px] font-bold tracking-normal uppercase truncate max-w-full px-0.5">{t("nav.inbox")}</span>
    </Link>
  );
}

/** Profile nav icon with unread-gift badge. Isolated so the hook always runs at the same depth. */
function ProfileNavItem({ active }: { active: boolean }) {
  const { t } = useI18n();
  const { data: gifts = [] } = useListMyGifts();
  const unreadGifts = gifts.filter((g) => !g.acknowledged).length;
  return (
    <Link
      href="/profile"
      className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 transition-colors relative ${active ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
    >
      <div className="relative">
        <UserCircle className="w-5 h-5" />
        {unreadGifts > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-0.5 rounded-full bg-primary text-primary-foreground text-[9px] font-bold flex items-center justify-center">
            {unreadGifts > 9 ? "9+" : unreadGifts}
          </span>
        )}
      </div>
      <span className="text-[8px] font-bold tracking-normal uppercase truncate max-w-full px-0.5">{t("nav.profile")}</span>
    </Link>
  );
}

/** Renders the user header row including compact badge strip. Isolated into its
 *  own component so useGetMyBadges is always called at the same hook depth. */
function UserHeader({ tgUser, isOwner }: { tgUser: { firstName?: string | null; username?: string | null; photoUrl?: string | null; isOwner?: boolean | null }; isOwner: boolean }) {
  const { t } = useI18n();
  return (
    <div
      className="shrink-0 px-4 pb-1 flex flex-col gap-1"
      style={{
        paddingTop:
          "calc(max(var(--tg-content-safe-area-inset-top, 0px) + var(--tg-safe-area-inset-top, 0px), env(safe-area-inset-top, 0px)) + 0.75rem)",
      }}
    >
      <div className="flex items-center gap-2">
        {tgUser.photoUrl ? (
          <img src={tgUser.photoUrl} alt="" className="w-7 h-7 rounded-full object-cover border border-border" />
        ) : (
          <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center text-primary">
            <UserCircle className="w-4 h-4" />
          </div>
        )}
        <span className="text-sm font-medium flex-1">
          {tgUser.firstName || tgUser.username || t("nav.user")}
        </span>
        <OwnerPasswordButton isOwner={isOwner} />
      </div>
      <BadgeStrip compact />
    </div>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { t, language } = useI18n();
  const { user: tgUser, isTelegram } = useTelegramAuthContext();

  if (!language) {
    return <>{children}</>;
  }

  const isDetailOrAdmin = location.startsWith("/product/") || location.startsWith("/admin");

  // When not in Telegram, the fixed InstallBanner (≈52px) sits at top — push content down
  const topBannerOffset = !isTelegram ? "pt-[52px]" : "";

  return (
    <div className={`min-h-[100dvh] w-full bg-background text-foreground flex flex-col pb-[72px] ${topBannerOffset}`}>
      {isTelegram && tgUser && !isDetailOrAdmin && (
        <UserHeader tgUser={tgUser} isOwner={!!tgUser.isOwner} />
      )}
      <main className="flex-1 flex flex-col">{children}</main>

      {!isDetailOrAdmin && (
        <div className="fixed bottom-0 left-0 right-0 h-[72px] bg-card/80 backdrop-blur-xl border-t border-border/50 z-50 px-0.5 py-2 flex items-center justify-around gap-0">
          <Link href="/catalog" className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 transition-colors ${location === "/catalog" ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
            <PackageSearch className="w-5 h-5" />
            <span className="text-[8px] font-bold tracking-normal uppercase truncate max-w-full px-0.5">{t("nav.catalog")}</span>
          </Link>
          <ProfileNavItem active={location === "/profile" || location === "/purchases"} />
          <Link href="/wallet" className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 transition-colors ${location === "/wallet" ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
            <Wallet className="w-5 h-5" />
            <span className="text-[8px] font-bold tracking-normal uppercase truncate max-w-full px-0.5">{t("nav.wallet")}</span>
          </Link>
          {!!tgUser?.isOwner && (
            <Link href="/leaderboard" className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 transition-colors ${location === "/leaderboard" ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
              <Trophy className="w-5 h-5" />
              <span className="text-[8px] font-bold tracking-normal uppercase truncate max-w-full px-0.5">{t("nav.leaderboard")}</span>
            </Link>
          )}
          <Link href="/referral" className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 transition-colors ${location === "/referral" ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
            <Gift className="w-5 h-5" />
            <span className="text-[8px] font-bold tracking-normal uppercase truncate max-w-full px-0.5">{t("nav.referral")}</span>
          </Link>
          <Link href="/wishlist" className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 transition-colors ${location === "/wishlist" ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
            <Heart className="w-5 h-5" />
            <span className="text-[8px] font-bold tracking-normal uppercase truncate max-w-full px-0.5">{t("nav.wishlist")}</span>
          </Link>
          <InboxNavItem active={location === "/inbox"} />
          {!!tgUser?.isAdmin && (
          <Link href="/admin" className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 transition-colors ${location === "/admin" ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
            <ShieldAlert className="w-5 h-5" />
            <span className="text-[8px] font-bold tracking-normal uppercase truncate max-w-full px-0.5">{t("nav.admin")}</span>
          </Link>
          )}
        </div>
      )}
    </div>
  );
}
