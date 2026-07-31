import { useEffect, useRef } from "react";
import { useListMyGifts, getListMyGiftsQueryKey } from "@workspace/api-client-react";
import { useTelegramAuthContext } from "../lib/TelegramAuthContext";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Polls for unacknowledged gifts every 30s. When new ones appear, shows a toast.
 * Tracks last-seen count in a ref so it only notifies on new gifts (not on mount).
 * Only runs when user is authenticated.
 * Component renders nothing (null) — side-effect only.
 */
export function GiftNotificationPoller() {
  const { user } = useTelegramAuthContext();
  const queryClient = useQueryClient();
  const { data: gifts } = useListMyGifts();
  const { toast } = useToast();
  
  const lastSeenCountRef = useRef<number | null>(null);

  // Set up polling interval when user is authenticated
  useEffect(() => {
    if (!user) return;

    const interval = setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: getListMyGiftsQueryKey() });
    }, 30000); // Poll every 30 seconds

    return () => clearInterval(interval);
  }, [user, queryClient]);

  useEffect(() => {
    if (!gifts || !user) return;

    // Count only unacknowledged gifts so the toast fires on new gifts, not ones
    // the buyer already opened.
    const currentCount = gifts.filter((g) => !g.acknowledged).length;

    // On first mount, just store the count without showing a toast
    if (lastSeenCountRef.current === null) {
      lastSeenCountRef.current = currentCount;
      return;
    }

    // If unacknowledged count increased, show toast
    if (currentCount > lastSeenCountRef.current) {
      toast({
        title: "🎁 Вам подарунок!",
        description: "Перейдіть в Профіль щоб переглянути.",
      });
      lastSeenCountRef.current = currentCount;
    } else {
      // Keep ref in sync so badge clears when buyer acknowledges
      lastSeenCountRef.current = currentCount;
    }
  }, [gifts, user, toast]);

  return null;
}
