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
 *     /go/dp/<ASIN>     ->  https://www.amazon.com/dp/<ASIN>
 *     /go/s?k=<query>   ->  https://www.amazon.com/s?k=<query>

 * As of 2026-12-08 no tracking tag is attached - see AMAZON_TAG below.
 *
 * Anything else returns 404. The destination host is a hardcoded constant and
 * is never taken from user input, so this cannot be abused as an open
 * redirect - that matters because an open redirect under our own domain would
 * be a far worse problem than the one we are fixing.
 */

/**
 * TRACKING DISABLED 2026-12-08.
 *
 * The /go/ gateway (bot screening, HEAD never redirected, no affiliate URL in
 * the HTML) cut the harvestable surface to zero, and clicks still climbed to
 * ~2,000 with no orders behind them. Since sustained zero-conversion click
 * volume is what puts the whole Associates account at risk - including the
 * sibling sites that actually earn - the tag is no longer attached to any
 * outbound link. Links still work and still pass through this Function, so
 * screening and the click log stay intact; Amazon simply attributes nothing
 * to us, so no click can be counted against the account.
 *
 * To re-enable, set AMAZON_TAG back to the Associates id. withTag() picks it
 * up automatically and nothing else needs to change.
 */
const AMAZON_TAG = "";
const AMAZON_ORIGIN = "https://www.amazon.com";

/**
 * Append the Associates tag only when one is configured. With AMAZON_TAG
 * empty this returns the URL untouched, so no `tag=` ever reaches Amazon -
 * not even an empty `tag=`, which would still be a tracked request shape.
 */
function withTag(url: string): string {
  if (!AMAZON_TAG) return url;
  return url + (url.includes("?") ? "&" : "?") + `tag=${AMAZON_TAG}`;
}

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
    return withTag(`${AMAZON_ORIGIN}/dp/${asin}`);
  }

  if (segments[0] === "s" && segments.length === 1) {
    const k = url.searchParams.get("k");
    if (!k || !SEARCH_RE.test(k)) return null;
    return withTag(`${AMAZON_ORIGIN}/s?k=${encodeURIComponent(k)}`);
  }

  return null;
}

/**
 * Bot patterns. A real browser's user-agent never contains any of these, so
 * the list is deliberately conservative - a false positive here costs a real
 * reader their purchase, which is far worse than letting one crawler through.
 *
 * Note on why we match user-agents at all: `cf.botManagement.score` is an
 * Enterprise feature and `cf.verifiedBotCategory` is only populated for bots
 * Cloudflare has itself verified, so on this plan neither is reliably
 * present. We use them when they are there and fall back to this list when
 * they are not, rather than depending on a signal we may not be getting.
 */
const BOT_UA_RE =
  /bot|crawler|crawling|spider|scraper|slurp|headless|phantomjs|puppeteer|playwright|selenium|curl\/|wget|python-requests|python-urllib|aiohttp|httpx|scrapy|go-http-client|java\/|okhttp|libwww-perl|axios\/|node-fetch|got\/|archive\.org_bot|ia_archiver|facebookexternalhit|preview|fetch|monitor|uptime|validator|lighthouse/i;

type Verdict = {
  /** Why the request was allowed or blocked, recorded in the click log. */
  reason: string;
  blocked: boolean;
};

/**
 * Decide whether a request is a real reader clicking through to Amazon.
 *
 * Blocked requests get a 403 and are NEVER redirected, so Amazon never sees
 * the request and never counts a click for it. That is the whole point: the
 * click log alone explained the spike after the fact, this stops it.
 */
function screen(request: Request): Verdict {
  const cf = (request as Request & { cf?: Record<string, unknown> }).cf;

  const verified = cf?.verifiedBotCategory;
  if (typeof verified === "string" && verified.length > 0) {
    return { reason: `verified-bot:${verified}`, blocked: true };
  }

  const bm = cf?.botManagement as { score?: number } | undefined;
  if (typeof bm?.score === "number" && bm.score <= 30) {
    return { reason: `bot-score:${bm.score}`, blocked: true };
  }

  const ua = request.headers.get("user-agent") ?? "";
  // A browser always sends a user-agent; an empty or stub one is automation.
  if (ua.trim().length < 20) return { reason: "ua-missing", blocked: true };
  if (BOT_UA_RE.test(ua)) return { reason: "ua-bot-pattern", blocked: true };

  return { reason: typeof bm?.score === "number" ? `bot-score:${bm.score}` : "allowed", blocked: false };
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
  const verdict = screen(request);
  const destination = segments.join("/");

  // Every request is logged, allowed or blocked. The blocked rows are the
  // evidence: they are a per-click record of how much of the traffic hitting
  // these links is automated, which is what we would have to show Amazon.
  const record = {
    type: "affiliate_click",
    destination,
    outcome: verdict.blocked ? "blocked" : "redirected",
    reason: verdict.reason,
    userAgent: userAgent.slice(0, 256),
    referer: referer.slice(0, 256),
    country: request.headers.get("cf-ipcountry") ?? "",
  };

  if (env.AFFILIATE_CLICKS) {
    env.AFFILIATE_CLICKS.writeDataPoint({
      // indexes takes a single value and is what the dataset is sampled by,
      // so it holds the outcome - the dimension that matters when
      // reconstructing what a click spike was actually made of.
      indexes: [record.outcome],
      blobs: [record.destination, record.reason, record.userAgent, record.referer, record.country],
      doubles: [1],
    });
  } else {
    console.log(JSON.stringify(record));
  }

  if (verdict.blocked) {
    // 403 and no Location header: the request stops here and never reaches
    // Amazon, so no affiliate click is registered for it.
    return new Response("Automated traffic is not forwarded to Amazon.", {
      status: 403,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      // 302 rather than 301: a permanent redirect would be cached by browsers
      // and intermediaries, and a cached click never reaches this Function,
      // which would silently put a hole in both the screening and the log.
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      // Do not leak which guide page a reader came from to Amazon.
      "Referrer-Policy": "no-referrer",
    },
  });
};

/**
 * HEAD is never a human clicking through to buy something. It is what broken
 * link checkers, SEO auditors and preview fetchers use, and those are a
 * documented cause of phantom Amazon Associates clicks - a weekly link audit
 * across 160,000 affiliate links would register 160,000 of them.
 *
 * So HEAD is answered here directly and is NEVER redirected: the Location
 * header is absent, so nothing is ever forwarded to Amazon and no click can
 * be counted.
 *
 * It returns 204 rather than falling through. Without a handler Pages serves
 * the static-asset 404, which would make every link checker report all
 * 160,000 affiliate links as broken - noise that would bury a real broken
 * link. 204 tells a checker the URL is fine while still going nowhere.
 */
export const onRequestHead: (context: {
  request: Request;
  params: { path?: string | string[] };
  env: Env;
}) => Response = ({ request, params }) => {
  const url = new URL(request.url);
  const raw = params.path;
  const segments = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(Boolean);

  // Still validate, so a checker is told the truth about a genuinely bad link.
  if (!resolveTarget(segments, url)) return notFound();

  return new Response(null, {
    status: 204,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
};
