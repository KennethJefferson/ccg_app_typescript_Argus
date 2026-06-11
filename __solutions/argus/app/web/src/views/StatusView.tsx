import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { getStatus } from "../lib/api";
import type { StatusResponse } from "../lib/types";
import { GapBand } from "../components/GapBand";

const fmtBytes = (b: number | null): string => {
  if (b == null) return "—";
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(2)} GB`;
};

export function StatusView() {
  const [st, setSt] = useState<StatusResponse | null>(null);
  const [errored, setErrored] = useState(false);
  useEffect(() => {
    const load = () => getStatus().then((s) => { setSt(s); setErrored(false); }).catch(() => setErrored(true));
    load();
    const t = setInterval(load, 5_000);
    return () => clearInterval(t);
  }, []);
  if (!st) return <div className="p-6 font-mono text-sm text-[oklch(0.5_0.01_265)]">{errored ? "couldn't load status — retrying…" : "loading status…"}</div>;

  const tailer = st.tailer;
  return (
    <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-2">
      <Panel title="ingest health">
        <Row k="tailer watched files" v={String(tailer.watched)} />
        <Row k="tailer lag" v={tailer.lagMs == null ? "—" : `${tailer.lagMs}ms`} warn={tailer.lagMs != null && tailer.lagMs > 1000} />
        <Row k="tailer paused" v={tailer.paused ? "YES" : "no"} warn={tailer.paused} />
        <Row k="tailer overflow" v={String(tailer.overflow)} warn={tailer.overflow > 0} />
        <Row k="writer depth" v={String(st.writer.depth)} warn={st.writer.depth > 100} />
        <Row k="writer last error" v={st.writer.lastFlushError ?? "none"} warn={!!st.writer.lastFlushError} />
        {st.schema_rev != null && <Row k="schema_rev" v={st.schema_rev} />}
      </Panel>

      <Panel title="storage">
        <Row k="db size" v={fmtBytes(st.db.size_bytes)} />
        <Row k="wal size" v={fmtBytes(st.db.wal_bytes)} />
        {st.disk && <Row k="backup size" v={fmtBytes(st.disk.backup_bytes)} />}
        {st.disk && st.disk.soft_limit_bytes != null && (
          <Row k="disk soft limit" v={fmtBytes(st.disk.soft_limit_bytes)} />
        )}
        {st.disk && st.disk.projected_days != null && (
          <Row k="days to soft limit" v={`~${st.disk.projected_days}d (approx)`} warn={st.disk.projected_days <= 7} />
        )}
        {st.backup && (
          <Row
            k="last backup"
            v={st.backup.last_backup_at == null ? "never" : `${st.backup.last_backup_at}${st.backup.last_backup_ok === false ? " (FAILED)" : ""}`}
            warn={st.backup.last_backup_ok === false}
          />
        )}
        <Row k="events (7d)" v={String(st.events_per_day.reduce((a, c) => a + c.n, 0))} />
      </Panel>

      <Panel title="counters">
        {Object.entries(st.counters).map(([k, v]) => (
          <Row key={k} k={k} v={String(v)} warn={v > 0 && /malformed|failed|mismatch|oversize|unmapped|errors/.test(k)} />
        ))}
      </Panel>

      <Panel title="pricing">
        <Row k="unpriced models" v={st.unpriced_models.length === 0 ? "none" : st.unpriced_models.join(", ")} warn={st.unpriced_models.length > 0} />
      </Panel>

      <div className="lg:col-span-2">
        <Panel title={`gaps (${st.gaps.length})`}>
          {st.gaps.length === 0 ? <div className="font-mono text-[11px] text-[oklch(0.45_0.01_265)]">no open gaps</div>
            : st.gaps.map((g) => (
              <div key={g.id} className="mb-1">
                <GapBand from={g.from_ts} to={g.to_ts} reason={g.reason} />
                <span className="ml-2 font-mono text-[10px] text-[oklch(0.45_0.01_265)]">{g.source} · {g.session_id?.slice(0, 8)} · lost: {g.kinds_possibly_lost.join(",") || "?"}</span>
              </div>
            ))}
        </Panel>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <h2 className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[oklch(0.55_0.01_265)]">{title}</h2>
      <div className="space-y-1">{children}</div>
    </section>
  );
}
function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <div className="flex items-center justify-between font-mono text-[11px]">
      <span className="text-[oklch(0.6_0.01_265)]">{k}</span>
      <span style={{ color: warn ? "var(--color-needs)" : "oklch(0.85 0.01 265)" }}>{v}</span>
    </div>
  );
}
