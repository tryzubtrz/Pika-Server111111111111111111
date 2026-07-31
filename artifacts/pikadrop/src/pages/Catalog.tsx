import React, { useMemo, useState, useCallback, useEffect, lazy, Suspense } from "react";
import { Link } from "wouter";
import { Heart, Search, MapPin, Flame, X, Navigation, Map, List, Bell, BellRing, Clock } from "lucide-react";
import { useListProducts, useListCountries, useListCities, useListDistricts, useUpdateMyNotifications } from "@workspace/api-client-react";
import { GiftBanner } from "../components/GiftBanner";
import { ListProductsSort } from "@workspace/api-client-react";
import { useI18n } from "../lib/i18n";
import { useWishlist } from "../lib/wishlist";
import { formatPrice, storageUrl } from "../lib/utils";
import { useBranding } from "../lib/branding";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

const DropsMapView = lazy(() => import("../components/DropsMapView"));

type GeoState = "idle" | "requesting" | "granted" | "denied";
type RadiusOption = 500 | 800 | 1500 | 3000;

const RADIUS_OPTIONS: RadiusOption[] = [500, 800, 1500, 3000];

function formatDistance(t: (key: string) => string, m: number): string {
  if (m < 1000) {
    return t("catalog.distanceM").replace("{d}", String(m));
  }
  return t("catalog.distanceKm").replace("{d}", (m / 1000).toFixed(1));
}

function useCountdown(targetIso: string | null | undefined): string {
  const [display, setDisplay] = useState("");

  useEffect(() => {
    if (!targetIso) {
      setDisplay("");
      return;
    }
    const target = new Date(targetIso).getTime();

    function tick() {
      const diff = target - Date.now();
      if (diff <= 0) {
        // Past-due teasers show just the "coming soon" badge, no frozen counter.
        setDisplay("");
        return;
      }
      const d = Math.floor(diff / 86400000);
      const h = Math.floor((diff % 86400000) / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      const pad = (n: number) => String(n).padStart(2, "0");
      setDisplay(`${pad(d)}:${pad(h)}:${pad(m)}:${pad(s)}`);
    }

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [targetIso]);

  return display;
}

function TeaserCard({ product, t }: { product: { id: number; title: string; images: string[]; scheduledAt?: Date | string | null }; t: (k: string) => string }) {
  const scheduledIso = product.scheduledAt instanceof Date
    ? product.scheduledAt.toISOString()
    : product.scheduledAt ?? null;

  const countdown = useCountdown(scheduledIso);
  const updateNotifications = useUpdateMyNotifications();
  const [notified, setNotified] = useState(false);

  function handleNotifyMe(e: React.MouseEvent) {
    e.preventDefault();
    if (notified) return;
    updateNotifications.mutate(
      { data: { enabled: true } },
      { onSuccess: () => setNotified(true) },
    );
  }

  return (
    <div className="group relative rounded-2xl overflow-hidden bg-card border border-border/50 animate-in fade-in slide-in-from-bottom-4 duration-500 fill-mode-both">
      <div className="relative aspect-square overflow-hidden bg-black/60">
        <img
          src={storageUrl(product.images[0] ?? "")}
          alt={product.title}
          className="w-full h-full object-cover scale-110 blur-md brightness-50 select-none"
          draggable={false}
        />
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-2">
          <span className="bg-primary/90 text-primary-foreground text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider mb-1">
            {t("catalog.comingSoon")}
          </span>
          {countdown && (
            <div className="flex items-center gap-1 text-white font-mono text-sm font-bold tracking-wider drop-shadow">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              {countdown}
            </div>
          )}
        </div>
      </div>
      <div className="p-3 space-y-2">
        <p className="font-bold text-sm leading-tight truncate">{product.title}</p>
        <button
          onClick={handleNotifyMe}
          disabled={updateNotifications.isPending || notified}
          className={`w-full flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-bold transition-colors ${
            notified
              ? "bg-primary/15 text-primary border border-primary/30"
              : "bg-primary text-primary-foreground"
          }`}
        >
          {notified ? (
            <>
              <BellRing className="w-3.5 h-3.5" />
              {t("catalog.notified")}
            </>
          ) : (
            <>
              <Bell className="w-3.5 h-3.5" />
              {t("catalog.notifyMe")}
            </>
          )}
        </button>
      </div>
    </div>
  );
}

export default function Catalog() {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [countryId, setCountryId] = useState<number | undefined>();
  const [cityId, setCityId] = useState<number | undefined>();
  const [districtId, setDistrictId] = useState<number | undefined>();
  const [sort, setSort] = useState<string>(ListProductsSort.newest);
  const [mapActive, setMapActive] = useState(false);

  const [geoState, setGeoState] = useState<GeoState>("idle");
  const [userLat, setUserLat] = useState<number | undefined>();
  const [userLng, setUserLng] = useState<number | undefined>();
  const [nearbyActive, setNearbyActive] = useState(false);
  const [radiusM, setRadiusM] = useState<RadiusOption>(800);

  const { data: countries } = useListCountries();
  const { data: cities } = useListCities(countryId ? { countryId } : undefined);
  const { data: districts } = useListDistricts(cityId ? { cityId } : undefined);

  const { data: products, isLoading } = useListProducts({
    search: search || undefined,
    countryId,
    cityId,
    districtId,
    sort: sort as any,
    activeOnly: true,
    includeTeaser: true,
    lat: nearbyActive && userLat != null ? userLat : undefined,
    lng: nearbyActive && userLng != null ? userLng : undefined,
    radiusM: nearbyActive && userLat != null ? radiusM : undefined,
  });

  const wishlist = useWishlist();

  const requestGeo = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoState("denied");
      return;
    }
    setGeoState("requesting");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLat(pos.coords.latitude);
        setUserLng(pos.coords.longitude);
        setGeoState("granted");
        setNearbyActive(true);
      },
      () => {
        setGeoState("denied");
      },
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }, []);

  const visibleProducts = useMemo(
    () => (products ?? []).filter((p) => !p.isTeaser && p.quantityRemaining > 0),
    [products],
  );

  const teaserProducts = useMemo(
    () => (products ?? []).filter((p) => p.isTeaser),
    [products],
  );

  useEffect(() => {
    if (mapActive && geoState === "idle") {
      if (!navigator.geolocation) {
        setGeoState("denied");
        return;
      }
      setGeoState("requesting");
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserLat(pos.coords.latitude);
          setUserLng(pos.coords.longitude);
          setGeoState("granted");
        },
        () => {
          setGeoState("denied");
        },
        { enableHighAccuracy: false, timeout: 8000 },
      );
    }
  }, [mapActive]);

  const branding = useBranding();

  return (
    <div className="flex-1 flex flex-col">
      <GiftBanner />
      <div className="flex flex-col px-4 pt-6">
      {(branding.logoUrl || branding.shopName !== "PikaDrop") && (
        <div className="flex items-center gap-2 mb-3">
          {branding.logoUrl && (
            <img src={storageUrl(branding.logoUrl)} alt={branding.shopName} className="h-7 w-7 object-contain rounded" />
          )}
          <span className="text-base font-black tracking-tight text-primary">{branding.shopName}</span>
        </div>
      )}
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-3xl font-display font-black tracking-tight text-primary">
          {t("catalog.title")}
        </h1>
        <button
          onClick={() => setMapActive((v) => !v)}
          className={`flex items-center gap-1.5 px-3 h-9 rounded-xl border text-sm font-bold transition-colors ${
            mapActive
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-card border-border/60 text-muted-foreground"
          }`}
        >
          {mapActive ? <List className="w-4 h-4" /> : <Map className="w-4 h-4" />}
          {mapActive ? t("catalog.listView") : t("catalog.switchMap")}
        </button>
      </div>

      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("catalog.search")}
          className="pl-9 bg-card border-border/60"
        />
      </div>

      {/* GPS banner — shown when geolocation not yet requested */}
      {geoState === "idle" && (
        <button
          onClick={requestGeo}
          className="w-full mb-3 flex items-center gap-2 rounded-xl bg-primary/10 border border-primary/20 px-4 py-2.5 text-sm text-primary font-medium text-left"
        >
          <Navigation className="w-4 h-4 shrink-0" />
          {t("catalog.nearbyBanner")}
        </button>
      )}
      {geoState === "requesting" && (
        <div className="w-full mb-3 flex items-center gap-2 rounded-xl bg-card border border-border/50 px-4 py-2.5 text-sm text-muted-foreground">
          <Navigation className="w-4 h-4 shrink-0 animate-pulse" />
          {t("catalog.nearbyFilter")}…
        </div>
      )}
      {geoState === "denied" && (
        <div className="w-full mb-3 flex items-center gap-2 rounded-xl bg-destructive/10 border border-destructive/20 px-4 py-2.5 text-sm text-destructive">
          <Navigation className="w-4 h-4 shrink-0" />
          {t("catalog.nearbyBanner")}
        </div>
      )}

      {/* Radius chips — shown only when GPS is active */}
      {geoState === "granted" && (
        <div className="flex gap-2 mb-3 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setNearbyActive((v) => !v)}
            className={`shrink-0 flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-bold border transition-colors ${
              nearbyActive
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card border-border/60 text-muted-foreground"
            }`}
          >
            <Navigation className="w-3 h-3" />
            {t("catalog.nearbyFilter")}
          </button>
          {nearbyActive &&
            RADIUS_OPTIONS.map((r) => (
              <button
                key={r}
                onClick={() => setRadiusM(r)}
                className={`shrink-0 px-3 h-8 rounded-full text-xs font-bold border transition-colors ${
                  radiusM === r
                    ? "bg-primary/20 text-primary border-primary/40"
                    : "bg-card border-border/60 text-muted-foreground"
                }`}
              >
                {r < 1000 ? `${r}м` : `${r / 1000}км`}
              </button>
            ))}
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto pb-3 -mx-4 px-4 no-scrollbar">
        <Select
          value={countryId ? String(countryId) : "all"}
          onValueChange={(v) => {
            setCountryId(v === "all" ? undefined : Number(v));
            setCityId(undefined);
            setDistrictId(undefined);
          }}
        >
          <SelectTrigger className="w-[120px] shrink-0 bg-card border-border/60 h-9 text-xs">
            <SelectValue placeholder={t("filter.country")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filter.allCountries")}</SelectItem>
            {countries?.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={cityId ? String(cityId) : "all"}
          onValueChange={(v) => {
            setCityId(v === "all" ? undefined : Number(v));
            setDistrictId(undefined);
          }}
          disabled={!countryId}
        >
          <SelectTrigger className="w-[120px] shrink-0 bg-card border-border/60 h-9 text-xs">
            <SelectValue placeholder={t("filter.city")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filter.allCities")}</SelectItem>
            {cities?.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={districtId ? String(districtId) : "all"}
          onValueChange={(v) => setDistrictId(v === "all" ? undefined : Number(v))}
          disabled={!cityId}
        >
          <SelectTrigger className="w-[130px] shrink-0 bg-card border-border/60 h-9 text-xs">
            <SelectValue placeholder={t("filter.district")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filter.allDistricts")}</SelectItem>
            {districts?.map((d) => (
              <SelectItem key={d.id} value={String(d.id)}>
                {d.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={sort} onValueChange={setSort}>
          <SelectTrigger className="w-[110px] shrink-0 bg-card border-border/60 h-9 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ListProductsSort.newest}>{t("sort.newest")}</SelectItem>
            <SelectItem value={ListProductsSort.popular}>{t("sort.popular")}</SelectItem>
            <SelectItem value={ListProductsSort.price_asc}>{t("sort.priceAsc")}</SelectItem>
            <SelectItem value={ListProductsSort.price_desc}>{t("sort.priceDesc")}</SelectItem>
          </SelectContent>
        </Select>

        {(countryId || cityId || districtId || search) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-9 shrink-0 text-xs text-muted-foreground"
            onClick={() => {
              setSearch("");
              setCountryId(undefined);
              setCityId(undefined);
              setDistrictId(undefined);
            }}
          >
            <X className="w-3 h-3 mr-1" />
            {t("filter.clear")}
          </Button>
        )}
      </div>

      {/* Map view */}
      {mapActive && (
        <div className="mt-2 pb-4">
          {isLoading ? (
            <Skeleton className="w-full rounded-2xl bg-card" style={{ height: 420 }} />
          ) : visibleProducts.filter((p) => p.lat != null && p.lng != null).length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16 text-muted-foreground">
              <Map className="w-10 h-10 mb-3 opacity-40" />
              <p className="font-mono text-sm">{t("catalog.noPins")}</p>
            </div>
          ) : (
            <Suspense fallback={<Skeleton className="w-full rounded-2xl bg-card" style={{ height: 420 }} />}>
              <DropsMapView
                products={visibleProducts}
                userLat={userLat}
                userLng={userLng}
                fallbackCenter={(() => {
                  const pts = visibleProducts.filter((p) => p.lat != null && p.lng != null);
                  if (pts.length === 0) return undefined;
                  const avgLat = pts.reduce((s, p) => s + p.lat!, 0) / pts.length;
                  const avgLng = pts.reduce((s, p) => s + p.lng!, 0) / pts.length;
                  return [avgLat, avgLng] as [number, number];
                })()}
              />
            </Suspense>
          )}
        </div>
      )}

      {/* List view */}
      {!mapActive && (
        <>
          {isLoading && (
            <div className="grid grid-cols-2 gap-3 mt-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="aspect-[3/4] rounded-2xl bg-card" />
              ))}
            </div>
          )}

          {!isLoading && visibleProducts.length === 0 && teaserProducts.length === 0 && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16 text-muted-foreground">
              <Flame className="w-10 h-10 mb-3 opacity-40" />
              <p className="font-mono text-sm">
                {nearbyActive ? t("catalog.noNearby") : t("catalog.empty")}
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 mt-2 pb-4">
            {visibleProducts.map((p, i) => {
              const finalPrice = p.price * (1 - (p.discountPercent ?? 0) / 100);
              const low = p.quantityRemaining <= 3;
              const dist = (p as typeof p & { distanceM?: number }).distanceM;
              return (
                <Link key={p.id} href={`/product/${p.id}`}>
                  <div
                    className="group relative rounded-2xl overflow-hidden bg-card border border-border/50 animate-in fade-in slide-in-from-bottom-4 duration-500 fill-mode-both"
                    style={{ animationDelay: `${i * 60}ms` }}
                  >
                    <div className="relative aspect-square overflow-hidden bg-black/40">
                      <img
                        src={storageUrl(p.images[0] ?? "")}
                        alt={p.title}
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                      />
                      <div className="absolute top-2 left-2 flex flex-col items-start gap-1">
                        {p.freeClaimable && (
                          <div className="bg-emerald-500 text-white text-[10px] font-black px-2 py-1 rounded-full flex items-center gap-1">
                            🎁 {t("catalog.freeDrop")}
                          </div>
                        )}
                        {(p.discountPercent ?? 0) > 0 && (
                          <div className="bg-primary text-primary-foreground text-[10px] font-black px-2 py-1 rounded-full">
                            -{p.discountPercent}%
                          </div>
                        )}
                      </div>
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          wishlist.toggle(p.id);
                        }}
                        className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center"
                      >
                        <Heart
                          className={`w-4 h-4 transition-colors ${wishlist.has(p.id) ? "fill-primary text-primary" : "text-white"}`}
                        />
                      </button>
                      {low && (
                        <div className="absolute bottom-2 left-2 bg-destructive/90 text-white text-[9px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full animate-pulse">
                          {t("catalog.lowStock")} · {p.quantityRemaining}
                        </div>
                      )}
                      {dist != null && (
                        <div className="absolute bottom-2 right-2 bg-black/60 backdrop-blur-sm text-white text-[9px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Navigation className="w-2.5 h-2.5" />
                          {formatDistance(t, dist)}
                        </div>
                      )}
                    </div>
                    <div className="p-3 space-y-1">
                      <p className="font-bold text-sm leading-tight truncate">{p.title}</p>
                      <div className="flex items-center gap-1 text-[11px] text-muted-foreground truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{p.districtName}, {p.cityName}</span>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="font-mono font-bold text-primary">
                          {formatPrice(finalPrice)} {p.currency}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {p.purchaseCount} {t("catalog.sold")}
                        </span>
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}

            {/* Teaser cards rendered after regular products */}
            {teaserProducts.map((p) => (
              <TeaserCard key={`teaser-${p.id}`} product={p} t={t} />
            ))}
          </div>
        </>
      )}
      </div>
    </div>
  );
}
