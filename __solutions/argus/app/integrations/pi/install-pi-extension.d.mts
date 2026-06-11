// Type surface for the zero-dep Node ESM PI extension installer (install-pi-extension.mjs).
// Type-only: the runtime stays plain .mjs (node OR bun); this lets the TS test import it
// under `strict` without TS7016. Keep in sync with the .mjs exports — no extras (YAGNI).

export interface PiInstallFlowDeps {
  srcPath?: string;
  destPath: string;
  force?: boolean;
  confirm?: () => Promise<boolean>;
  log?: (msg: string) => void;
  mode?: "install" | "uninstall";
}

export function piInstallFlow(deps: PiInstallFlowDeps): Promise<{ code: number }>;
