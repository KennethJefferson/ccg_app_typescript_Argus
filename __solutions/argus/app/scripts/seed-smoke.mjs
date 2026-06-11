// §10.5 smoke seed: populate the ephemeral compose container with a minimal,
// DETERMINISTIC fleet so verify-shape.mjs exercises the POPULATED snapshot shape
// (sessions rows + a non-empty `today`), not an empty DB.
//
// Posts a handful of CC envelopes to /api/ingest/cc. That route is auth-class
// `ingest` (auth.ts) — NOT `generic` — so it is NOT demo-gated: this works
// against the smoke container WITHOUT ARGUS_DEMO=1 (only the bare /api/ingest
// "generic" route requires demo=1). Each envelope carries an explicit `kind`, so
// it goes straight through the pipeline (no raw-hook wrap).
//
// Determinism: fixed sessions, fixed kinds, fixed token counts, ts=now (so the
// usage rows land inside today's UTC window and `today.events`/`tok_total` are
// populated). assistant_message rows carry a priced model + a payload.message.id
// (election key) so they elect and `today` reflects real numbers. Exits 0 on
// success, 1 on any non-2xx so verify.bat's errorlevel gate catches a bad seed.
//
// On SUCCESS this script does NOT call process.exit(0) — it lets the event loop
// drain and exits 0 naturally. Reason: node v24 + libuv on Windows trips
// `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` (turning the exit into
// 127) when process.exit() runs after several undici fetches. `Connection: close`
// below makes the server close each socket promptly so the natural drain is fast.
// Failure paths still process.exit(1) immediately — abnormal, and non-zero is what
// verify.bat's errorlevel gate needs regardless of whether it surfaces as 1 or 127.
const BASE = process.env.ARGUS_URL ?? "http://127.0.0.1:27487";
const fail = (m) => { console.error("  seed-smoke FAIL:", m); process.exit(1); };

const now = () => new Date().toISOString();

async function postCc(body) {
  let r;
  try {
    r = await fetch(`${BASE}/api/ingest/cc`, {
      method: "POST",
      headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    fail(`/api/ingest/cc unreachable at ${BASE}: ${e.message}`);
  }
  if (!r.ok && r.status !== 202) fail(`/api/ingest/cc ${r.status}: ${await r.text().catch(() => "")}`);
  const j = await r.json().catch(() => ({}));
  return j.accepted ?? 0;
}

// Two CC sessions; each = session_start + a tool pair + an assistant_message
// (priced model + usage → elects → feeds `today`). Plenty to assert ">= 1
// session" and a populated `today`.
function sessionEvents(sid, app) {
  const cwd = `C:/p/${app}`;
  return [
    { source: "cc", session_id: sid, kind: "session_start", ts: now(), cwd, source_app: app },
    { source: "cc", session_id: sid, kind: "tool_start", name: "Bash", ts: now(), cwd, source_app: app,
      payload: { call_id: `${sid}-t1` } },
    { source: "cc", session_id: sid, kind: "tool_end", name: "Bash", ts: now(), cwd, source_app: app,
      payload: { call_id: `${sid}-t1`, status: "ok" } },
    { source: "cc", session_id: sid, kind: "assistant_message", ts: now(), cwd, source_app: app,
      model: "claude-fable-5",
      payload: { message: { id: `${sid}-m1`, role: "assistant" }, id: `${sid}-m1` },
      usage: { input: 1000, output: 300, cache_read: 500, cache_write: 0 } },
  ];
}

const SESSIONS = [
  ["smoke-cc-1", "smoke-shop"],
  ["smoke-cc-2", "smoke-dev"],
];

let accepted = 0;
for (const [sid, app] of SESSIONS) {
  for (const ev of sessionEvents(sid, app)) accepted += await postCc(ev);
}
console.log(`  seed-smoke: ${accepted} events accepted across ${SESSIONS.length} sessions`);
if (accepted < 1) fail("nothing accepted");
// Success: fall off the end (no process.exit(0)) so node drains cleanly — see header.
