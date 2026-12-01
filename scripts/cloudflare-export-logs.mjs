#!/usr/bin/env node
/**
 * Export Cloudflare traffic analytics to a local file, for the record.
 *
 * Why this exists
 * ---------------
 * Affiliate click counts can spike from crawler traffic while real sessions
 * stay flat. GA4 is JavaScript, so crawlers never appear there - the only
 * place that shows what actually hit the site is Cloudflare. That export is
 * the evidence if the traffic is ever queried.
 *
 * It is time-limited: adaptive analytics datasets retain roughly 31 days on
 * the Free plan. The 2026-11-27 crawl surge falls out of the window around
 * the end of December 2026. Run this and keep the output somewhere durable.
 *
 *   export CF_API_TOKEN=...     # needs Zone | Analytics | Read
 *   export CF_ZONE_ID=...
 *
 *   node scripts/cloudflare-export-logs.mjs                       # last 30 days
 *   node scripts/cloudflare-export-logs.mjs 2026-11-25 2026-12-02 # explicit range
 *
 * Writes reports/cloudflare-traffic-<from>-to-<to>.json, which holds the raw
 * API response as returned - do not hand-edit it, its value as evidence is
 * that it is unmodified.
 */

import { mkdirSync, writeFileSync } from "node:fs";

const TOKEN = process.env.CF_API_TOKEN;
const ZONE = process.env.CF_ZONE_ID;

if (!TOKEN || !ZONE) {
  console.error("CF_API_TOKEN and CF_ZONE_ID must both be set. See the header of this file.");
  process.exit(1);
}

const day = (d) => d.toISOString().slice(0, 10);
const today = new Date();
const defaultFrom = new Date(today.getTime() - 30 * 86400_000);

const from = process.argv[2] || day(defaultFrom);
const to = process.argv[3] || day(today);

/**
 * Two groupings, because they answer different questions:
 *   byBot   - how much of the traffic Cloudflare itself classified as a bot
 *   byAgent - which crawlers specifically, by user-agent
 * The second is what makes the case concrete ("AhrefsBot, 40,000 requests"),
 * the first is what makes it credible, since it is Cloudflare's own call.
 */
const query = `
query Traffic($zone: String!, $from: Date!, $to: Date!) {
  viewer {
    zones(filter: { zoneTag: $zone }) {
      byDay: httpRequests1dGroups(
        limit: 100
        filter: { date_geq: $from, date_leq: $to }
        orderBy: [date_ASC]
      ) {
        dimensions { date }
        sum { requests pageViews bytes threats }
        uniq { uniques }
      }
      byAgent: httpRequestsAdaptiveGroups(
        limit: 200
        filter: { date_geq: $from, date_leq: $to }
        orderBy: [count_DESC]
      ) {
        count
        dimensions {
          userAgent
          clientRequestHTTPHost
          edgeResponseStatus
        }
      }
    }
  }
}`;

console.log(`Exporting Cloudflare analytics for ${from} .. ${to}`);

const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${TOKEN}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ query, variables: { zone: ZONE, from, to } }),
});

const json = await res.json();

if (json.errors?.length) {
  console.error("GraphQL returned errors:");
  for (const e of json.errors) console.error(`  - ${e.message}`);
  console.error(
    "\nIf these are field errors, the dataset is not available on this plan - " +
      "fall back to the dashboard: Analytics & Logs -> Traffic, and save the " +
      "bot/user-agent breakdown by hand."
  );
  process.exit(1);
}

const zone = json.data?.viewer?.zones?.[0];
if (!zone) {
  console.error("No zone returned - check CF_ZONE_ID and the token's zone scope.");
  process.exit(1);
}

mkdirSync("reports", { recursive: true });
const out = `reports/cloudflare-traffic-${from}-to-${to}.json`;
writeFileSync(out, JSON.stringify(json, null, 2));

const days = zone.byDay ?? [];
const agents = zone.byAgent ?? [];
const total = days.reduce((n, d) => n + (d.sum?.requests ?? 0), 0);

console.log(`\nWrote ${out}`);
console.log(`  ${days.length} days, ${total.toLocaleString()} requests total`);

if (days.length) {
  const peak = [...days].sort((a, b) => (b.sum?.requests ?? 0) - (a.sum?.requests ?? 0))[0];
  console.log(`  busiest day: ${peak.dimensions.date} with ${peak.sum.requests.toLocaleString()} requests`);
}

if (agents.length) {
  console.log(`\n  top user-agents by request count:`);
  for (const a of agents.slice(0, 15)) {
    const ua = (a.dimensions?.userAgent ?? "(none)").slice(0, 80);
    console.log(`    ${String(a.count).padStart(9)}  ${ua}`);
  }
}

console.log(
  `\nKeep this file somewhere durable - Cloudflare drops the underlying data ` +
    `after about 31 days on the Free plan.`
);
