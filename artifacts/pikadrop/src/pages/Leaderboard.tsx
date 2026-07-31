import { useEffect } from "react";
import { useLocation } from "wouter";
import { Trophy, Crown, Medal } from "lucide-react";
import { useGetLeaderboard, useGetMyBadges } from "@workspace/api-client-react";
import { useI18n } from "../lib/i18n";
import { useTelegramAuthContext } from "../lib/TelegramAuthContext";
import { BadgeStrip } from "../components/BadgeStrip";
import { Skeleton } from "@/components/ui/skeleton";

function rankIcon(rank: number) {
  if (rank === 1) return <Crown className="w-4 h-4 text-yellow-400" />;
  if (rank === 2) return <Medal className="w-4 h-4 text-slate-300" />;
  if (rank === 3) return <Medal className="w-4 h-4 text-amber-600" />;
  return <span className="text-xs font-mono text-muted-foreground w-4 text-center">#{rank}</span>;
}

export default function Leaderboard() {
  const { t } = useI18n();
  const { user: tgUser } = useTelegramAuthContext();
  const [, setLocation] = useLocation();
  const isOwner = !!tgUser?.isOwner;
  const { data, isLoading } = useGetLeaderboard();
  const { data: badgesData } = useGetMyBadges();

  // OWNER-ONLY page: everyone else is bounced back to the catalog.
  useEffect(() => {
    if (!isOwner) setLocation("/catalog");
  }, [isOwner, setLocation]);
  if (!isOwner) return null;

  const entries = data?.entries ?? [];
  const myRank = data?.myRank ?? null;
  const myOrderCount = data?.myOrderCount ?? 0;
  const isInTop20 = entries.some((e) => e.isMe);

  return (
    <div className="flex-1 flex flex-col px-4 pt-6">
      <div className="flex items-center gap-3 mb-2">
        <Trophy className="w-7 h-7 text-yellow-400" />
        <h1 className="text-3xl font-display font-black tracking-tight text-primary">
          {t("leaderboard.title")}
        </h1>
      </div>

      {/* Current user badges */}
      {badgesData && badgesData.badges.length > 0 && (
        <div className="mb-5">
          <p className="text-xs text-muted-foreground uppercase tracking-widest font-bold mb-2">
            {t("badges.title")}
          </p>
          <BadgeStrip badges={badgesData.badges} />
        </div>
      )}

      {/* User's stats if outside top 20 */}
      {!isLoading && !isInTop20 && myOrderCount > 0 && (
        <div className="rounded-2xl bg-primary/10 border border-primary/20 p-4 mb-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-widest font-bold">
              {t("leaderboard.yourRank")}
            </p>
            <p className="text-2xl font-black text-primary">
              {myRank != null ? `#${myRank}` : "—"}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground uppercase tracking-widest font-bold">
              {t("leaderboard.drops")}
            </p>
            <p className="text-2xl font-black">{myOrderCount}</p>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 10 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-2xl bg-card" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-16 text-muted-foreground">
          <Trophy className="w-12 h-12 mb-3 opacity-30" />
          <p className="font-mono text-sm">{t("leaderboard.empty")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2 pb-4">
          {entries.map((entry) => (
            <div
              key={entry.rank}
              className={`rounded-2xl border p-4 flex items-center gap-3 ${
                entry.isMe
                  ? "bg-primary/10 border-primary/30"
                  : "bg-card border-border/50"
              }`}
            >
              <div className="flex items-center justify-center w-6 shrink-0">
                {rankIcon(entry.rank)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-sm truncate">
                  {entry.firstName ?? entry.username ?? `${t("leaderboard.anon")} #${entry.rank}`}
                  {entry.username && entry.firstName && (
                    <span className="ml-1 text-muted-foreground font-normal text-xs">
                      @{entry.username}
                    </span>
                  )}
                  {entry.isMe && (
                    <span className="ml-2 text-[10px] font-bold uppercase tracking-widest text-primary bg-primary/20 px-1.5 py-0.5 rounded-full">
                      {t("leaderboard.you")}
                    </span>
                  )}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xl font-black">{entry.orderCount}</p>
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest">
                  {t("leaderboard.drops")}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {!isLoading && myOrderCount === 0 && (
        <p className="text-xs text-muted-foreground font-mono text-center pt-2">
          {t("leaderboard.unranked")}
        </p>
      )}
    </div>
  );
}
