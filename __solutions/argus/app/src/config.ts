export interface Config {
  port: number;
  adminToken: string | null;
  ingestToken: string | null;
  tailWindowDays: number;
  maxWatched: number;
  maxLineBytes: number;
  retentionDays: number | null;
  redactContent: boolean;
  countUnkeyed: boolean;
  demo: boolean;
  dbPath: string;
  claudeDir: string | null;
  piDir: string | null;
  corsOrigin: string | null;
  diskSoftLimitBytes: number | null;
  backupDir: string;
  backupKeep: number;
}

function str(env: Record<string, string | undefined>, key: string): string | null {
  const v = env[key];
  return v !== undefined && v !== "" ? v : null;
}

function int(env: Record<string, string | undefined>, key: string, def: number): number {
  const v = env[key];
  if (v === undefined || v === "") return def;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : def;
}

function intOrNull(env: Record<string, string | undefined>, key: string): number | null {
  const v = env[key];
  if (v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function bool(env: Record<string, string | undefined>, key: string): boolean {
  const v = env[key];
  if (v === undefined || v === "") return false;
  return v === "1" || v.toLowerCase() === "true";
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  return {
    port: int(env, "ARGUS_PORT", 27487),
    adminToken: str(env, "ARGUS_TOKEN"),
    ingestToken: str(env, "ARGUS_INGEST_TOKEN"),
    tailWindowDays: int(env, "ARGUS_TAIL_WINDOW_DAYS", 30),
    maxWatched: int(env, "ARGUS_MAX_WATCHED", 2000),
    maxLineBytes: int(env, "ARGUS_MAX_LINE_BYTES", 8 * 1024 * 1024),
    retentionDays: intOrNull(env, "ARGUS_RETENTION_DAYS"),
    redactContent: bool(env, "ARGUS_REDACT_CONTENT"),
    countUnkeyed: bool(env, "ARGUS_COUNT_UNKEYED"),
    demo: bool(env, "ARGUS_DEMO"),
    dbPath: str(env, "ARGUS_DB") ?? "argus.db",
    claudeDir: str(env, "ARGUS_CLAUDE_DIR"),
    piDir: str(env, "ARGUS_PI_DIR"),
    corsOrigin: str(env, "ARGUS_CORS_ORIGIN"),
    diskSoftLimitBytes: intOrNull(env, "ARGUS_DISK_SOFT_LIMIT"),
    backupDir: str(env, "ARGUS_BACKUP_DIR") ?? "/data/backup",
    backupKeep: Math.max(1, int(env, "ARGUS_BACKUP_KEEP", 7)),
  };
}
