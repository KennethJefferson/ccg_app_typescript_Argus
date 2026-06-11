import { useMemo, useState } from "react";
import type { SessionRow } from "../lib/types";
import { store } from "../store";
import { useStoreView } from "../lib/sse";
import { groupSessions, countNeedsYou } from "../lib/fleet";
import { SessionCard } from "./SessionCard";
import { fmtCost, fmtTokens } from "../lib/format";

const COLLAPSE_AT = 6;

export function FleetView() {
  const sessions = useStoreView(store, (s) => [...s.sessions.values()]);
  const counts = useStoreView(store, (s) => s.counts);
  const today = useStoreView(store, (s) => s.today);
  const groups = useMemo(() => groupSessions(sessions), [sessions]);
  const ny = useMemo(() => countNeedsYou(sessions), [sessions]);
  const activeNow = counts.working ?? 0;

  return (
    <div className="p-5">
      <div className="mb-5 grid grid-cols-4 gap-3">
        <Stat label="Active now" value={String(activeNow)} accent="var(--color-working)" />
        <Stat label="Needs you" value={`${ny.confirmed}${ny.inferred ? ` (+${ny.inferred})` : ""}`} accent="var(--color-needs)" />
        <Stat label="Cost today" value={fmtCost(today.cost_usd)} accent="var(--brand-ember)" />
        <Stat label="Tokens today" value={fmtTokens(today.tok_total)} accent="var(--brand-violet)" />
      </div>

      {groups.length === 0 && (
        <div className="mt-20 text-center font-mono text-sm text-[oklch(0.5_0.01_265)]">
          no sessions yet — start a Claude Code or PI session, or run <code>bun scripts/seed-demo.ts</code>
        </div>
      )}

      <div className="flex flex-col gap-5">
        {groups.map((g) => <Group key={g.key} label={g.label} sessions={g.sessions} />)}
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className="group relative overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <div className="font-mono text-[10px] uppercase tracking-wider text-[oklch(0.55_0.01_265)]">{label}</div>
      <div className="mt-1 font-mono text-2xl" style={{ color: accent }}>{value}</div>
      <div className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/5 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
    </div>
  );
}

function Group({ label, sessions }: { label: string; sessions: SessionRow[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? sessions : sessions.slice(0, COLLAPSE_AT);
  const more = sessions.length - shown.length;
  return (
    <section>
      <h2 className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[oklch(0.55_0.01_265)]">
        {label} <span className="opacity-50">({sessions.length})</span>
      </h2>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((s) => <SessionCard key={s.session_id} s={s} />)}
      </div>
      {more > 0 && (
        <button onClick={() => setOpen(true)} className="mt-2 font-mono text-[11px] text-[oklch(0.55_0.01_265)] hover:text-[oklch(0.85_0.01_265)]">
          … {more} more
        </button>
      )}
    </section>
  );
}
