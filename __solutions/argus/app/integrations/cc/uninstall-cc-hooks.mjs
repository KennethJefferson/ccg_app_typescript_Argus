#!/usr/bin/env node
// §12.13 thin uninstaller: delegates to installFlow with mode:"uninstall".
import { installFlow } from "./install-cc-hooks.mjs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const a = { settings: null, force: false };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--settings") a.settings = argv[++i];
    else if (t === "--force") a.force = true;
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const settingsPath = a.settings ?? join(homedir(), ".claude", "settings.json");
  const shimPath = join(dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1"), "argus-cc-shim.mjs");
  const log = (m) => process.stdout.write(`${m}\n`);
  const r = await installFlow({
    settingsPath, shimPath, mode: "uninstall", force: a.force,
    confirm: async () => a.force, log,
  });
  process.exit(r.code);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => { process.stderr.write(`${e?.stack ?? e}\n`); process.exit(1); });
}
