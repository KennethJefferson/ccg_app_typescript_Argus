export interface RegistryRecord {
  pid: number;
  sessionId: string;
  cwd: string;
  version: string;
  status: string;
  startedAtMs: number | null;
  updatedAtMs: number;
}

/** sessions/<pid>.json is rewritten wholesale; parse defensively, null on anything unusable. */
export function parseRegistry(text: string): RegistryRecord | null {
  let o: any;
  try { o = JSON.parse(text); } catch { return null; }
  if (o === null || typeof o !== "object") return null;
  if (typeof o.sessionId !== "string" || o.sessionId === "") return null;
  if (typeof o.pid !== "number") return null;
  const ms = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const updated = ms(o.updatedAt);
  if (updated === null) return null;
  return {
    pid: o.pid, sessionId: o.sessionId,
    cwd: typeof o.cwd === "string" ? o.cwd : "",
    version: typeof o.version === "string" ? o.version : "",
    status: typeof o.status === "string" ? o.status : "",
    startedAtMs: ms(o.startedAt), updatedAtMs: updated,
  };
}
