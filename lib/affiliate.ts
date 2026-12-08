/**
 * Associates tracking tag. EMPTY as of 2026-12-08: tracking is disabled
 * site-wide because click volume kept climbing to ~2,000/day with no orders
 * behind it even after the /go/ gateway removed every harvestable affiliate
 * URL and started blocking automated traffic. Sustained zero-conversion
 * clicks are what Amazon flags as invalid traffic, and the account is shared
 * with sites that do earn, so no link attributes anything to us for now.
 *
 * Re-enabling means setting this AND the AMAZON_TAG constant in
 * functions/go/[[path]].ts (the Function cannot import from here).
 */
export const AMAZON_TAG = "";

/**
 * Canonical, UNTAGGED product URL for an ASIN (e.g. "B076HCCQZQ").
 *
 * The tracking tag is deliberately absent: it is attached server-side by
 * functions/go/[[path]].ts. Stored data and client-component props therefore
 * never carry a tagged URL, which matters because Next serializes those props
 * into the inline RSC payload embedded in every HTML page - a tagged URL
 * there would be crawlable even when the rendered href is already /go/.
 *
 * Use affiliateHrefForAsin() for anything rendered as an href.
 */
export function buildAmazonUrl(asin: string): string {
  return `https://www.amazon.com/dp/${asin}`;
}

/**
 * Affiliate links are never emitted as bare amazon.com URLs. Every one is
 * rendered as a same-origin `/go/...` path that the Cloudflare Pages Function
 * in `functions/go/[[path]].ts` turns into a 302 redirect to the real tagged
 * Amazon URL.
 *
 * Why
 * ---
 * Rendering ~321,000 tagged amazon.com URLs across ~5,800 pages meant any
 * crawler that follows outbound links registered thousands of Amazon
 * Associates CLICKS with zero orders - the exact pattern Amazon flags as
 * "invalid / artificially generated traffic". rel="nofollow sponsored" is
 * only a hint, and a crawler that ignores it still costs a click.
 *
 * Routing through `/go/` does two things at once:
 *  1. No affiliate URL appears in the HTML at all, so there is nothing for a
 *     crawler to harvest. `/go/` is disallowed in robots.txt and the redirect
 *     carries `X-Robots-Tag: noindex, nofollow`.
 *  2. Every click now passes through our own infrastructure, where the
 *     user-agent is logged. That turns "we believe those clicks were bots"
 *     into a per-click record we can actually show Amazon if asked.
 */
export const AFFILIATE_PREFIX = "/go";

/** Amazon ASINs are exactly 10 uppercase alphanumerics. */
const ASIN_RE = /^[A-Z0-9]{10}$/;

/**
 * Convert an Amazon URL into its same-origin `/go/...` equivalent.
 *
 * Only the two shapes this site actually links to are mapped:
 *   https://www.amazon.com/dp/<ASIN>?...   ->  /go/dp/<ASIN>
 *   https://www.amazon.com/s?k=<query>     ->  /go/s?k=<query>
 *
 * The tracking tag is deliberately NOT carried in the path - the Function
 * attaches it server-side, so the tag never appears in any served HTML and
 * rotating it later means editing AMAZON_TAG alone.
 *
 * Anything else (a non-Amazon URL, an unparseable string, an Amazon URL in a
 * shape we do not map) is returned unchanged, so a stray link degrades to its
 * previous direct-link behaviour rather than breaking.
 */
export function affiliateHref(url: string): string {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    if (!/(^|\.)amazon\.[a-z.]+$/i.test(parsed.hostname)) return url;

    const dp = parsed.pathname.match(/\/(?:dp|gp\/product)\/([A-Za-z0-9]{10})/);
    if (dp && ASIN_RE.test(dp[1].toUpperCase())) {
      return `${AFFILIATE_PREFIX}/dp/${dp[1].toUpperCase()}`;
    }

    if (parsed.pathname === "/s") {
      const k = parsed.searchParams.get("k");
      if (k) return `${AFFILIATE_PREFIX}/s?k=${encodeURIComponent(k)}`;
    }

    return url;
  } catch {
    return url;
  }
}

/** `/go/` link for an Amazon keyword search, built from the raw query text. */
export function amazonSearchHref(query: string): string {
  return `${AFFILIATE_PREFIX}/s?k=${encodeURIComponent(query)}`;
}

/** `/go/` link for a known ASIN. */
export function affiliateHrefForAsin(asin: string): string {
  return `${AFFILIATE_PREFIX}/dp/${asin.toUpperCase()}`;
}

/**
 * Historical name, kept so the existing call sites that render a stored
 * amazonUrl/affiliateUrl keep working. It no longer appends a tag - it now
 * routes through `/go/`, where the tag is applied server-side.
 */
export function withAmazonTag(url: string): string {
  return affiliateHref(url);
}

export const DISCLOSURE_SHORT =
  "The Office Journal earns a small commission on qualifying Amazon purchases at no extra cost to you.";

export const DISCLOSURE_FULL =
  "The Office Journal is a participant in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for sites to earn advertising fees by advertising and linking to Amazon.com. When you click a product link and make a purchase, we may earn a small commission at no additional cost to you. Our editorial opinions are independent and are never influenced by affiliate relationships.";
