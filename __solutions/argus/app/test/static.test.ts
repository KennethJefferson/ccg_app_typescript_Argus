import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb, type ArgusDb } from "../src/db";
import { buildApp, type ArgusApp } from "../src/api";

let distDir: string;
let db: ArgusDb;
let app: ArgusApp;

beforeAll(() => {
  distDir = mkdtempSync(join(tmpdir(), "argus-dist-"));
  writeFileSync(join(distDir, "index.html"), "<!doctype html><title>ARGUS</title><div id=root></div>");
  mkdirSync(join(distDir, "assets"));
  writeFileSync(join(distDir, "assets", "app.js"), "console.log('argus')");
  db = openDb(":memory:");
  app = buildApp(db, {
    adminToken: "secret", ingestToken: null, demo: false, countUnkeyed: false,
    redactContent: false, serverRunId: "t", now: () => 1_700_000_000_000,
    staticDir: distDir,
  });
});
afterAll(() => { db.raw.close(); rmSync(distDir, { recursive: true, force: true }); });

test("GET / serves index.html WITHOUT a token (was 403)", async () => {
  const res = await app.request("/");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/html");
  expect(await res.text()).toContain("ARGUS");
});

test("GET /assets/app.js serves the asset with a JS content-type", async () => {
  const res = await app.request("/assets/app.js");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("javascript");
});

test("unknown client route falls back to index.html (SPA deep-link)", async () => {
  const res = await app.request("/session/abc123");
  expect(res.status).toBe(200);
  expect(await res.text()).toContain("ARGUS");
});

test("a real API 404 still returns JSON, not index.html", async () => {
  // Authed read (token-ON config) so the request reaches notFound() rather than
  // 401-ing at the auth gate — the point is a routed-but-missing /api/* path
  // returns JSON 404, NOT the SPA index.html fallback.
  const res = await app.request("/api/nope", {
    headers: { host: "127.0.0.1:27487", "x-argus-token": "secret" },
  });
  expect(res.status).toBe(404);
  expect(res.headers.get("content-type")).toContain("application/json");
});

test("ingest still requires its gate (static class did not widen API auth)", async () => {
  // Loopback Host so the request clears the host guard and the MUTATE token
  // check is what refuses it (401) — proving the new "static" always-allow class
  // did not widen API auth. (No Host at all would 403 host_not_loopback first.)
  const res = await app.request("/api/admin/prune?days=1", {
    method: "POST",
    headers: { host: "127.0.0.1:27487" },
  });
  expect(res.status).toBe(401);
});

test("path traversal is refused (cannot escape distDir)", async () => {
  const res = await app.request("/assets/..%2f..%2f..%2fetc%2fpasswd");
  expect([403, 404].includes(res.status)).toBe(true);
  expect(await res.text()).not.toContain("root:");
});
