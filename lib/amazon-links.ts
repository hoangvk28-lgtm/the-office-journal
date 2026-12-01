import { amazonSearchHref } from "@/lib/affiliate";

// Values are same-origin `/go/s?k=...` paths, not amazon.com URLs - see the
// comment on affiliateHref() in lib/affiliate.ts for why no affiliate URL is
// allowed to appear in served HTML.

export const amazonSearchLinks: Record<string, string> = {
  "desk-setup":         amazonSearchHref("desk setup essentials"),
  "dorm-essentials":    amazonSearchHref("dorm room essentials"),
  "small-room-storage": amazonSearchHref("small room storage"),
  "compact-home-office":amazonSearchHref("compact home office setup"),
  "budget-finds":       amazonSearchHref("budget desk accessories"),
  "desk-lamps":         amazonSearchHref("desk lamp for small desk"),
  "monitor-stands":     amazonSearchHref("monitor stand for desk"),
  "laptop-stands":      amazonSearchHref("foldable laptop stand"),
  "cable-management":   amazonSearchHref("cable management for desk"),
  "under-bed-storage":  amazonSearchHref("under bed storage bins"),
  "bedside-caddies":    amazonSearchHref("bedside caddy"),
  "monitor-stands-small-desks": amazonSearchHref("monitor stand for desk"),
  "laptop-stands-small-desks":  amazonSearchHref("foldable laptop stand"),
  "desk-lamps-small-desks":     amazonSearchHref("desk lamp for small desk"),
  "cable-management-dorm":      amazonSearchHref("cable management for desk"),
  "under-bed-storage-small-rooms": amazonSearchHref("under bed storage bins"),
  "bedside-caddies-students":   amazonSearchHref("bedside caddy"),
};

export const heroChipLinks = [
  { label: "Desk Lamps",       href: amazonSearchHref("desk lamps") },
  { label: "Monitor Stands",   href: amazonSearchHref("monitor stand") },
  { label: "Laptop Stands",    href: amazonSearchHref("laptop stand") },
  { label: "Under-Bed Storage",href: amazonSearchHref("under bed storage") },
  { label: "Cable Management", href: amazonSearchHref("cable management") },
  { label: "Bedside Caddies",  href: amazonSearchHref("bedside caddy") },
];
