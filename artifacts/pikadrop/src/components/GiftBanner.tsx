import { Gift, X } from "lucide-react";
import { useListMyGifts } from "@workspace/api-client-react";
import { useTelegramAuthContext } from "../lib/TelegramAuthContext";
import { useLocation } from "wouter";
import { useState } from "react";

/**
 * Persistent banner shown at the top of the catalog when the user has
 * unacknowledged gifts. Tapping navigates to /profile (gifts section).
 * Dismissable per-session (re-appears on next mount if gifts still pending).
 */
export function GiftBanner() {
  const { user } = useTelegramAuthContext();
  const { data: gifts } = useListMyGifts();
  const [, navigate] = useLocation();
  const [dismissed, setDismissed] = useState(false);

  if (!user || dismissed) return null;

  const unacknowledged = gifts?.filter((g) => !g.acknowledged) ?? [];
  const unacknowledgedCount = unacknowledged.length;
  if (unacknowledgedCount === 0) return null;

  const singleGift = unacknowledgedCount === 1 ? unacknowledged[0] : null;

  return (
    <button
      type="button"
      onClick={() => navigate("/profile")}
      className="w-full flex items-center gap-3 px-4 py-3 bg-primary/10 border-b border-primary/20 text-left transition-colors hover:bg-primary/15 active:bg-primary/20"
    >
      {singleGift?.productImageUrl ? (
        <img
          src={singleGift.productImageUrl}
          alt={singleGift.productTitle ?? ""}
          className="w-8 h-8 rounded-full object-cover shrink-0"
        />
      ) : (
        <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
          <Gift className="w-4 h-4 text-primary" />
        </div>
      )}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-primary leading-tight">
          🎁{" "}
          {singleGift
            ? singleGift.productTitle
              ? `Вам подарували: ${singleGift.productTitle}`
              : "У вас є подарунок!"
            : `У вас ${unacknowledgedCount} подарунки!`}
        </p>
        <p className="text-xs text-muted-foreground leading-tight">
          Натисніть щоб переглянути та відкрити
        </p>
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setDismissed(true);
        }}
        className="shrink-0 text-muted-foreground hover:text-foreground p-1 rounded-full"
        aria-label="Dismiss"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </button>
  );
}
