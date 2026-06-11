// Asserts /api/snapshot + /api/status return the documented shape against the
// running container (port 27487). Exits 0 on pass, 1 on fail. Used by verify.bat.
//
// §10.5 contract is "compose up + SEED + assert shape", so this runs AFTER
// seed-smoke.mjs and asserts the snapshot is POPULATED (>=1 session, a non-empty
// `today`) — not merely present-and-typed against an empty DB. It also closes the
// "present but wrong-typed NESTED field" hole (today/counters/disk/backup must be
// objects with their documented numeric leaves), without deep-validating every field.
const BASE = process.env.ARGUS_URL ?? "http://127.0.0.1:27487";
const fail = (m) => { console.error("  shape FAIL:", m); process.exit(1); };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** fetch+json with a clean failure message when the server is unreachable
 *  (raw `TypeError: fetch failed` otherwise). Still exits non-zero — fail-closed. */
async function getJson(path) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`);
  } catch (e) {
    fail(`${path} unreachable: ${e.message}`);
  }
  if (!res.ok) fail(`${path} ${res.status}`);
  return res.json();
}

const snap = await getJson("/api/snapshot");
for (const k of ["sessions", "counts", "today", "max_rowid", "gaps"]) if (!(k in snap)) fail(`snapshot missing ${k}`);
if (!Array.isArray(snap.sessions)) fail("snapshot.sessions not array");
// §10.5 "+ seed": the smoke seed must have populated the snapshot.
if (snap.sessions.length < 1) fail("snapshot.sessions empty (seed did not populate)");
// `today` nested shape: object with numeric cost_usd/tok_total/events leaves.
if (!isObj(snap.today)) fail("snapshot.today not an object");
for (const k of ["cost_usd", "tok_total", "events"]) {
  if (typeof snap.today[k] !== "number") fail(`snapshot.today.${k} not a number`);
}
if (snap.today.events < 1) fail("snapshot.today.events is 0 (seed did not populate today)");

const st = await getJson("/api/status");
for (const k of ["counters", "gaps", "db", "tailer", "writer", "disk", "backup"]) if (!(k in st)) fail(`status missing ${k}`);
// Nested object guards (close the "present but wrong-typed nested" hole).
for (const k of ["counters", "disk", "backup"]) if (!isObj(st[k])) fail(`status.${k} not an object`);
if (typeof st.disk.db_bytes !== "number") fail("status.disk.db_bytes not number");
if (typeof st.writer.degraded !== "boolean") fail("status.writer.degraded not boolean");

console.log(`  shape OK: /api/snapshot (${snap.sessions.length} sessions, today.events=${snap.today.events}) + /api/status match documented contract`);
process.exit(0);
