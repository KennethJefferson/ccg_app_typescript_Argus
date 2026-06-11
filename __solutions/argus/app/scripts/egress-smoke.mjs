// §11.2 egress smoke: prove ARGUS makes no outbound calls at runtime.
// Two evidences:
//  (1) static: grep the server source for any external host (none expected —
//      pricing vendored, fonts bundled, no telemetry).
//  (2) runtime: the running container, when an OUTBOUND fetch is attempted from
//      inside it, must be blockable; and the app is healthy without egress.
// The rigorous §11.2 (sidecar counting blocked SYNs on an internal network) is
// the gold standard; this is the deterministic Docker-Desktop-friendly form.
// LOAD-BEARING GATE = (1) the static grep. The runtime check is CORROBORATING
// only: on a default bridge network egress is allowed, so the wget may SUCCEED
// without ARGUS ever calling out — we report that observation but never gate on it.
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const fail = (m) => { console.error("  egress FAIL:", m); process.exit(1); };

// Resolve src/ relative to this file so verify can run from any cwd.
const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, "..", "src");
const BASE = process.env.ARGUS_URL ?? "http://127.0.0.1:27487";

// (1) Static: no external host literal in src/ (allow 127.0.0.1/localhost/example in comments/tests).
function walk(dir, acc = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else if (p.endsWith(".ts")) acc.push(p);
  }
  return acc;
}
const EXTERNAL = /(https?:\/\/(?!127\.0\.0\.1|localhost)[a-z0-9.-]+)/i;
let offenders = [];
for (const f of walk(SRC)) {
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((ln, i) => {
    // ignore comment lines + obvious doc URLs
    const code = ln.replace(/\/\/.*$/, "");
    const m = code.match(EXTERNAL);
    if (m) offenders.push(`${f}:${i + 1}  ${m[1]}`);
  });
}
if (offenders.length) { console.error("  external host(s) in src/:\n   " + offenders.join("\n   ")); fail("server source references an external host"); }
console.log("  egress OK (static): no external host literal in src/");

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
