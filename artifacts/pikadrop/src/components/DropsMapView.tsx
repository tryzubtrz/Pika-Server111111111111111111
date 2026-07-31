import "leaflet/dist/leaflet.css";
import { useEffect } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import { Link } from "wouter";
import L from "leaflet";
import type { Product } from "@workspace/api-client-react";
import { formatPrice } from "../lib/utils";
import { useI18n } from "../lib/i18n";

/** Imperatively re-centers the map whenever the target changes. */
function MapCenterUpdater({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center, map.getZoom(), { animate: true });
  }, [map, center[0], center[1]]);
  return null;
}

/**
 * Deterministic polar jitter — stable across reloads but never reveals the true stash.
 * Uses polar coordinates (seeded angle + seeded radius in [300, 500] m) so the
 * radial displacement is always ≥ 300 m, regardless of angle.
 */
function jitterCoord(lat: number, lng: number, productId: number): [number, number] {
  // Two independent LCG steps to get angle and radius
  const s1 = ((productId * 1664525 + 1013904223) >>> 0);
  const s2 = ((s1 * 1664525 + 1013904223) >>> 0);
  const angle = (s1 / 0x100000000) * 2 * Math.PI;          // [0, 2π)
  const radiusM = 300 + (s2 / 0x100000000) * 200;           // [300, 500) m
  const latDelta = (radiusM * Math.cos(angle)) / 111_000;
  const lngDelta = (radiusM * Math.sin(angle)) / (111_000 * Math.cos((lat * Math.PI) / 180));
  return [lat + latDelta, lng + lngDelta];
}

function makeDropIcon() {
  return L.divIcon({
    className: "",
    html: `<div style="width:24px;height:24px;background:#a855f7;border:2px solid #fff;border-radius:50% 50% 50% 0;transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,0.4);"></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 24],
    popupAnchor: [0, -28],
  });
}

interface Props {
  products: Product[];
  /** User geolocation (highest priority center). */
  userLat?: number;
  userLng?: number;
  /**
   * Fallback center — caller should pass the centroid of currently-filtered
   * products as a proxy for the selected city centroid.
   */
  fallbackCenter?: [number, number];
}

const DEFAULT_CENTER: [number, number] = [48.5, 24.0];
const DEFAULT_ZOOM = 11;

export default function DropsMapView({ products, userLat, userLng, fallbackCenter }: Props) {
  const { t } = useI18n();
  const dropIcon = makeDropIcon();

  const withCoords = products.filter((p) => p.lat != null && p.lng != null);

  const center: [number, number] =
    userLat != null && userLng != null
      ? [userLat, userLng]
      : fallbackCenter ?? DEFAULT_CENTER;

  return (
    <div className="w-full rounded-2xl overflow-hidden border border-border/50" style={{ height: 420 }}>
      <MapContainer
        center={center}
        zoom={DEFAULT_ZOOM}
        style={{ width: "100%", height: "100%" }}
        scrollWheelZoom={false}
      >
        <MapCenterUpdater center={center} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {withCoords.map((p) => {
          const [jLat, jLng] = jitterCoord(p.lat!, p.lng!, p.id);
          const finalPrice = p.price * (1 - (p.discountPercent ?? 0) / 100);
          return (
            <Marker key={p.id} position={[jLat, jLng]} icon={dropIcon}>
              <Popup>
                <div style={{ minWidth: 140 }}>
                  <p style={{ fontWeight: 700, fontSize: 13, margin: "0 0 2px" }}>{p.title}</p>
                  <p style={{ fontSize: 11, color: "#888", margin: "0 0 4px" }}>
                    {p.districtName}, {p.cityName}
                  </p>
                  <p style={{ fontWeight: 700, fontSize: 13, color: "#a855f7", margin: "0 0 6px" }}>
                    {formatPrice(finalPrice)} {p.currency}
                  </p>
                  <Link
                    href={`/product/${p.id}`}
                    style={{ fontSize: 12, fontWeight: 700, color: "#a855f7", textDecoration: "underline" }}
                  >
                    {t("catalog.mapView")} →
                  </Link>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}
