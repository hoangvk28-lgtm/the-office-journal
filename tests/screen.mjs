import { onRequestGet } from "./go.mjs";
const env = {};
function call(ua, cf) {
  const url = new URL("https://www.theofficejournal.com/go/dp/B08HN37XC1");
  const req = new Request(url, { headers: ua === null ? {} : { "user-agent": ua } });
  if (cf) Object.defineProperty(req, "cf", { value: cf });
  return onRequestGet({ request: req, params: { path: ["dp", "B08HN37XC1"] }, env });
}

// Real browser UAs - every one of these MUST be redirected.
const humans = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0",
  "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1",
];

// Bots seen in this project's own robots.txt and access patterns.
const bots = [
  "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
  "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)",
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.0; +https://openai.com/gptbot",
  "Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  "Mozilla/5.0 (compatible; MJ12bot/v1.4.8; http://mj12bot.com/)",
  "Mozilla/5.0 (compatible; DotBot/1.2; +https://opensiteexplorer.org/dotbot)",
  "Mozilla/5.0 (compatible; Barkrowler/0.9; +https://babbar.tech/crawler)",
  "ia_archiver (+http://www.alexa.com/site/help/webmasters)",
  "Mozilla/5.0 (compatible; archive.org_bot +http://archive.org/details/archive.org_bot)",
  "curl/8.5.0",
  "Wget/1.21.4",
  "python-requests/2.31.0",
  "Scrapy/2.11.0 (+https://scrapy.org)",
  "Go-http-client/2.0",
  "axios/1.6.2",
  "node-fetch/1.0",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
];

let fail = 0;
for (const ua of humans) {
  const r = call(ua);
  if (r.status !== 302) { console.log("FAIL human blocked:", ua.slice(0, 60)); fail++; }
}
console.log(`real browsers redirected: ${humans.length - fail}/${humans.length}`);

let bf = 0;
for (const ua of bots) {
  const r = call(ua);
  if (r.status !== 403 || r.headers.get("location")) { console.log("FAIL bot allowed:", ua.slice(0, 60)); bf++; }
}
console.log(`bots blocked:             ${bots.length - bf}/${bots.length}`);

let ef = 0;
const edge = [
  [null, 403, "no user-agent header"],
  ["", 403, "empty user-agent"],
  ["Mozilla/5.0", 403, "stub user-agent"],
];
for (const [ua, want, label] of edge) {
  const r = call(ua);
  if (r.status !== want) { console.log(`FAIL ${label}: ${r.status}`); ef++; }
}
console.log(`edge cases:               ${edge.length - ef}/${edge.length}`);

// Cloudflare signals, when the plan does provide them.
let cf = 0;
if (call(humans[0], { verifiedBotCategory: "Search Engine Crawler" }).status !== 403) { console.log("FAIL verifiedBotCategory ignored"); cf++; }
if (call(humans[0], { botManagement: { score: 5 } }).status !== 403) { console.log("FAIL low bot score ignored"); cf++; }
if (call(humans[0], { botManagement: { score: 95 } }).status !== 302) { console.log("FAIL high bot score blocked"); cf++; }
console.log(`cloudflare signals:       ${3 - cf}/3`);

const total = fail + bf + ef + cf;
if (total) process.exitCode = 1;

// HEAD must never redirect: it is what link checkers use, and a forwarded
// HEAD would register an Amazon click for every link audited.
{
  const { onRequestHead } = await import("./go.mjs");
  let hf = 0;
  const good = onRequestHead({
    request: new Request("https://www.theofficejournal.com/go/dp/B08HN37XC1", { method: "HEAD" }),
    params: { path: ["dp", "B08HN37XC1"] },
    env: {},
  });
  if (good.status !== 204 || good.headers.get("location")) { console.log("FAIL HEAD valid:", good.status, good.headers.get("location")); hf++; }
  const bad = onRequestHead({
    request: new Request("https://www.theofficejournal.com/go/dp/SHORT", { method: "HEAD" }),
    params: { path: ["dp", "SHORT"] },
    env: {},
  });
  if (bad.status !== 404) { console.log("FAIL HEAD invalid:", bad.status); hf++; }
  console.log(`HEAD handling:            ${2 - hf}/2`);
  if (hf) process.exitCode = 1;
}

console.log(process.exitCode ? "\nFAILURES" : "\nALL PASS");
