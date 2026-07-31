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

    const currentCount = gifts.length;

    // On first mount, just store the count without showing a toast
    if (lastSeenCountRef.current === null) {
      lastSeenCountRef.current = currentCount;
      return;
    }

    // If count increased, show toast
    if (currentCount > lastSeenCountRef.current) {
      toast({
        title: "🎁 Вам подарунок!",
        description: "Перейдіть в Профіль щоб переглянути.",
      });
      lastSeenCountRef.current = currentCount;
    }
  }, [gifts, user, toast]);

  return null;
}
