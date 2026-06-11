import { createHash } from "node:crypto";

const sha1hex = (s: string): string => createHash("sha1").update(s, "utf8").digest("hex");

/** First 32 nibbles → 8-4-4-4-12; version nibble forced '4', variant nibble 'a'.
 *  Deterministic; survives zod's uuid() (verified) and any future RFC-nibble tightening. */
export function uuidShape(hex32: string): string {
  const h = hex32.slice(0, 32);
  const body = h.slice(0, 12) + "4" + h.slice(12, 15) + "a" + h.slice(15, 31);
  return `${body.slice(0, 8)}-${body.slice(8, 12)}-${body.slice(12, 16)}-${body.slice(16, 20)}-${body.slice(20, 32)}`;
}

/** §5.3: id for a line carrying its own uuid (CC line.uuid / PI entry id). */
export function tailEventId(source: string, sessionId: string, lineUuid: string): string {
  return uuidShape(sha1hex(`${source}|${sessionId}|${lineUuid}`));
}

/** §5.3 offset id for uuid-less line types. DEVIATION from the §5.3 letter: the digest
 *  includes the file path — CC subagent files share session_id with the main transcript,
 *  so the letter's (source∥session∥offset) collides across files. FLAG → Appendix B. */
export function tailOffsetEventId(source: string, sessionId: string, filePath: string, byteOffset: number): string {
  return uuidShape(sha1hex(`${source}|${sessionId}|off:${filePath}:${byteOffset}`));
}

/** Content-derived id for whole-file JSON artifacts (registry/tasks/meta): same content
 *  → same id → re-ingest is a no-op; a state change mints a new id. */
export function contentEventId(source: string, sessionId: string, parts: readonly string[]): string {
  return uuidShape(sha1hex(`${source}|${sessionId}|${parts.join("|")}`));
}
