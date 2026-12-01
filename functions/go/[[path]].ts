/**
 * Affiliate click gateway.
 *
 * Every outbound Amazon link on the site is rendered as `/go/...` (see
 * `affiliateHref()` in `lib/affiliate.ts`) and resolved here into a 302
 * redirect to the real tagged Amazon URL.
 *
 * This exists for two reasons, in order of importance:
 *
 *  1. EVIDENCE. Direct amazon.com links never touch our infrastructure, so
 *     when Amazon Associates reported ~1,000 clicks in a day against almost
 *     no real traffic, there was no way to show who had actually clicked.
 *     Routing through here logs the user-agent of every single click, which
 *     is the difference between asserting "those were crawlers" and proving
 *     it.
 *
 *  2. SUPPRESSION. No affiliate URL appears in the served HTML at all, so a
 *     crawler has nothing to harvest and follow. `/go/` is disallowed in
 *     robots.txt and every response here carries X-Robots-Tag: noindex,
 *     nofollow.
 *
 * Only two URL shapes are accepted, both validated strictly:
 *
 *     /go/dp/<ASIN>     ->  https://www.amazon.com/dp/<ASIN>?tag=<TAG>
 *     /go/s?k=<query>   ->  https://www.amazon.com/s?k=<query>&tag=<TAG>
 *
 * Anything else returns 404. The destination host is a hardcoded constant and
 * is never taken from user input, so this cannot be abused as an open
 * redirect - that matters because an open redirect under our own domain would
 * be a far worse problem than the one we are fixing.
 */

const AMAZON_TAG = "theofficejournal-20";
const AMAZON_ORIGIN = "https://www.amazon.com";

/** Amazon ASINs are exactly 10 uppercase alphanumerics. */
const ASIN_RE = /^[A-Z0-9]{10}$/;

/**
 * Search queries are re-encoded with encodeURIComponent() into the `k` param
 * of a hardcoded Amazon URL, so no character here can alter the destination
 * and there is nothing to injection-proof against. This check therefore only
 * rejects outright garbage: control characters and absurd lengths.
 *
 * It is deliberately permissive. An earlier, stricter allowlist of "plausible
 * product text" rejected `$`, which silently 404'd 565 of the site's 4,758
 * real search links - every "... under $100" guide.
 */
const SEARCH_RE = /^[^\x00-\x1f\x7f]{1,120}$/;

interface Env {
  /**
   * Optional Workers Analytics Engine binding. When bound in the Cloudflare
   * dashboard (Pages project -> Settings -> Bindings) every click is written
   * as a queryable data point with ~90 days retention, which is what makes
   * the per-click record durable. When it is absent the redirect still works
   * and we fall back to console logging, which Logpush can ship.
   */
  AFFILIATE_CLICKS?: {
    writeDataPoint(event: {
      blobs?: string[];
      doubles?: number[];
      indexes?: string[];
    }): void;
  };
}

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "X-Robots-Tag": "noindex, nofollow" },
  });
}

/**
 * Resolve the `/go/...` path into a real Amazon URL, or null if it does not
 * match one of the two accepted shapes.
 */
function resolveTarget(segments: string[], url: URL): string | null {
  if (segments[0] === "dp" && segments.length === 2) {
    const asin = segments[1].toUpperCase();
    if (!ASIN_RE.test(asin)) return null;
    return `${AMAZON_ORIGIN}/dp/${asin}?tag=${AMAZON_TAG}`;
  }

  if (segments[0] === "s" && segments.length === 1) {
    const k = url.searchParams.get("k");
    if (!k || !SEARCH_RE.test(k)) return null;
    return `${AMAZON_ORIGIN}/s?k=${encodeURIComponent(k)}&tag=${AMAZON_TAG}`;
  }

  return null;
}

/**
 * Cloudflare classifies known crawlers itself, which is stronger evidence
 * than a user-agent string alone because it survives the "they could have
 * faked the UA" objection. `cf.verifiedBotCategory` is set for bots whose
 * identity Cloudflare has verified by reverse DNS.
 */
function classify(request: Request): string {
  const cf = (request as Request & { cf?: Record<string, unknown> }).cf;
  const verified = cf?.verifiedBotCategory;
  if (typeof verified === "string" && verified.length > 0) return verified;
  const score = cf?.botManagement as { score?: number } | undefined;
  if (typeof score?.score === "number") {
    return score.score <= 30 ? "likely-bot" : "likely-human";
  }
  return "unclassified";
}

export const onRequestGet: (context: {
  request: Request;
  params: { path?: string | string[] };
  env: Env;
}) => Response = ({ request, params, env }) => {
  const url = new URL(request.url);
  const raw = params.path;
  const segments = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(Boolean);

  const target = resolveTarget(segments, url);
  if (!target) return notFound();

  const userAgent = request.headers.get("user-agent") ?? "";
  const referer = request.headers.get("referer") ?? "";
  const classification = classify(request);
  const destination = segments.join("/");

  if (env.AFFILIATE_CLICKS) {
    env.AFFILIATE_CLICKS.writeDataPoint({
      // indexes is limited to one value and is what the dataset is sampled
      // by, so it holds the bot/human classification - the dimension that
      // actually matters when reconstructing what a click spike was made of.
      indexes: [classification],
      blobs: [
        destination,
        userAgent.slice(0, 256),
        referer.slice(0, 256),
        request.headers.get("cf-ipcountry") ?? "",
      ],
      doubles: [1],
    });
  } else {
    console.log(
      JSON.stringify({
        type: "affiliate_click",
        destination,
        classification,
        userAgent: userAgent.slice(0, 256),
        referer: referer.slice(0, 256),
        country: request.headers.get("cf-ipcountry") ?? "",
      })
    );
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      // 302 rather than 301: a permanent redirect would be cached by browsers
      // and intermediaries, and a cached click never reaches this Function,
      // which would silently put a hole in the click log.
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      // Do not leak which guide page a reader came from to Amazon.
      "Referrer-Policy": "no-referrer",
    },
  });
};
