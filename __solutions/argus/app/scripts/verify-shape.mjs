// Asserts /api/snapshot + /api/status return the documented shape against the
// running container (port 27487). Exits 0 on pass, 1 on fail. Used by verify.bat.
const BASE = process.env.ARGUS_URL ?? "http://127.0.0.1:27487";
const fail = (m) => { console.error("  shape FAIL:", m); process.exit(1); };

const snap = await fetch(`${BASE}/api/snapshot`).then((r) => r.ok ? r.json() : fail(`snapshot ${r.status}`));
for (const k of ["sessions", "counts", "today", "max_rowid", "gaps"]) if (!(k in snap)) fail(`snapshot missing ${k}`);
if (!Array.isArray(snap.sessions)) fail("snapshot.sessions not array");

const st = await fetch(`${BASE}/api/status`).then((r) => r.ok ? r.json() : fail(`status ${r.status}`));
for (const k of ["counters", "gaps", "db", "tailer", "writer", "disk", "backup"]) if (!(k in st)) fail(`status missing ${k}`);
if (typeof st.disk.db_bytes !== "number") fail("status.disk.db_bytes not number");
if (typeof st.writer.degraded !== "boolean") fail("status.writer.degraded not boolean");

console.log("  shape OK: /api/snapshot + /api/status match documented contract");
process.exit(0);
