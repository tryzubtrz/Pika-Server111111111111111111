import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** An object-storage objectPath (`/objects/...`) becomes a servable URL through
 *  the API storage route. Absolute URLs (legacy products) pass through unchanged. */
export function storageUrl(path: string): string {
  return path.startsWith("/objects/") ? `/api/storage${path}` : path;
}

/** Format a fiat price exactly as entered: keep cents when present (1.2 -> "1.20"),
 *  drop them for whole amounts (50 -> "50"). Never rounds away the cents. */
export function formatPrice(value: number | string): string {
  const n = typeof value === "string" ? Number(value) : value
  if (!Number.isFinite(n)) return String(value)
  const rounded = Math.round(n * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
}
