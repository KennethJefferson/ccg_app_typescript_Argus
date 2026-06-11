import { test, expect } from "bun:test";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "./helpers";
import { THE_14, MATCHER_EVENTS, isArgusEntry, computeInstall, computeUninstall, installFlow } from "../integrations/cc/install-cc-hooks.mjs";

const SHIM = "C:\\argus\\integrations\\cc\\argus-cc-shim.mjs";
// REAL orca-shaped coexistence fixture (verified live 2026-06-10)
const orca = () => ({
  hooks: {
    UserPromptSubmit: [{ hooks: [{ type: "command", command: '"C:/Users/Tony Baloney/.orca/agent-hooks/claude-hook.cmd"' }] }],
    PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: '"C:/Users/Tony Baloney/.orca/agent-hooks/claude-hook.cmd"' }] }],
  },
  otherTopLevel: { keep: true },
});

test("computeInstall: composes with existing hooks, node-launched, async, timeout 5, matcher on tool events", () => {
  const { next, changed } = computeInstall(orca(), { shimPath: SHIM, http: false, url: null, events: THE_14 });
  expect(changed).toBe(true);
  expect(next.otherTopLevel).toEqual({ keep: true });
  expect(next.hooks.PreToolUse.length).toBe(2);                              // orca entry survives
  expect(next.hooks.PreToolUse[0].hooks[0].command).toContain("claude-hook.cmd");
  const argus = next.hooks.PreToolUse.find((g: any) => g.hooks.some(isArgusEntry));
  expect(argus.matcher).toBe("*");                                           // MATCHER_EVENTS
  const entry = argus.hooks.find(isArgusEntry);
  expect(entry.command).toBe(`node "${SHIM}"`);                              // §12.9/§12.13 explicit node launcher
  expect(entry.async).toBe(true);
  expect(entry.timeout).toBe(5);                                             // SECONDS (§3.1)
  expect(next.hooks.SessionStart.find((g: any) => g.hooks.some(isArgusEntry)).matcher).toBeUndefined();
  for (const ev of THE_14) expect((next.hooks[ev] ?? []).some((g: any) => g.hooks.some(isArgusEntry))).toBe(true);
});

test("array-typed hooks (corrupt settings) is reset, not silently no-op'd", () => {
  // typeof [] === "object" must NOT slip through: an array hooks would otherwise drop the
  // appended event keys on JSON.stringify and write ZERO argus hooks with changed:false.
  const { next, changed } = computeInstall({ hooks: ["garbage"] } as any, { shimPath: SHIM, http: false, url: null, events: THE_14 });
  expect(changed).toBe(true);
  expect(Array.isArray(next.hooks)).toBe(false);
  expect(Object.values(next.hooks).flat().flatMap((g: any) => g.hooks).filter(isArgusEntry).length).toBe(THE_14.length);
});

test("idempotent: re-install over an installed file → changed:false, no dupes", () => {
  const once = computeInstall(orca(), { shimPath: SHIM, http: false, url: null, events: THE_14 }).next;
  const twice = computeInstall(once, { shimPath: SHIM, http: false, url: null, events: THE_14 });
  expect(twice.changed).toBe(false);
  expect(JSON.stringify(twice.next)).toBe(JSON.stringify(once));
});

test("uninstall reverses by marker: argus gone, orca + unknown keys byte-identical, empty arrays pruned", () => {
  const installed = computeInstall(orca(), { shimPath: SHIM, http: false, url: null, events: THE_14 }).next;
  const { next } = computeUninstall(installed);
  expect(JSON.stringify(next)).toBe(JSON.stringify(orca()));                 // perfect roundtrip
});

test("custom port http entries still identified (port-agnostic /api/ingest/cc match, §12.13)", () => {
  const withHttp = computeInstall(orca(), { shimPath: SHIM, http: true, url: "http://127.0.0.1:9999/api/ingest/cc", events: THE_14 }).next;
  const entry = withHttp.hooks.PreToolUse.find((g: any) => g.hooks.some(isArgusEntry)).hooks.find(isArgusEntry);
  expect(entry.type).toBe("http");
  expect(isArgusEntry({ type: "http", url: "http://127.0.0.1:31337/api/ingest/cc" })).toBe(true);
  expect(isArgusEntry({ type: "http", url: "http://127.0.0.1:31337/api/other" })).toBe(false);
  expect(isArgusEntry({ type: "command", command: 'node "C:\\x\\argus-cc-shim.mjs" "http://127.0.0.1:9999/api/ingest/cc"' })).toBe(true);
  expect(isArgusEntry({ type: "command", command: '"C:/other/tool.cmd"' })).toBe(false);
});

test("shim↔http transition: install --http over command-mode leaves ONLY http entries", () => {
  const cmdMode = computeInstall(orca(), { shimPath: SHIM, http: false, url: null, events: THE_14 }).next;
  const httpMode = computeInstall(cmdMode, { shimPath: SHIM, http: true, url: "http://127.0.0.1:27487/api/ingest/cc", events: THE_14 }).next;
  const allArgus = Object.values(httpMode.hooks).flat().flatMap((g: any) => g.hooks).filter(isArgusEntry);
  expect(allArgus.every((e: any) => e.type === "http")).toBe(true);
});

test("installFlow: malformed settings abort; CAS abort when file mutates in the confirm window; success writes atomically + backup", async () => {
  const t = tmpDir();
  const settings = join(t.path, "settings.json");
  // malformed
  writeFileSync(settings, "{ not json");
  let r = await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, confirm: async () => true, log: () => {} });
  expect(r.code).toBe(2);
  // CAS abort: confirm callback mutates the file (simulates a concurrent CC write)
  writeFileSync(settings, JSON.stringify(orca(), null, 2));
  r = await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, log: () => {},
    confirm: async () => { writeFileSync(settings, JSON.stringify({ hooks: {} }, null, 2)); return true; } });
  expect(r.code).toBe(3);
  expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ hooks: {} });  // never blind-overwrote
  // success
  writeFileSync(settings, JSON.stringify(orca(), null, 2));
  r = await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, confirm: async () => true, log: () => {} });
  expect(r.code).toBe(0);
  const out = JSON.parse(readFileSync(settings, "utf8"));
  expect(Object.values(out.hooks).flat().flatMap((g: any) => g.hooks).filter(isArgusEntry).length).toBe(THE_14.length);
  expect(existsSync(r.backupPath!)).toBe(true);                              // disaster-recovery copy (§12.13)
  // kill-mid-write recovery: stale temp cleaned on next run
  writeFileSync(join(t.path, ".argus-tmp-999"), "junk");
  r = await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, confirm: async () => true, log: () => {} });
  expect(existsSync(join(t.path, ".argus-tmp-999"))).toBe(false);
  t.dispose();
});

test("uninstall flow roundtrips on disk", async () => {
  const t = tmpDir();
  const settings = join(t.path, "settings.json");
  writeFileSync(settings, JSON.stringify(orca(), null, 2));
  await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, confirm: async () => true, log: () => {} });
  const r = await installFlow({ settingsPath: settings, mode: "uninstall", force: true, confirm: async () => true, log: () => {} });
  expect(r.code).toBe(0);
  expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual(orca());
  t.dispose();
});
