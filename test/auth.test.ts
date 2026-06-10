import { test, expect } from "bun:test";
import { authorize } from "../src/auth";

const off = { adminToken: null as string | null, ingestToken: null as string | null, demo: false };
const on  = { adminToken: "ADM", ingestToken: "ING", demo: false };
const req = (cls: any, over: any = {}) => ({ cls, host: "127.0.0.1:27487", header: null, query: null, ...over });

test("token OFF: read+ingest open, mutate REFUSED, health open (§8.1 v2 key change)", () => {
  expect(authorize(req("read"), off).ok).toBe(true);
  expect(authorize(req("ingest"), off).ok).toBe(true);
  expect(authorize(req("mutate"), off)).toEqual({ ok: false, status: 403, why: "mutation_disabled_no_token" });
  expect(authorize(req("health"), off).ok).toBe(true);
});
test("token ON: read needs admin token (header or SSE query); mutate needs admin; ingest accepts ingest-token", () => {
  expect(authorize(req("read"), on).ok).toBe(false);
  expect(authorize(req("read", { header: "ADM" }), on).ok).toBe(true);
  expect(authorize(req("read", { query: "ADM", sse: true }), on).ok).toBe(true);     // EventSource exception
  expect(authorize(req("read", { query: "ADM" }), on).ok).toBe(false);               // query only for SSE
  expect(authorize(req("mutate", { header: "ING" }), on).ok).toBe(false);            // ingest token ≠ admin
  expect(authorize(req("mutate", { header: "ADM" }), on).ok).toBe(true);
  expect(authorize(req("ingest", { header: "ING" }), on).ok).toBe(true);
  expect(authorize(req("ingest", { header: "ADM" }), on).ok).toBe(true);             // admin ⊇ ingest
});
test("single-secret mode: admin set, no ingest token → ingest requires admin", () => {
  const single = { adminToken: "ADM", ingestToken: null, demo: false };
  expect(authorize(req("ingest"), single).ok).toBe(false);
  expect(authorize(req("ingest", { header: "ADM" }), single).ok).toBe(true);
});
test("HOST GUARD: ingest+mutate reject non-loopback Host regardless of token (DNS rebinding, §8.1)", () => {
  expect(authorize(req("ingest", { host: "evil.example:27487" }), off)).toEqual({ ok: false, status: 403, why: "host_not_loopback" });
  expect(authorize(req("mutate", { host: "evil.example:27487", header: "ADM" }), on).ok).toBe(false);
  expect(authorize(req("read", { host: "evil.example:27487" }), off).ok).toBe(true);  // reads not host-gated
  expect(authorize(req("ingest", { host: "localhost:27487" }), off).ok).toBe(true);
});
test("generic ingest: refused unless demo=1 (§8.1)", () => {
  expect(authorize(req("generic"), off)).toEqual({ ok: false, status: 403, why: "demo_disabled" });
  expect(authorize(req("generic"), { ...off, demo: true }).ok).toBe(true);
  expect(authorize(req("generic"), { adminToken: "ADM", ingestToken: "ING", demo: true })).toEqual({ ok: false, status: 401, why: "ingest_token_required" });
  expect(authorize(req("generic", { header: "ING" }), { adminToken: "ADM", ingestToken: "ING", demo: true }).ok).toBe(true);
});
test("hardening: query token never authorizes mutate even with sse flag; unknown class fails closed", () => {
  expect(authorize(req("mutate", { query: "ADM", sse: true }), on).ok).toBe(false);
  expect(authorize(req("ingest", { query: "ING", sse: true }), on).ok).toBe(false);
  expect((authorize(req("frobnicate" as any), off) as any).why).toBe("unknown_class");
  expect((authorize(req("frobnicate" as any, { host: "evil.example" }), off) as any).ok).toBe(false);
});
