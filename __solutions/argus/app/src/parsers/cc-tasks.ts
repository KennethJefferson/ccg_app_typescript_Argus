import { contentEventId } from "../tail/ids";

/** tasks/<sessionId>/<n>.json → task_update draft. Content-derived id: same state re-read
 *  is an INSERT OR IGNORE no-op; any change mints a new event. mtimeIso = file mtime (the
 *  file carries no timestamps). Returns null on junk (.lock files, partial writes). */
export function parseTaskFile(text: string, sessionId: string, mtimeIso: string): Record<string, unknown> | null {
  let o: any;
  try { o = JSON.parse(text); } catch { return null; }
  if (o === null || typeof o !== "object" || Array.isArray(o)) return null;
  if (typeof o.id !== "string" && typeof o.id !== "number") return null;
  const id = String(o.id);
  const subject = typeof o.subject === "string" ? o.subject : "";
  const status = typeof o.status === "string" ? o.status : "";
  return {
    source: "cc", session_id: sessionId, kind: "task_update", name: subject,
    event_id: contentEventId("cc", sessionId, ["task", id, status, subject]),
    ts: mtimeIso, ingest_path: "tail", seq: null,
    payload: { task_id: id, subject, status, description: typeof o.description === "string" ? o.description : undefined, activeForm: typeof o.activeForm === "string" ? o.activeForm : undefined },
  };
}
