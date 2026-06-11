/** §4.2a: canonical project identity = normalized full cwd; source_app is display-only. */
export function normalizeCwd(cwd: string): string {
  let s = cwd.replace(/\\/g, "/");
  if (/^[A-Za-z]:/.test(s)) s = s[0]!.toLowerCase() + s.slice(1);
  if (s.length > 3) s = s.replace(/\/+$/, "");
  return s;
}

export function leafDir(cwd: string): string {
  const parts = cwd.split(/[/\\]+/).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

/** Resolved by the tailer from the file path (+ sibling meta.json for subagents). */
export interface FileIdentity {
  /** Canonical session id. Subagent files: the PARENT session id (from path, §4.2a). */
  sessionId: string;
  filePath: string;
  /** Set for subagent transcript files; line.sessionId mismatches are EXPECTED there. */
  agentId: string | null;
  parentAgentId: string | null;
  isSubagent: boolean;
}

export interface ParseCounters {
  malformed: number;          // parser_malformed_lines
  unmapped: number;           // parser_unmapped_lines (genuinely unknown type strings)
  identityMismatch: number;   // parser_identity_mismatch (§4.2a cross-check)
}

export const newCounters = (): ParseCounters => ({ malformed: 0, unmapped: 0, identityMismatch: 0 });
