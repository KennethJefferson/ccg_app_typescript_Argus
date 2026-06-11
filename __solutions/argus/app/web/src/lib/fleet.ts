import type { SessionRow } from "./types";

export interface SessionGroup { key: "needs_you" | "working" | "idle" | "done" | "stale"; label: string; sessions: SessionRow[]; }

const ORDER: SessionGroup["key"][] = ["needs_you", "working", "idle", "done", "stale"];
const LABEL: Record<SessionGroup["key"], string> = {
  needs_you: "NEEDS YOU", working: "WORKING", idle: "IDLE", done: "DONE", stale: "STALE",
};

function bucket(s: SessionRow): SessionGroup["key"] {
  switch (s.status) {
    case "needs_you": return "needs_you";
    case "working": return "working";
    case "idle": return "idle";
    case "done": return "done";
    // error → stale so it's never silently "working"/"done" (B1). Surfaced via
    // the card's error strip + Status view.
    case "error": return "stale";
    default: return "stale"; // unknown / null — B1, never silent
  }
}

const recency = (s: SessionRow) => Date.parse(s.last_event_at ?? "") || 0;

export function groupSessions(sessions: SessionRow[]): SessionGroup[] {
  const by = new Map<SessionGroup["key"], SessionRow[]>();
  for (const k of ORDER) by.set(k, []);
  for (const s of sessions) by.get(bucket(s))!.push(s);

  // needs_you: confirmed (attention_inferred !== 1) above inferred, each by recency desc.
  by.get("needs_you")!.sort((a, b) => {
    const ai = a.attention_inferred === 1 ? 1 : 0;
    const bi = b.attention_inferred === 1 ? 1 : 0;
    if (ai !== bi) return ai - bi;            // confirmed (0) first
    return recency(b) - recency(a);
  });
  for (const k of ["working", "idle", "done", "stale"] as const) {
    by.get(k)!.sort((a, b) => recency(b) - recency(a));
  }
  return ORDER.map((k) => ({ key: k, label: LABEL[k], sessions: by.get(k)! }))
    .filter((g) => g.sessions.length > 0);
}

export function countNeedsYou(sessions: SessionRow[]): { confirmed: number; inferred: number } {
  let confirmed = 0, inferred = 0;
  for (const s of sessions) {
    if (s.status !== "needs_you") continue;
    if (s.attention_inferred === 1) inferred++; else confirmed++;
  }
  return { confirmed, inferred };
}

export function isInferred(s: SessionRow): boolean {
  return s.status === "needs_you" && s.attention_inferred === 1;
}
