#!/usr/bin/env node
/**
 * Configure the Cloudflare protections that cannot live in this repo.
 *
 * Run it yourself - the token never leaves your machine and is never written
 * anywhere. Everything here is idempotent: re-running it changes nothing.
 *
 *   export CF_API_TOKEN=...          # see "Token" below
 *   export CF_ACCOUNT_ID=...         # dashboard URL, or auto-discovered
 *   export CF_ZONE_ID=...            # Overview page of theofficejournal.com
 *   export CF_PAGES_PROJECT=the-office-journal
 *
 *   node scripts/cloudflare-setup.mjs --dry-run   # show what would change
 *   node scripts/cloudflare-setup.mjs             # apply
 *
 * Token: My Profile -> API Tokens -> Create Token -> Custom token, with
 *   Account | Cloudflare Pages          | Edit
 *   Account | Account Analytics         | Read
 *   Zone    | Zone WAF                  | Edit     (rate limiting rule)
 *   Zone    | Zone Settings             | Edit     (Bot Fight Mode)
 *   Zone    | Analytics                 | Read     (log export)
 * scoped to this account and this zone only.
 *
 * What it does, and why each one:
 *
 *  1. Analytics Engine binding AFFILIATE_CLICKS on the Pages project.
 *     functions/go/[[path]].ts writes one data point per affiliate click.
 *     Without the binding it falls back to console.log, which is not durable
 *     - and that log is the evidence if Amazon ever queries the traffic.
 *
 *  2. Rate limiting rule on /go/*. A real reader never opens 20 affiliate
 *     links in a minute; a script aimed at burning your click count does.
 *     This is the defence against a competitor deliberately generating
 *     clicks, which a JavaScript-based bot blocker cannot do anything about
 *     because the bots never execute JavaScript.
 *
 *  3. Bot Fight Mode. Challenges known bots before they ever reach the
 *     Function - a second layer in front of the gateway's own screening.
 */

const API = "https://api.cloudflare.com/client/v4";
const DRY = process.argv.includes("--dry-run");

const TOKEN = process.env.CF_API_TOKEN;
const PROJECT = process.env.CF_PAGES_PROJECT || "the-office-journal";
let ACCOUNT = process.env.CF_ACCOUNT_ID;
let ZONE = process.env.CF_ZONE_ID;

if (!TOKEN) {
  console.error("CF_API_TOKEN is not set. See the header of this file.");
  process.exit(1);
}

const DATASET = "affiliate_clicks";
const BINDING = "AFFILIATE_CLICKS";
const RULE_DESC = "Rate limit affiliate click gateway (/go/*)";

async function cf(path, { method = "GET", body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json;
  try {
    json = await res.json();
  } catch {
    throw new Error(`${method} ${path} -> ${res.status}, response was not JSON`);
  }
  if (!json.success) {
    const errs = (json.errors || []).map((e) => `${e.code} ${e.message}`).join("; ");
    throw new Error(`${method} ${path} -> ${res.status}: ${errs || "unknown error"}`);
  }
  return json.result;
}

function say(step, msg) {
  console.log(`${step}  ${msg}`);
}

async function discover() {
  if (!ACCOUNT) {
    const accounts = await cf("/accounts");
    if (accounts.length !== 1) {
      throw new Error(
        `CF_ACCOUNT_ID is not set and the token can see ${accounts.length} accounts. ` +
          `Set it explicitly: ${accounts.map((a) => `${a.name}=${a.id}`).join(", ")}`
      );
    }
    ACCOUNT = accounts[0].id;
    say("..", `account discovered: ${accounts[0].name}`);
  }
  if (!ZONE) {
    const zones = await cf(`/zones?account.id=${ACCOUNT}`);
    if (zones.length !== 1) {
      throw new Error(
        `CF_ZONE_ID is not set and the token can see ${zones.length} zones. ` +
          `Set it explicitly: ${zones.map((z) => `${z.name}=${z.id}`).join(", ")}`
      );
    }
    ZONE = zones[0].id;
    say("..", `zone discovered: ${zones[0].name}`);
  }
}

/* 1 ------------------------------------------------------------------ */
async function analyticsBinding() {
  const project = await cf(`/accounts/${ACCOUNT}/pages/projects/${PROJECT}`);
  const prod = project.deployment_configs?.production ?? {};
  const existing = prod.analytics_engine_datasets?.[BINDING];

  if (existing?.dataset === DATASET) {
    say("1.", `binding ${BINDING} already set to "${DATASET}" - nothing to do`);
    return;
  }
  if (DRY) {
    say("1.", `would bind ${BINDING} -> dataset "${DATASET}" on ${PROJECT} (production)`);
    return;
  }

  await cf(`/accounts/${ACCOUNT}/pages/projects/${PROJECT}`, {
    method: "PATCH",
    body: {
      deployment_configs: {
        production: {
          analytics_engine_datasets: {
            ...(prod.analytics_engine_datasets ?? {}),
            [BINDING]: { dataset: DATASET },
          },
        },
      },
    },
  });
  say("1.", `bound ${BINDING} -> dataset "${DATASET}"`);
  say("  ", "NOTE: bindings apply to the NEXT deployment. Redeploy to activate.");
}

/* 2 ------------------------------------------------------------------ */
async function rateLimit() {
  const phase = `/zones/${ZONE}/rulesets/phases/http_ratelimit/entrypoint`;

  let ruleset;
  try {
    ruleset = await cf(phase);
  } catch {
    ruleset = null; // no entrypoint ruleset exists yet
  }

  const rules = ruleset?.rules ?? [];
  if (rules.some((r) => r.description === RULE_DESC)) {
    say("2.", "rate limiting rule already present - nothing to do");
    return;
  }

  const rule = {
    description: RULE_DESC,
    expression: '(starts_with(http.request.uri.path, "/go/"))',
    action: "block",
    ratelimit: {
      characteristics: ["ip.src", "cf.colo.id"],
      period: 60,
      requests_per_period: 20,
      mitigation_timeout: 600,
    },
  };

  if (DRY) {
    say("2.", "would add rate limiting rule: /go/*, 20 req/min/IP, block for 10 min");
    return;
  }

  await cf(phase, {
    method: "PUT",
    body: {
      name: "default",
      kind: "zone",
      phase: "http_ratelimit",
      rules: [...rules, rule],
    },
  });
  say("2.", "added rate limiting rule: /go/*, 20 req/min/IP, block for 10 min");
}

/* 3 ------------------------------------------------------------------ */
async function botFightMode() {
  const current = await cf(`/zones/${ZONE}/bot_management`);
  if (current.fight_mode === true) {
    say("3.", "Bot Fight Mode already on - nothing to do");
    return;
  }
  if (DRY) {
    say("3.", "would turn Bot Fight Mode on");
    return;
  }
  await cf(`/zones/${ZONE}/bot_management`, {
    method: "PUT",
    body: { fight_mode: true },
  });
  say("3.", "Bot Fight Mode turned on");
}

/* -------------------------------------------------------------------- */
const steps = [
  ["analytics engine binding", analyticsBinding],
  ["rate limiting on /go/*", rateLimit],
  ["bot fight mode", botFightMode],
];

await discover();
console.log(DRY ? "\nDRY RUN - nothing will be changed\n" : "");

let failed = 0;
for (const [name, fn] of steps) {
  try {
    await fn();
  } catch (err) {
    failed++;
    console.error(`!!  ${name} FAILED: ${err.message}`);
    console.error(`    (the other steps still run; fix this one in the dashboard if it keeps failing)`);
  }
}

console.log(
  failed === 0
    ? `\nDone${DRY ? " (dry run)" : ""}.`
    : `\n${failed} of ${steps.length} steps failed - see above.`
);
process.exit(failed ? 1 : 0);
