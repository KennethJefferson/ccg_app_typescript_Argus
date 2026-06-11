// Type surface for the zero-dep Node ESM installer (install-cc-hooks.mjs).
// Type-only: the runtime stays plain .mjs (node OR bun); this lets the TS test import it
// under `strict` without TS7016. Keep in sync with the .mjs exports — no extras (YAGNI).

export const THE_14: string[];
export const MATCHER_EVENTS: Set<string>;

export function knownEventsFor(versionString?: string): string[];

/** Structural marker check: command refs argus-cc-shim.mjs, or http URL path is /api/ingest/cc (port-agnostic). */
export function isArgusEntry(entry: unknown): boolean;

export interface ComputeOpts {
  shimPath: string;
  http: boolean;
  url: string | null;
  events: string[];
}

export interface ComputeResult {
  next: any;
  changed: boolean;
}

export function computeUninstall(settings: any): ComputeResult;
export function computeInstall(settings: any, opts: ComputeOpts): ComputeResult;

export interface InstallFlowDeps {
  settingsPath: string;
  shimPath?: string;
  http?: boolean;
  url?: string | null;
  force?: boolean;
  confirm?: () => Promise<boolean>;
  log?: (msg: string) => void;
  mode?: "install" | "uninstall";
}

export interface InstallFlowResult {
  code: number;
  backupPath?: string;
}

export function installFlow(deps: InstallFlowDeps): Promise<InstallFlowResult>;
