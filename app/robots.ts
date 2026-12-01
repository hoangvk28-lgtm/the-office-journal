import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-static";

// SEO / backlink crawlers that harvest outbound links to build link indexes.
// They send no real user traffic back, but every outbound Amazon link they
// follow is billed by Amazon Associates as a CLICK. With ~321,000 tagged
// affiliate links across ~5,800 pages, a single full crawl registers
// thousands of zero-conversion clicks, which is exactly the pattern Amazon
// flags as "invalid / artificially generated traffic". Blocked outright.
const LINK_HARVESTER_BOTS = [
  "AhrefsBot",
  "AhrefsSiteAudit",
  "SemrushBot",
  "SemrushBot-SA",
  "MJ12bot",
  "DotBot",
  "DataForSeoBot",
  "BLEXBot",
  "PetalBot",
  "SeekportBot",
  "Barkrowler",
  "serpstatbot",
  "ZoominfoBot",
  "Sogou web spider",
  "MegaIndex",
  "LinkpadBot",
  "spbot",
  "SiteAuditBot",
  "Screaming Frog SEO Spider",
];

const AI_CRAWLERS = [
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  "Claude-Web",
  "ClaudeBot",
  "Claude-SearchBot",
  "anthropic-ai",
  "PerplexityBot",
  "Google-Extended",
  "Applebot-Extended",
  "Bingbot",
];

const SHARED_ALLOW = [
  "/",
  "/_next/static/",
  "/_next/image",
  "/llms.txt",
  "/llms-full.txt",
  // IndexNow key verification file - must stay fetchable or Bing and
  // Yandex reject every submission from scripts/indexnow.mjs.
  "/a7c91f60c6ae407994153f996878409e.txt",
];

const SHARED_DISALLOW = [
  "/admin",
  "/admin/",
  "/api/admin",
  "/api/admin/",
  "/api/",
  "/_next/",
  // Next.js static export emits an RSC flight payload at <route>.txt next to
  // every <route>.html. Those payloads contain the raw
  // https://www.amazon.com/dp/<ASIN>?tag=... URLs as plain text, with no
  // rel="nofollow sponsored" to suppress them - 5,757 such files currently.
  // Crawlers and AI agents that read them fetch the bare URLs directly, and
  // Amazon counts each fetch as an affiliate click. The payloads exist only
  // for client-side navigation, so no crawler needs them.
  "/*.txt$",
  // Affiliate click gateway (functions/go/[[path]].ts). Nothing here is
  // content: every URL is a redirect to Amazon. Crawling it would recreate
  // exactly the bot-click problem that routing through it was meant to stop.
  "/go/",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        // `allow` entries are longest-match wins for Google and Bing, so the
        // explicit .txt allowances override the `/*.txt$` disallow.
        allow: SHARED_ALLOW,
        disallow: SHARED_DISALLOW,
      },
      // AI crawlers: allow full indexing so content surfaces in AI search
      // results. A named group fully REPLACES the "*" group rather than
      // inheriting from it, so each one must repeat the shared disallows -
      // otherwise these crawlers keep reading the .txt RSC payloads and
      // their raw tagged Amazon URLs.
      ...AI_CRAWLERS.map((userAgent) => ({
        userAgent,
        allow: SHARED_ALLOW,
        disallow: SHARED_DISALLOW,
      })),
      // Bytespider (ByteDance) and CCBot (Common Crawl) crawl aggressively
      // for AI-training data without sending real user traffic back, and were
      // driving a large share of billed ISR Read Units. Blocked outright.
      { userAgent: "Bytespider", disallow: "/" },
      { userAgent: "CCBot", disallow: "/" },
      ...LINK_HARVESTER_BOTS.map((userAgent) => ({ userAgent, disallow: "/" })),
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
