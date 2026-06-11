// §11.2 egress smoke: prove ARGUS makes no outbound calls at runtime.
// Two evidences:
//  (1) static: grep the shipped source for any external host (none expected —
//      pricing vendored, fonts bundled, no telemetry). This covers the SERVER
//      (src/), the built SPA the image also ships (web/src, incl .tsx) and the
//      integrations shim+extension (integrations/, incl .mjs).
//  (2) runtime: the running container, when an OUTBOUND fetch is attempted from
//      inside it, must be blockable; and the app is healthy without egress.
// The rigorous §11.2 (sidecar counting blocked SYNs on an internal network) is
// the gold standard; this is the deterministic Docker-Desktop-friendly form.
// LOAD-BEARING GATE = (1) the static grep. The runtime check is CORROBORATING
// only: on a default bridge network egress is allowed, so the wget may SUCCEED
// without ARGUS ever calling out — we report that observation but never gate on it.
//
// The static scan logic lives in the exported scanForExternalHosts() so it is
// regression-tested directly (see test/egress-static.test.ts, which plants a
// leak and proves the gate catches it). The CLI path below just assembles the
// shipped roots, calls it, prints the same messages, and exits 1 on offenders.
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const fail = (m) => { console.error("  egress FAIL:", m); process.exit(1); };

// Resolve roots relative to this file so verify can run from any cwd.
const here = dirname(fileURLToPath(import.meta.url));
const APP = join(here, "..");
const BASE = process.env.ARGUS_URL ?? "http://127.0.0.1:27487";

// External = an http(s) host literal that is NOT loopback. Loopback
// (127.0.0.1 / localhost) is the legitimate in-image base URL and is allowed.
const EXTERNAL = /(https?:\/\/(?!127\.0\.0\.1|localhost)[a-z0-9.-]+)/i;

/**
 * Reduce a source line to its CODE portion for host scanning — ZERO
 * false-negatives (never hide a real external host that appears in code) while
 * tolerating doc URLs in comments:
 *   1. A whole-line or block-comment-body line (first non-ws is `//` or `*`)
 *      carries no code → "".
 *   2. Otherwise strip a trailing line-comment, but ONLY where the `//` is not
 *      part of `://` (so the `//` inside `https://` is never treated as the
 *      comment start, which was the original no-op bug).
 */
export function codeOf(ln) {
  if (/^\s*(\/\/|\*)/.test(ln)) return "";
  return ln.replace(/(^|[^:])\/\/.*$/, "$1");
}

// Walk `dir` collecting files whose extension is in `exts`. lstatSync (not
// statSync) so a directory symlink loop reports as a symlink and is SKIPPED
// rather than throwing ELOOP — fails closed either way, this is just cleaner.
function walk(dir, exts, acc = []) {
  let entries;
  try { entries = readdirSync(dir); } catch { return acc; } // missing root → skip
  for (const n of entries) {
    const p = join(dir, n);
    let st;
    try { st = lstatSync(p); } catch { continue; }
    if (st.isSymbolicLink()) continue; // never follow symlinks (loop-safe)
    if (st.isDirectory()) walk(p, exts, acc);
    else if (exts.some((e) => p.endsWith(e))) acc.push(p);
  }
  return acc;
}

/**
 * Scan the given roots for external-host literals in code. Returns an array of
 * offender strings ("file:line  host"); empty means clean. `roots` is a list of
 * directory paths; `exts` selects which file extensions to read (default:
 * .ts/.tsx/.mjs — the shipped source kinds). Test files inside a walked root are
 * INCLUDED (inclusive = no false-negative); the bun test/ dir is simply not a
 * walked root so its fixtures don't trip the gate.
 */
export function scanForExternalHosts(roots, exts = [".ts", ".tsx", ".mjs"]) {
  const offenders = [];
  for (const root of roots) {
    for (const f of walk(root, exts)) {
      const lines = readFileSync(f, "utf8").split("\n");
      lines.forEach((ln, i) => {
        const m = codeOf(ln).match(EXTERNAL);
        if (m) offenders.push(`${f}:${i + 1}  ${m[1]}`);
      });
    }
  }
  return offenders;
}

// ─── CLI: scan the shipped roots, then the runtime corroboration ───
// "The image" (§11.2) ships: the server (src/), the built React SPA (web/src),
// and the integrations shim+extension (integrations/). Guarded by import.meta.main
// so importing scanForExternalHosts/codeOf from a test does NOT run the scan or
// touch docker/the network.
async function main() {
  const ROOTS = [join(APP, "src"), join(APP, "web", "src"), join(APP, "integrations")];
  const offenders = scanForExternalHosts(ROOTS);
  if (offenders.length) {
    console.error("  external host(s) in shipped source:\n   " + offenders.join("\n   "));
    fail("shipped source references an external host");
  }
  console.log("  egress OK (static): no external host literal in src/ + web/src + integrations/");

  // (2) Runtime: only meaningful if argus is up. Try an external fetch FROM the container.
  let containerUp = false;
  try { execSync("docker inspect argus", { stdio: "ignore" }); containerUp = true; } catch { /* not up */ }
  if (containerUp) {
    let blocked = false;
    try {
      execSync("docker exec argus wget -qO- --timeout=3 http://example.com/", { stdio: ["ignore", "ignore", "ignore"] });
    } catch { blocked = true; }
    // Note: on a default bridge network egress is NOT blocked, so this wget may
    // SUCCEED — that does NOT mean ARGUS made a call; it only means the network
    // allows egress. The load-bearing guarantee is (1) the static grep. We report
    // the runtime observation but gate ONLY on the static evidence + app health.
    console.log(blocked
      ? "  egress OK (runtime): external fetch from container is blocked (internal network)"
      : "  egress NOTE (runtime): bridge network allows egress; ARGUS still makes no calls (see static grep). For a rigorous test run argus on an internal/no-egress network.");
    // App healthy without needing egress:
    const h = await fetch(`${BASE}/healthz`).then((r) => r.status).catch(() => 0);
    if (h !== 200) fail(`app not healthy during egress check (${h})`);
    console.log("  egress OK: app healthy");
  } else {
    console.log("  egress (runtime) skipped: argus container not running (static grep is the gate)");
  }
  process.exit(0);
}

if (import.meta.main) await main();
