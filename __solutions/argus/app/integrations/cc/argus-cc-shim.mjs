#!/usr/bin/env node
// ARGUS CC hook shim (§3.1). G3: observability can never harm the observed.
// - always exits 0, no matter what
// - never logs, never writes files, reads only stdin
// - 1500ms abort cap (CC's own hook timeout is 5s; async:true means CC doesn't wait)
// - URL override: argv[2] (installer-written for custom ports) else ARGUS_URL env else default.
//   FLAG/Appendix-B: §12.9 says "no argv"; a single quoted absolute URL is quoting-safe and
//   is the only way a custom port can reach a command-mode shim. Default stays hardcoded.
// - source_app/cwd hoisting happens SERVER-side in wrapRawCcHook (§4.3) — one implementation.
const url = process.argv[2] || process.env.ARGUS_URL || "http://127.0.0.1:27487/api/ingest/cc";

// G3 self-contained ceiling: if stdin never closes (a broken pipe / shell wrapper that
// never EOFs), the read loop would otherwise block forever and overrun CC's 5s hook
// timeout. This watchdog bounds the worst case to ~4s independent of the caller. unref()'d
// so it is a CEILING only — it never keeps an otherwise-idle process alive past its real work.
setTimeout(() => process.exit(0), 4000).unref();

let data = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { data += c; });
process.stdin.on("error", () => { process.exit(0); });
process.stdin.on("end", () => {
  let body;
  try {
    const o = JSON.parse(data);
    o.ts = new Date().toISOString();
    body = JSON.stringify(o);
  } catch {
    body = JSON.stringify({ hook_event_name: "malformed_stdin", raw: String(data).slice(0, 32000), ts: new Date().toISOString() });
  }
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(1500) })
    .catch(() => {})
    .finally(() => { process.exit(0); });
});
