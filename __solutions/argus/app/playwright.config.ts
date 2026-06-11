import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// package.json is "type": "module", so __dirname is undefined in ESM — derive it.
const __dirname = dirname(fileURLToPath(import.meta.url));

// Isolated, EMPTY watch dirs + a fresh temp DB so the server boots instantly and
// the chokidar tailer has nothing to drain (avoids the B15 cold-start blocking-
// drain wedge that the real ~/.claude/~/.pi cause on this machine). Each var name
// matches src/config.ts: db is ARGUS_DB (NOT ARGUS_DB_PATH), dirs are
// ARGUS_CLAUDE_DIR / ARGUS_PI_DIR, static root is ARGUS_STATIC_DIR (read in
// src/server.ts). The dirs are non-empty paths so the server watches THEM (an
// explicit dir wins over the ~/.claude fallback in server.ts) — and they are
// empty, so the backfill drains nothing.
const tmp = mkdtempSync(join(tmpdir(), "argus-e2e-"));
const emptyClaude = mkdtempSync(join(tmpdir(), "argus-e2e-cc-"));
const emptyPi = mkdtempSync(join(tmpdir(), "argus-e2e-pi-"));

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: false,
  use: { baseURL: "http://127.0.0.1:27487", headless: true },
  webServer: {
    command: "bun run start",
    url: "http://127.0.0.1:27487/healthz",
    timeout: 30_000,
    reuseExistingServer: false,
    env: {
      ARGUS_PORT: "27487",
      ARGUS_DEMO: "1",
      ARGUS_DB: join(tmp, "e2e.db"),          // src/config.ts reads ARGUS_DB
      ARGUS_CLAUDE_DIR: emptyClaude,          // empty → tailer has nothing to drain
      ARGUS_PI_DIR: emptyPi,                  // empty → no wedge
      ARGUS_STATIC_DIR: join(__dirname, "web", "dist"), // serve the built SPA
    },
  },
});
