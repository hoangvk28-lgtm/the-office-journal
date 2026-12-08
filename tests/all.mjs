import { onRequestGet } from "./go.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const env = {};
function call(path) {
  const url = new URL(`https://www.theofficejournal.com${path}`);
  const segs = url.pathname.replace(/^\/go\/?/, "").split("/").filter(Boolean);
  const req = new Request(url, {
    headers: {
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
  });
  return onRequestGet({ request: req, params: { path: segs }, env });
}

const dir = fileURLToPath(new URL(".", import.meta.url));
let bad = 0;

const queries = readFileSync(`${dir}/queries.txt`, "utf8").trim().split("\n");
for (const q of queries) {
  const res = call(`/go/s?k=${q}`);
  // No tag is attached as of 2026-12-08, and none must creep back in.
  const loc = res.headers.get("location") ?? "";
  if (res.status !== 302 || !loc.startsWith("https://www.amazon.com/s?k=") || loc.includes("tag=")) {
    if (bad < 5) console.log("FAIL search:", decodeURIComponent(q), res.status);
    bad++;
  }
}
console.log(`search queries: ${queries.length - bad}/${queries.length} redirect correctly`);

const asins = readFileSync(`${dir}/asins.txt`, "utf8").trim().split("\n");
let badA = 0;
for (const a of asins) {
  const res = call(`/go/dp/${a}`);
  if (res.status !== 302 || res.headers.get("location") !== `https://www.amazon.com/dp/${a}`) { badA++; }
}
console.log(`ASIN links:     ${asins.length - badA}/${asins.length} redirect correctly`);

const abuse = ["/go/https://evil.example.com","/go/dp/../../etc","/go/dp/SHORT","/go/s","/go/","/go/dp/B08HN37XC1/x","/go/s?k="];
let badB = 0;
for (const p of abuse) if (call(p).status !== 404) { console.log("FAIL abuse:", p); badB++; }
console.log(`abuse cases:    ${abuse.length - badB}/${abuse.length} correctly rejected`);

console.log(bad + badA + badB === 0 ? "\nALL PASS" : `\n${bad + badA + badB} FAILURES`);
process.exit(bad + badA + badB ? 1 : 0);
