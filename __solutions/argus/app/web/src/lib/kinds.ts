/** kind → emoji (the §9.2 "kind + tool emoji combos"). Unknown kinds get a
 *  neutral marker so a future event type still renders (K1 passthrough). */
const KIND_EMOJI: Record<string, string> = {
  tool_start: "🔧", tool_end: "✅", user_prompt: "💬", permission_request: "🔐",
  permission_decision: "🔓", notification: "🔔", stop: "⏹", session_start: "▶",
  session_end: "⏏", subagent_start: "🤖", subagent_stop: "🛑", compaction: "🗜",
  task_update: "📋", assistant: "🧠", thinking: "💭", gap: "⊘", custom: "•",
};

export const kindEmoji = (kind: string): string => KIND_EMOJI[kind] ?? "•";

/** A short human summary line per kind, pulled from the event's name/payload.
 *  Defensive: payload shape varies by source; never throw. */
export function summarize(kind: string, name: string | null, payload: unknown): string {
  const p = (payload ?? {}) as Record<string, any>;
  switch (kind) {
    case "tool_start":
    case "tool_end":
      return name ?? p.tool_name ?? "tool";
    case "user_prompt":
      return typeof p.prompt === "string" ? p.prompt.slice(0, 120) : "user prompt";
    case "permission_request":
      return `permission: ${p.tool_name ?? name ?? "?"}`;
    case "notification":
      return name ?? p.message ?? "notification";
    case "session_start":
      return `session start${p.reason ? ` (${p.reason})` : ""}`;
    default:
      return name ?? kind;
  }
}
