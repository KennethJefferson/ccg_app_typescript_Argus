#!/usr/bin/env node
// §12.13 PI extension uninstaller convenience wrapper. Zero deps; node ≥18.
import { join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { piInstallFlow } from "./install-pi-extension.mjs";

function parseArgs(argv) {
  const a = { dest: null, force: false };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--dest") a.dest = argv[++i];
    else if (t === "--force") a.force = true;
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const destPath = a.dest ?? join(homedir(), ".pi", "agent", "extensions", "argus-pi.ts");
  const log = (m) => process.stdout.write(`${m}\n`);

  const r = await piInstallFlow({
    destPath,
    force: a.force,
    mode: "uninstall",
    log,
  });
  process.exit(r.code);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => { process.stderr.write(`${e?.stack ?? e}\n`); process.exit(1); });
}
