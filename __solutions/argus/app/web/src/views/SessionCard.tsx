import { Link } from "react-router";
import type { SessionRow } from "../lib/types";
import { StatusStrip } from "../components/StatusStrip";
import { LiveDot } from "../components/LiveDot";
import { ContextGauge } from "../components/ContextGauge";
import { StatChip } from "../components/StatChip";
import { fmtCost, fmtRelative, session8 } from "../lib/format";
import { isInferred } from "../lib/fleet";

const SOURCE_COLOR: Record<string, string> = { cc: "var(--color-source-cc)", pi: "var(--color-source-pi)" };

export function SessionCard({ s }: { s: SessionRow }) {
  const working = s.status === "working";
  const inferred = isInferred(s);
  const sourceColor = SOURCE_COLOR[s.source] ?? "#888888";
  const resumeCmd = s.source === "cc"
    ? `claude --resume ${s.session_id}`
    : `pi --resume ${s.session_id}`;
  return (
    <div className="group relative">
      <Link to={`/session/${encodeURIComponent(s.session_id)}`}
        className="relative block rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 pl-4 transition-colors duration-150 hover:bg-[var(--color-hover)]">
        <StatusStrip status={s.status} pulse={working} />
        <div className="flex items-center gap-2">
          <LiveDot on={working} color={working ? "var(--color-working)" : "oklch(0.5 0.01 265)"} />
          <span className="rounded px-1 text-[10px] font-semibold uppercase"
            style={{ background: `color-mix(in oklab, ${sourceColor} 13%, transparent)`, color: SOURCE_COLOR[s.source] ?? "#aaa" }}>
            {s.source}
          </span>
          <span className="font-mono text-xs text-[oklch(0.85_0.01_265)]">{s.source_app ?? "—"}</span>
          <span className="font-mono text-[11px] text-[oklch(0.55_0.01_265)]">{session8(s.session_id)}</span>
          {inferred && (
            <span className="ml-auto flex items-center gap-1 text-[10px] text-[var(--color-needs-inferred)]" title={s.attention_since ? `inferred since ${s.attention_since}` : "inferred"}>
              <span className="h-2 w-2 rounded-full border border-[var(--color-needs-inferred)]" />
              inferred
            </span>
          )}
        </div>
        <div className="mt-1 truncate font-mono text-[11px] text-[oklch(0.65_0.01_265)]">
          {s.title ?? s.cwd ?? "—"}
        </div>
        <div className="mt-2 flex items-center gap-2">
          {s.model_last && <span className="rounded bg-[var(--color-elevated)] px-1.5 py-0.5 font-mono text-[10px]">{s.model_last}</span>}
          <StatChip label="cost" value={fmtCost(s.cost_usd)} provenance={s.cost_usd == null ? "unpriced" : "computed"} />
          <span className="ml-auto font-mono text-[10px] text-[oklch(0.5_0.01_265)]">{fmtRelative(s.status_changed_at ?? s.last_event_at)}</span>
        </div>
        <div className="mt-2"><ContextGauge pct={s.context_pct} /></div>
      </Link>
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigator.clipboard?.writeText(resumeCmd); }}
        className="absolute bottom-2 right-2 hidden rounded bg-[var(--color-elevated)] px-2 py-1 font-mono text-[10px] text-[oklch(0.6_0.01_265)] hover:text-[oklch(0.9_0.01_265)] group-hover:block"
        title="copy resume command">
        copy resume ⧉
      </button>
    </div>
  );
}
