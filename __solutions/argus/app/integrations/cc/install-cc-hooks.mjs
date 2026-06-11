#!/usr/bin/env node
// §12.13 installer. Zero deps; node ≥18. Markers are STRUCTURAL (parse objects, never grep):
// a command entry is argus's iff its command references argus-cc-shim.mjs; an http entry is
// argus's iff its URL pathname is exactly /api/ingest/cc (port-agnostic).
// FLAG/Appendix-B: the design's "structured marker field" would add an unknown key to CC's
// hook schema (strictness unverified → could break CC). Shape-matching satisfies the same
// contract without schema risk.
import { readFileSync, writeFileSync, copyFileSync, renameSync, openSync, fsyncSync, closeSync, existsSync, readdirSync, unlinkSync, statSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";

export const THE_14 = ["SessionStart","SessionEnd","UserPromptSubmit","PreToolUse","PostToolUse","PostToolUseFailure","PermissionRequest","Notification","Stop","SubagentStart","SubagentStop","PreCompact","TaskCompleted","TeammateIdle"];
export const MATCHER_EVENTS = new Set(["PreToolUse","PostToolUse","PostToolUseFailure","PermissionRequest"]);

export function knownEventsFor(versionString) {
  // conservative: any 2.x → THE_14 (verified 2.1.170); unknown → THE_14 (§3.1 fallback)
  return THE_14;
}

export function isArgusEntry(entry) {
  if (entry === null || typeof entry !== "object") return false;
  if (entry.type === "command" && typeof entry.command === "string") return entry.command.includes("argus-cc-shim.mjs");
  if (entry.type === "http" && typeof entry.url === "string") {
    try { return new URL(entry.url).pathname === "/api/ingest/cc"; } catch { return false; }
  }
  return false;
}

function argusEntry({ shimPath, http, url }) {
  if (http) return { type: "http", url: url ?? "http://127.0.0.1:27487/api/ingest/cc" };
  const cmd = url !== null && url !== undefined && url !== "http://127.0.0.1:27487/api/ingest/cc"
    ? `node "${shimPath}" "${url}"` : `node "${shimPath}"`;
  return { type: "command", command: cmd, async: true, timeout: 5 };          // timeout in SECONDS (§3.1)
}

const clone = (v) => JSON.parse(JSON.stringify(v));

export function computeUninstall(settings) {
  const next = clone(settings);
  if (next && typeof next.hooks === "object" && next.hooks !== null) {
    for (const ev of Object.keys(next.hooks)) {
      const groups = next.hooks[ev];
      if (!Array.isArray(groups)) continue;
      const keptGroups = [];
      for (const group of groups) {
        if (!group || typeof group !== "object" || !Array.isArray(group.hooks)) {
          keptGroups.push(group);                                            // foreign shape — leave untouched
          continue;
        }
        const keptHooks = group.hooks.filter((e) => !isArgusEntry(e));
        if (keptHooks.length === 0) continue;                                // drop now-empty group
        if (keptHooks.length === group.hooks.length) { keptGroups.push(group); continue; }
        keptGroups.push({ ...group, hooks: keptHooks });
      }
      if (keptGroups.length === 0) delete next.hooks[ev];                    // no empty `Ev: []` left behind
      else next.hooks[ev] = keptGroups;
    }
  }
  const changed = JSON.stringify(next) !== JSON.stringify(settings);
  return { next, changed };
}

export function computeInstall(settings, { shimPath, http, url, events }) {
  const next = computeUninstall(settings).next;                             // strip existing argus → idempotent + clean type transition
  // Array.isArray guard: typeof [] === "object" would slip an array-typed hooks through and
  // attach event keys as non-index array props that JSON.stringify drops → a silent zero-hook
  // no-op. A non-plain-object hooks is unusable; reset it so the install actually writes.
  if (next.hooks === undefined || next.hooks === null || typeof next.hooks !== "object" || Array.isArray(next.hooks)) next.hooks = {};
  for (const ev of events) {
    const group = { ...(MATCHER_EVENTS.has(ev) ? { matcher: "*" } : {}), hooks: [argusEntry({ shimPath, http, url })] };
    if (!Array.isArray(next.hooks[ev])) next.hooks[ev] = [];
    next.hooks[ev].push(group);
  }
  const changed = JSON.stringify(next) !== JSON.stringify(settings);
  return { next, changed };
}

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

export async function installFlow(deps) {
  const { settingsPath, shimPath, http = false, url = null, force = false, confirm, log, mode = "install" } = deps;
  const dir = dirname(settingsPath);
  const out = (m) => { if (typeof log === "function") log(m); };

  // 1. Clean stale temp files (kill-mid-write recovery).
  try {
    for (const name of readdirSync(dir)) {
      if (name.startsWith(".argus-tmp-")) { try { unlinkSync(join(dir, name)); } catch {} }
    }
  } catch {}

  // 2. Read ORIGINAL bytes; missing → {}.
  let originalBytes = null;
  if (existsSync(settingsPath)) {
    try { originalBytes = readFileSync(settingsPath, "utf8"); } catch (e) { out(`read failed: ${e.message}`); return { code: 2 }; }
  }
  let parsed;
  if (originalBytes === null) parsed = {};
  else {
    try { parsed = JSON.parse(originalBytes); } catch { out(`malformed settings JSON at ${settingsPath} — aborting (no changes).`); return { code: 2 }; }
  }

  // 3. Compute next.
  const result = mode === "uninstall"
    ? computeUninstall(parsed)
    : computeInstall(parsed, { shimPath, http, url, events: THE_14 });
  if (!result.changed) { out("Nothing to do (already in desired state)."); return { code: 0 }; }
  const nextBytes = JSON.stringify(result.next, null, 2);

  // 4. Diff + confirm.
  out(`${mode === "uninstall" ? "Uninstall" : "Install"} will rewrite ${settingsPath}.`);
  const ok = (typeof confirm === "function") ? await confirm() : true;
  if (!ok) { out("Declined."); return { code: 5 }; }

  // 5. CAS recheck — re-read on-disk bytes; if they changed since step 2, abort WITHOUT writing.
  let nowBytes = null;
  if (existsSync(settingsPath)) { try { nowBytes = readFileSync(settingsPath, "utf8"); } catch { nowBytes = null; } }
  if (nowBytes !== originalBytes) { out("ABORT: settings changed on disk during confirm (concurrent write). No changes made."); return { code: 3 }; }

  // 6. Backup (disaster-recovery copy).
  let backupPath;
  if (originalBytes !== null) {
    backupPath = `${settingsPath}.argus-bak-${Date.now()}`;
    try { copyFileSync(settingsPath, backupPath); } catch (e) { out(`backup failed: ${e.message}`); return { code: 4 }; }
  }

  // 7. Atomic write: temp + fsync + rename, with EPERM/EBUSY/EACCES retry (Windows sharing violations).
  const tmp = join(dir, `.argus-tmp-${process.pid}`);
  try {
    const fd = openSync(tmp, "w");
    try { writeFileSync(fd, nextBytes); fsyncSync(fd); } finally { closeSync(fd); }
  } catch (e) { out(`temp write failed: ${e.message}`); try { unlinkSync(tmp); } catch {} return { code: 4 }; }

  let renamed = false;
  for (let i = 0; i < 5; i++) {
    try { renameSync(tmp, settingsPath); renamed = true; break; }
    catch (e) {
      if (["EPERM", "EBUSY", "EACCES"].includes(e.code) && i < 4) { await sleep(50); continue; }
      out(`rename failed: ${e.message}`);
      try { unlinkSync(tmp); } catch {}
      return { code: 4 };
    }
  }
  if (!renamed) { try { unlinkSync(tmp); } catch {} return { code: 4 }; }

  // 8. Best-effort verify.
  try {
    const written = readFileSync(settingsPath, "utf8");
    if (written !== nextBytes) out("WARNING: post-write verify mismatch (file may have been touched concurrently).");
  } catch {}

  out(`Done. Backup: ${backupPath ?? "(none — file was absent)"}`);
  return { code: 0, backupPath };
}

// ── CLI tail ──────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const a = { settings: null, http: false, url: null, force: false, yes: false, uninstall: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--settings") a.settings = argv[++i];
    else if (t === "--http") a.http = true;
    else if (t === "--url") a.url = argv[++i];
    else if (t === "--force") a.force = true;
    else if (t === "--yes" || t === "-y") a.yes = true;
    else if (t === "--uninstall") a.uninstall = true;
    else if (t === "--dry-run") a.dryRun = true;
  }
  return a;
}

function runningCcAdvisory(force) {
  // Any ~/.claude/sessions/*.json fresher than 120s → CC is likely live; require --force.
  try {
    const sdir = join(homedir(), ".claude", "sessions");
    if (!existsSync(sdir)) return null;
    const cutoff = Date.now() - 120_000;
    for (const name of readdirSync(sdir)) {
      if (!name.endsWith(".json")) continue;
      let mtime = 0;
      try {
        const raw = readFileSync(join(sdir, name), "utf8");
        const ua = JSON.parse(raw).updatedAt;
        mtime = typeof ua === "number" ? ua : Date.parse(ua);
      } catch { try { mtime = statSync(join(sdir, name)).mtimeMs; } catch {} }
      if (mtime && mtime > cutoff) {
        return `A Claude Code session looks active (${name}). Re-run with --force to proceed anyway.`;
      }
    }
  } catch {}
  return null;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const settingsPath = a.settings ?? join(homedir(), ".claude", "settings.json");
  const shimPath = join(dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1"), "argus-cc-shim.mjs");
  const log = (m) => process.stdout.write(`${m}\n`);

  const advisory = runningCcAdvisory(a.force);
  if (advisory && !a.force) { log(advisory); process.exit(1); }

  if (a.dryRun) {
    let parsed = {};
    if (existsSync(settingsPath)) {
      try { parsed = JSON.parse(readFileSync(settingsPath, "utf8")); } catch { log("malformed settings JSON — aborting."); process.exit(2); }
    }
    const r = a.uninstall ? computeUninstall(parsed) : computeInstall(parsed, { shimPath, http: a.http, url: a.url, events: THE_14 });
    log(JSON.stringify(r.next, null, 2));
    log(`changed: ${r.changed}`);
    process.exit(0);
  }

  const confirm = async () => a.yes || a.force;
  const r = await installFlow({
    settingsPath, shimPath, http: a.http, url: a.url, force: a.force,
    mode: a.uninstall ? "uninstall" : "install", confirm, log,
  });
  process.exit(r.code);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => { process.stderr.write(`${e?.stack ?? e}\n`); process.exit(1); });
}
