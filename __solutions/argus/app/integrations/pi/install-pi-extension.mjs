#!/usr/bin/env node
// §12.13 PI extension installer. Zero deps; node ≥18.
// Copies integrations/pi/argus-pi.ts → ~/.pi/agent/extensions/argus-pi.ts (atomic write).
// Uninstall: deletes the destination file. Deletion does NOT unload already-loaded extension
// code in a running PI session — the lifecycle message makes this explicit (§12.13).
import { readFileSync, writeFileSync, openSync, fsyncSync, closeSync, renameSync, unlinkSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/**
 * Atomic write: write to a temp file in the same dir, fsync, then rename over dest.
 * Retries 5× on EPERM/EBUSY/EACCES (Windows sharing violations).
 */
async function atomicWrite(destPath, content) {
  const dir = dirname(destPath);
  const tmp = join(dir, `.argus-tmp-${process.pid}`);
  const fd = openSync(tmp, "w");
  try {
    writeFileSync(fd, content);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  for (let i = 0; i < 5; i++) {
    try {
      renameSync(tmp, destPath);
      return;
    } catch (e) {
      if (["EPERM", "EBUSY", "EACCES"].includes(e.code) && i < 4) {
        await sleep(50);
        continue;
      }
      try { unlinkSync(tmp); } catch {}
      throw e;
    }
  }
  // Should not reach here — loop always returns or throws.
  try { unlinkSync(tmp); } catch {}
  throw new Error("rename exhausted retries");
}

/**
 * piInstallFlow — install or uninstall the PI extension.
 *
 * deps:
 *   srcPath?   path to argus-pi.ts source (required for install)
 *   destPath   destination path in PI extensions dir
 *   force?     if true, skip confirm on overwrite of different file (default false)
 *   confirm?   async callback → boolean; called on overwrite-of-different-content
 *   log?       message sink
 *   mode?      "install" (default) | "uninstall"
 *
 * Returns { code }: 0 = ok, 5 = declined by confirm
 */
export async function piInstallFlow(deps) {
  const {
    srcPath,
    destPath,
    force = false,
    confirm,
    log,
    mode = "install",
  } = deps;

  const out = (m) => { if (typeof log === "function") log(m); };

  // ── UNINSTALL ────────────────────────────────────────────────────────────
  if (mode === "uninstall") {
    try {
      if (existsSync(destPath)) unlinkSync(destPath);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    // §12.13 lifecycle honesty: deleting the file does NOT unload already-loaded extension
    // code in a running PI session.
    out("removed; takes effect on the next PI session");
    return { code: 0 };
  }

  // ── INSTALL ──────────────────────────────────────────────────────────────

  // 1. Read source bytes.
  const srcBytes = readFileSync(srcPath, "utf8");

  // 2. Ensure destination directory exists.
  mkdirSync(dirname(destPath), { recursive: true });

  // 3. If dest already exists, compare bytes.
  if (existsSync(destPath)) {
    let destBytes;
    try { destBytes = readFileSync(destPath, "utf8"); } catch { destBytes = null; }

    if (destBytes !== null && destBytes !== srcBytes) {
      // Content differs — confirm unless force.
      if (!force) {
        const ok = (typeof confirm === "function") ? await confirm() : true;
        if (!ok) { out("Declined."); return { code: 5 }; }
      }
    } else if (destBytes === srcBytes) {
      // Identical — short-circuit; harmless no-op.
      out("Already up to date.");
      return { code: 0 };
    }
  }

  // 4. Atomic write.
  await atomicWrite(destPath, srcBytes);

  out(`Installed to ${destPath}`);
  return { code: 0 };
}

// ── CLI tail ──────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const a = { dest: null, src: null, force: false, yes: false, uninstall: false };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--dest") a.dest = argv[++i];
    else if (t === "--src") a.src = argv[++i];
    else if (t === "--force") a.force = true;
    else if (t === "--yes" || t === "-y") a.yes = true;
    else if (t === "--uninstall") a.uninstall = true;
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const selfDir = dirname(fileURLToPath(import.meta.url));
  const destPath = a.dest ?? join(homedir(), ".pi", "agent", "extensions", "argus-pi.ts");
  const srcPath = a.src ?? join(selfDir, "argus-pi.ts");
  const log = (m) => process.stdout.write(`${m}\n`);
  const confirm = async () => a.yes || a.force;

  const r = await piInstallFlow({
    srcPath,
    destPath,
    force: a.force,
    mode: a.uninstall ? "uninstall" : "install",
    confirm,
    log,
  });
  process.exit(r.code);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => { process.stderr.write(`${e?.stack ?? e}\n`); process.exit(1); });
}
