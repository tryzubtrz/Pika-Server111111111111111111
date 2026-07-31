import { useGetMyBadges, type Badge } from "@workspace/api-client-react";
import { useI18n } from "../lib/i18n";

interface BadgeChipProps {
  badge: Badge;
  compact?: boolean;
}

function BadgeChip({ badge, compact }: BadgeChipProps) {
  const { t } = useI18n();
  if (compact) {
    return (
      <span
        title={t(badge.labelKey)}
        className="text-base leading-none"
        aria-label={t(badge.labelKey)}
      >
        {badge.emoji}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-bold border border-primary/20">
      {badge.emoji} {t(badge.labelKey)}
    </span>
  );
}

interface Props {
  /** If true renders only emoji (no labels) — for use in compact header areas. */
  compact?: boolean;
  /** Pre-fetched badges (skip internal fetch when provided). */
  badges?: Badge[];
}

/** Fetches and renders the current user's achievement badge chips. */
export function BadgeStrip({ compact, badges: propBadges }: Props) {
  const { t } = useI18n();
  const { data } = useGetMyBadges();
  const badges = propBadges ?? data?.badges ?? [];

  if (badges.length === 0 && !propBadges) {
    if (compact) return null;
    return (
      <p className="text-xs text-muted-foreground font-mono">{t("badges.none")}</p>
    );
  }
  if (badges.length === 0) return null;

  return (
    <div className={compact ? "flex items-center gap-1" : "flex flex-wrap gap-2"}>
      {badges.map((b) => (
        <BadgeChip key={b.key} badge={b} compact={compact} />
      ))}
    </div>
  );
}

export default BadgeStrip;
