/**
 * Post-export prune: drop per-segment prefetch payloads from `out/`.
 *
 * Why this exists
 * ---------------
 * Cloudflare Pages refuses a deployment containing more than 20,000 files.
 * `next build` with `output: "export"` emits, for EVERY route:
 *
 *   out/<route>.html                      the page           (keep)
 *   out/<route>.txt                       full RSC payload   (prune)
 *   out/<route>/__next.*.txt              ~8 segment payloads (prune)
 *
 * At ~5,800 routes that is ~59,900 files, roughly 3x over the limit, and the
 * segment payloads are ~78% of them. They exist to power the client segment
 * cache during link prefetching - but this site sets `prefetch={false}` on
 * every internal <Link> (see CLAUDE.md section 0), so they are never fetched.
 * If a navigation ever does ask for one, Next falls back to the full `.txt`
 * payload that we keep, and failing that to a normal page load. Worst case is
 * a slightly slower navigation, never a broken route.
 *
 * The full `<route>.txt` RSC payloads are pruned too, for a second reason:
 * they carry the raw `https://www.amazon.com/dp/<ASIN>?tag=...` affiliate
 * URLs as plain text, with none of the `rel="nofollow sponsored"` that
 * suppresses them in the HTML. Crawlers and AI agents that read a payload
 * fetch those bare URLs directly, and Amazon Associates counts every fetch
 * as a CLICK - which is how this site accumulated a day's worth of
 * zero-conversion clicks with almost no real traffic. 5,757 payloads were
 * exposing them. `robots.txt` now disallows `/*.txt$` as well, but that only stops
 * crawlers that choose to obey it; deleting the files stops everyone.
 *
 * Dropping them is safe: Next's router treats a non-OK payload response as a
 * signal to fall back to a full MPA navigation (see the `!res.ok` branch in
 * `next/dist/esm/client/components/router-reducer/fetch-server-response.js`),
 * so a client-side navigation degrades to a normal page load, never a break.
 *
 * A `<name>.txt` is only treated as a payload when a sibling `<name>.html`
 * exists, which keeps real text assets - robots.txt, llms.txt, llms-full.txt
 * and the IndexNow key file - untouched.
 *
 * Run this after `next build`, before Cloudflare uploads `out/`.
 */
import { access, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const OUT = "out";
const MAX_FILES = 20_000;

let pruned = 0;
let payloads = 0;
let kept = 0;

async function walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(full);
    } else if (entry.name.startsWith("__next.") && entry.name.endsWith(".txt")) {
      await rm(full, { force: true });
      pruned++;
    } else if (
      entry.name.endsWith(".txt") &&
      (await exists(full.slice(0, -".txt".length) + ".html"))
    ) {
      await rm(full, { force: true });
      payloads++;
    } else {
      kept++;
    }
  }
}

async function removeEmptyDirs(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) await removeEmptyDirs(join(dir, entry.name));
  }
  if (dir !== OUT && (await readdir(dir)).length === 0) {
    await rm(dir, { recursive: true, force: true });
  }
}

try {
  await stat(OUT);
} catch {
  console.error(`prune-export-segments: "${OUT}/" not found - did "next build" run?`);
  process.exit(1);
}

await walk(OUT);
await removeEmptyDirs(OUT);

console.log(
  `prune-export-segments: removed ${pruned} segment payloads and ` +
    `${payloads} full RSC payloads, ${kept} files remain.`
);

if (kept > MAX_FILES) {
  console.error(
    `prune-export-segments: ${kept} files still exceeds the Cloudflare Pages limit of ${MAX_FILES}. ` +
      `The deploy would be rejected - reduce the page count or prune further before pushing.`
  );
  process.exit(1);
}
