import { test, expect } from "bun:test";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "./helpers";
import { piInstallFlow } from "../integrations/pi/install-pi-extension.mjs";

const SRC = join(import.meta.dir, "..", "integrations", "pi", "argus-pi.ts");

test("install copies atomically (creates extensions dir); uninstall removes + lifecycle message", async () => {
  const t = tmpDir();
  const dest = join(t.path, "extensions", "argus-pi.ts");
  let r = await piInstallFlow({ srcPath: SRC, destPath: dest, force: true, confirm: async () => true, log: () => {} });
  expect(r.code).toBe(0);
  expect(readFileSync(dest, "utf8")).toBe(readFileSync(SRC, "utf8"));
  const msgs: string[] = [];
  r = await piInstallFlow({ destPath: dest, mode: "uninstall", force: true, confirm: async () => true, log: (m: string) => msgs.push(m) });
  expect(r.code).toBe(0);
  expect(existsSync(dest)).toBe(false);
  expect(msgs.join(" ")).toContain("next PI session");      // §12.13: deletion ≠ unload
  t.dispose();
});

test("overwrite of a DIFFERENT existing file requires confirm; declined → unchanged", async () => {
  const t = tmpDir();
  const dest = join(t.path, "extensions", "argus-pi.ts");
  mkdirSync(join(t.path, "extensions"), { recursive: true });
  writeFileSync(dest, "// user-modified variant");
  const r = await piInstallFlow({ srcPath: SRC, destPath: dest, force: false, confirm: async () => false, log: () => {} });
  expect(r.code).toBe(5);
  expect(readFileSync(dest, "utf8")).toBe("// user-modified variant");
  t.dispose();
});
