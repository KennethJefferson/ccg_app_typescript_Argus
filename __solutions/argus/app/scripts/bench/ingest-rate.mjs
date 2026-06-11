// §13 [bench]: ingest throughput. Target >=2000 events/s. Opt-in (verify.bat --bench).
//
// This is a REPORT, not a smoke gate: §13 benches are opt-in and NOT smoke-blocking,
// and the target is aspirational + hardware-dependent. So it always exits 0 after
// printing the measured rate and a PASS/BELOW verdict against the target — a real
// regression (rate crashing) is still visible in the number; we just don't fail the
// whole verify on an aspirational throughput target an arbitrary box may not hit.
// Set BENCH_STRICT=1 to make it exit non-zero when below target (CI/regression gate).
//
// PRECONDITION: server up WITH ARGUS_DEMO=1 (the generic /api/ingest route is
// demo-gated — without it every batch 403s and accepted stays 0).
//
// METHOD: posts BENCH_N events (default 20000) in 1000-event batches, sums the
// `accepted` field, divides by wall-clock. payload is {} so natKeyOf() returns null
// → events take the cheap self-elect path (no re-election); this measures the
// insert + self-elect + msg_index + onFlush write path synchronously (the server
// flushes 200-row transactions inline before the ingest response returns).
// Use a FRESH DB for a clean number: throughput on this synchronous write path
// degrades as the DB/WAL grows, so repeated runs against a persistent volume fall.
const BASE = process.env.ARGUS_URL ?? "http://127.0.0.1:27487";
const N = Number(process.env.BENCH_N ?? 20000);
const TARGET = Number(process.env.BENCH_TARGET ?? 2000);
const STRICT = process.env.BENCH_STRICT === "1";
const mk = (i) => ({ source: "cc", session_id: `bench-${i % 50}`, ts: new Date().toISOString(),
  kind: "tool_start", name: "Bash", cwd: "/b", source_app: "bench", payload: {}, ingest_path: "hook" });
const t0 = performance.now();
let accepted = 0;
for (let i = 0; i < N; i += 1000) {
  const events = Array.from({ length: Math.min(1000, N - i) }, (_, k) => mk(i + k));
  let r;
  try {
    r = await fetch(`${BASE}/api/ingest`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events }) });
  } catch (e) {
    // Clean message instead of a raw `TypeError: fetch failed` stack. A dead
    // server is a hard error regardless of strict mode → exit non-zero.
    console.error(`  bench FAIL: server unreachable at ${BASE} (${e.message}). Bring it up WITH ARGUS_DEMO=1.`);
    process.exit(1);
  }
  const j = await r.json().catch(() => ({}));
  accepted += j.accepted ?? 0;
}
const secs = (performance.now() - t0) / 1000;
const rate = Math.round(accepted / secs);
const ok = rate >= TARGET;
console.log(`  ingest: ${accepted} accepted in ${secs.toFixed(2)}s = ${rate} ev/s (target >=${TARGET}) — ${ok ? "PASS" : "BELOW target"}`);
if (!ok && !STRICT) {
  console.log("  (report-only: §13 benches are opt-in, not smoke-gating; set BENCH_STRICT=1 to fail on below-target)");
}
process.exit(ok || !STRICT ? 0 : 1);
