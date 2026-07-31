/**
 * Shop branding utilities.
 *
 * Fetches /settings/shop once on load and injects CSS custom-property overrides
 * into the document so the rest of the app picks up the owner's chosen colours
 * and shop name without per-component changes.
 */

import { useEffect } from "react";
import { useGetShopSettings } from "@workspace/api-client-react";
import type { ShopSettings } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Hex → HSL conversion (needed to update the shadcn/ui --primary variable)
// ---------------------------------------------------------------------------

/** Returns "H S% L%" string for a CSS HSL value without the hsl() wrapper. */
export function hexToHsl(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }

  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

// ---------------------------------------------------------------------------
// Defaults (must match the server-side BRAND_DEFAULTS)
// ---------------------------------------------------------------------------

export const BRAND_DEFAULTS: ShopSettings = {
  shopName: "PikaDrop",
  logoUrl: "",
  primaryHex: "#f5a000",
  bgFrom: "#0a0a0a",
  bgTo: "#1a1000",
  bgAngle: 135,
};

// ---------------------------------------------------------------------------
// DOM application
// ---------------------------------------------------------------------------

export function applyBranding(s: ShopSettings) {
  const root = document.documentElement;

  // Primary colour — update both light and dark mode CSS variables
  const hsl = hexToHsl(s.primaryHex);
  root.style.setProperty("--primary", hsl);
  root.style.setProperty("--primary-foreground", "0 0% 4%");

  // Background gradient
  const gradient = `linear-gradient(${s.bgAngle}deg, ${s.bgFrom}, ${s.bgTo})`;
  root.style.setProperty("--brand-bg-gradient", gradient);

  // Document title
  if (s.shopName) {
    document.title = s.shopName;
  }
}

// ---------------------------------------------------------------------------
// React hook
// ---------------------------------------------------------------------------

/** Fetches shop settings once and applies branding to the DOM.
 *  Call this once at the root of the app. */
export function useBranding() {
  const { data } = useGetShopSettings();

  useEffect(() => {
    applyBranding(data ?? BRAND_DEFAULTS);
  }, [data]);

  return data ?? BRAND_DEFAULTS;
}
