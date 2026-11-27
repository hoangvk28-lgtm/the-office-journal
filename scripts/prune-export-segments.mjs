/**
 * Post-export prune: drop per-segment prefetch payloads from `out/`.
 *
 * Why this exists
 * ---------------
 * Cloudflare Pages refuses a deployment containing more than 20,000 files.
 * `next build` with `output: "export"` emits, for EVERY route:
 *
 *   out/<route>.html                      the page           (keep)
 *   out/<route>.txt                       full RSC payload   (keep)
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
 * Run this after `next build`, before Cloudflare uploads `out/`.
 */
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

const OUT = "out";
const MAX_FILES = 20_000;

let pruned = 0;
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

console.log(`prune-export-segments: removed ${pruned} segment payloads, ${kept} files remain.`);

if (kept > MAX_FILES) {
  console.error(
    `prune-export-segments: ${kept} files still exceeds the Cloudflare Pages limit of ${MAX_FILES}. ` +
      `The deploy would be rejected - reduce the page count or prune further before pushing.`
  );
  process.exit(1);
}
