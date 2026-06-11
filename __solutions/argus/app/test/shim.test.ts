import { test, expect } from "bun:test";
import { join } from "node:path";

const SHIM = join(import.meta.dir, "..", "integrations", "cc", "argus-cc-shim.mjs");

async function runShim(stdin: string, url: string): Promise<{ code: number; out: string; err: string; ms: number }> {
  const t0 = Date.now();
  const p = Bun.spawn(["node", SHIM, url], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  p.stdin.write(stdin); p.stdin.end();
  const code = await p.exited;
  return { code, out: await new Response(p.stdout).text(), err: await new Response(p.stderr).text(), ms: Date.now() - t0 };
}

test("happy path: forwards stdin + ts to the collector, exit 0, silent", async () => {
  let received: any = null;
  const srv = Bun.serve({ port: 0, fetch: async (req) => { received = await req.json(); return new Response("{}"); } });
  const r = await runShim(JSON.stringify({ hook_event_name: "Stop", session_id: "s1", cwd: "E:/proj" }), `http://127.0.0.1:${srv.port}/api/ingest/cc`);
  srv.stop(true);
  expect(r.code).toBe(0);
  expect(r.out).toBe(""); expect(r.err).toBe("");          // NEVER logs (§3.1)
  expect(received.hook_event_name).toBe("Stop");
  expect(received.session_id).toBe("s1");
  expect(typeof received.ts).toBe("string");
});

test("collector down: exit 0, fast, silent", async () => {
  const r = await runShim(JSON.stringify({ hook_event_name: "Stop", session_id: "s1" }), "http://127.0.0.1:1/api/ingest/cc");
  expect(r.code).toBe(0); expect(r.out + r.err).toBe("");
  expect(r.ms).toBeLessThan(3_000);
});

test("collector hangs: abort at ~1500ms, exit 0 (G3 timing ladder §13)", async () => {
  const srv = Bun.serve({ port: 0, fetch: () => new Promise(() => {}) });  // never responds
  const r = await runShim(JSON.stringify({ hook_event_name: "Stop" }), `http://127.0.0.1:${srv.port}/x`);
  srv.stop(true);
  expect(r.code).toBe(0);
  expect(r.ms).toBeGreaterThan(1_200); expect(r.ms).toBeLessThan(4_000);
});

test("garbage stdin: wrapped as malformed_stdin, exit 0", async () => {
  let received: any = null;
  const srv = Bun.serve({ port: 0, fetch: async (req) => { received = await req.json(); return new Response("{}"); } });
  const r = await runShim("this is { not json", `http://127.0.0.1:${srv.port}/x`);
  srv.stop(true);
  expect(r.code).toBe(0);
  expect(received.hook_event_name).toBe("malformed_stdin");
  expect(received.raw).toContain("not json");
});

test("empty stdin: still exit 0", async () => {
  const r = await runShim("", "http://127.0.0.1:1/x");
  expect(r.code).toBe(0);
});

test("stdin never closes: G3 watchdog forces exit 0 within ~4s (self-contained ceiling)", async () => {
  const t0 = Date.now();
  const p = Bun.spawn(["node", SHIM, "http://127.0.0.1:1/x"], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  p.stdin.write('{"hook_event_name":"Stop"'); // partial — NEVER call .end(), pipe stays open
  const code = await p.exited;                 // must NOT hang the test
  const ms = Date.now() - t0;
  expect(code).toBe(0);
  expect(await new Response(p.stdout).text()).toBe("");
  expect(await new Response(p.stderr).text()).toBe("");
  expect(ms).toBeGreaterThan(3_500);           // waited for the watchdog, not instant
  expect(ms).toBeLessThan(5_000);              // bounded under CC's 5s hook timeout
}, 8_000);
