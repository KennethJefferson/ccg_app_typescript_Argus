import { useEffect, useState } from "react";
import { useParams, Link } from "react-router";
import { getSession, getSessionEvents, ApiError } from "../lib/api";
import type { SessionRow, AgentRow, TaskRow, GapRow, EventRow as Ev } from "../lib/types";
import { ContextGauge } from "../components/ContextGauge";
import { GapBand } from "../components/GapBand";
import { SourceBadge } from "../components/SourceBadge";
import { AgentTree } from "./AgentTree";
import { EventRow } from "./EventRow";
import { fmtCost, fmtTokens, session8 } from "../lib/format";

type Tab = "transcript" | "timeline" | "tree" | "context";
type LoadErr = { kind: "not_found" | "error"; detail?: string };

export function SessionDetailView() {
  const { id = "" } = useParams();
  const [data, setData] = useState<{ session: SessionRow; agents: AgentRow[]; tasks: TaskRow[]; gaps: GapRow[] } | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [tab, setTab] = useState<Tab>("transcript");
  const [err, setErr] = useState<LoadErr | null>(null);

  useEffect(() => {
    let live = true;
    setData(null); setErr(null);
    getSession(id).then((d) => { if (live) setData(d); }).catch((e) => {
      if (!live) return;
      if (e instanceof ApiError) setErr(e.status === 404 ? { kind: "not_found" } : { kind: "error", detail: `status ${e.status}` });
      else setErr({ kind: "error" });
    });
    getSessionEvents(id, { limit: 500 }).then((r) => { if (live) setEvents(r.events); }).catch(() => {});
    return () => { live = false; };
  }, [id]);

  if (err) return (
    <div className="p-6 font-mono text-sm text-[var(--color-error)]">
      {err.kind === "not_found" ? "session not found" : `couldn't load session${err.detail ? ` — ${err.detail}` : ""}`}
      {" "}<Link className="underline" to="/">back to Fleet</Link>
    </div>
  );
  if (!data) return <div className="p-6 font-mono text-sm text-[oklch(0.5_0.01_265)]">loading {session8(id)}…</div>;

  const s = data.session;
  const totalTok = (s.tok_in ?? 0) + (s.tok_out ?? 0) + (s.tok_cache_r ?? 0) + (s.tok_cache_w ?? 0);

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-[var(--color-border)] p-4">
        <div className="flex items-center gap-3">
          <SourceBadge source={s.source} />
          <span className="font-mono text-sm">{s.title ?? s.source_app ?? session8(s.session_id)}</span>
          <span className="rounded px-2 py-0.5 font-mono text-[10px]" style={{ background: "var(--color-elevated)" }}>
            {s.status}{s.attention_inferred === 1 ? " (inferred)" : ""}
          </span>
          <span className="ml-auto font-mono text-[11px] text-[oklch(0.5_0.01_265)]">{s.git_branch ?? ""}</span>
        </div>
        <div className="mt-1 truncate font-mono text-[11px] text-[oklch(0.55_0.01_265)]">{s.cwd ?? ""}</div>
        <div className="mt-3 flex items-center gap-4 font-mono text-[11px]">
          <span>model: {s.model_last ?? "—"}</span>
          <span>cost: {fmtCost(s.cost_usd)}</span>
          <span>tokens: {fmtTokens(totalTok)}</span>
          <span className="text-[oklch(0.5_0.01_265)]">in {fmtTokens(s.tok_in)} · out {fmtTokens(s.tok_out)} · cr {fmtTokens(s.tok_cache_r)} · cw {fmtTokens(s.tok_cache_w)}</span>
        </div>
        <div className="mt-2 max-w-md"><ContextGauge pct={s.context_pct} /></div>
      </header>

      <nav className="flex gap-1 border-b border-[var(--color-border)] px-4 font-mono text-[11px]">
        {(["transcript", "timeline", "tree", "context"] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-3 py-2 ${tab === t ? "border-b-2 border-[var(--brand-ember)] text-[oklch(0.9_0.01_265)]" : "text-[oklch(0.5_0.01_265)]"}`}>
            {t}{t === "tree" ? ` (${data.agents.length})` : ""}
          </button>
        ))}
      </nav>

      <div className="flex-1 overflow-auto">
        {data.gaps.length > 0 && (
          <div className="p-2 space-y-1">{data.gaps.map((g) => <GapBand key={g.id} from={g.from_ts} to={g.to_ts} reason={g.reason} />)}</div>
        )}
        {tab === "transcript" && events.map((e) => <EventRow key={e.id} e={e} />)}
        {tab === "timeline" && <Timeline events={events} gaps={data.gaps} />}
        {tab === "tree" && <AgentTree agents={data.agents} />}
        {tab === "context" && <ContextOverTime events={events} />}
      </div>
    </div>
  );
}

/** Timeline: tool spans + permission-wait in its own amber lane + gap bands.
 *  v1 renders lane lists (a full Gantt is Phase 2). ts coalesced (string|null). */
function Timeline({ events, gaps }: { events: Ev[]; gaps: GapRow[] }) {
  const tools = events.filter((e) => e.kind === "tool_start" || e.kind === "tool_end");
  const perms = events.filter((e) => e.kind === "permission_request" || e.kind === "permission_decision");
  return (
    <div className="space-y-3 p-3 font-mono text-[11px]">
      <Lane title="tools" color="var(--color-working)" rows={tools.map((e) => `${e.name ?? e.kind ?? "tool"} · ${(e.ts ?? "").slice(11, 19)}`)} />
      <Lane title="permission-wait" color="var(--color-needs)" rows={perms.map((e) => `${e.kind ?? "permission"} · ${(e.ts ?? "").slice(11, 19)}`)} />
      {gaps.length > 0 && <div className="space-y-1">{gaps.map((g) => <GapBand key={g.id} from={g.from_ts} to={g.to_ts} reason={g.reason} />)}</div>}
    </div>
  );
}
function Lane({ title, color, rows }: { title: string; color: string; rows: string[] }) {
  return (
    <div>
      <div className="mb-1 uppercase tracking-wider" style={{ color }}>{title}</div>
      {rows.length === 0 ? <div className="text-[oklch(0.4_0.01_265)]">—</div>
        : rows.map((r, i) => <div key={i} className="text-[oklch(0.7_0.01_265)]">{r}</div>)}
    </div>
  );
}

/** Context: compaction markers (full pct timeseries is Phase 2). ts coalesced. */
function ContextOverTime({ events }: { events: Ev[] }) {
  const compactions = events.filter((e) => e.kind === "compaction");
  return (
    <div className="p-3 font-mono text-[11px] text-[oklch(0.7_0.01_265)]">
      <div className="mb-2 uppercase tracking-wider text-[oklch(0.5_0.01_265)]">compaction markers</div>
      {compactions.length === 0 ? <div className="text-[oklch(0.4_0.01_265)]">none</div>
        : compactions.map((e) => <div key={e.id}>🗜 {(e.ts ?? "").slice(0, 19)}</div>)}
    </div>
  );
}
