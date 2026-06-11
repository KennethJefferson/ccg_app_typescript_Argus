import { useEffect, useMemo, useState } from "react";
import { getUsage, getBlocks } from "../lib/api";
import type { UsageResponse, BlocksResponse } from "../lib/types";
import { fmtCost, fmtTokens, fmtDuration } from "../lib/format";

type Group = "day" | "model" | "app" | "session";
const RANGES = [
  { label: "24h", days: 1 }, { label: "7d", days: 7 }, { label: "30d", days: 30 },
];

export function IncompletenessBanner({ incomplete }: { incomplete: UsageResponse["incomplete"] }) {
  const parts: string[] = [];
  if (incomplete.unpriced_models) parts.push(`${incomplete.unpriced_models} unpriced model(s)`);
  if (incomplete.gaps_in_range) parts.push(`${incomplete.gaps_in_range} gap(s) in range`);
  if (incomplete.unkeyed_usage_rows) parts.push(`${incomplete.unkeyed_usage_rows} unkeyed row(s)`);
  if (parts.length === 0) return null;
  return (
    <div className="mb-3 rounded border border-[var(--color-needs)]/40 bg-[var(--color-needs-soft)] px-3 py-2 font-mono text-[11px] text-[var(--color-needs)]">
      ⚠ totals may be incomplete — {parts.join(" · ")}
    </div>
  );
}

export function UsageView() {
  const [days, setDays] = useState(7);
  const [group, setGroup] = useState<Group>("day");
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [blocks, setBlocks] = useState<BlocksResponse | null>(null);

  const from = useMemo(() => new Date(Date.now() - days * 86400_000).toISOString(), [days]);

  useEffect(() => {
    let live = true;
    getUsage({ from, group }).then((u) => { if (live) setUsage(u); }).catch(() => { if (live) setUsage(null); });
    return () => { live = false; };
  }, [from, group]);
  useEffect(() => {
    getBlocks().then(setBlocks).catch(() => setBlocks(null));
    const t = setInterval(() => getBlocks().then(setBlocks).catch(() => {}), 30_000);
    return () => clearInterval(t);
  }, []);

  const t = usage?.total;
  return (
    <div className="p-5">
      <div className="mb-4 flex items-center gap-2">
        {RANGES.map((r) => (
          <button key={r.label} onClick={() => setDays(r.days)}
            className={`rounded px-2 py-0.5 font-mono text-[11px] ${days === r.days ? "bg-[var(--color-elevated)] text-[var(--brand-ember)]" : "text-[oklch(0.55_0.01_265)]"}`}>
            {r.label}
          </button>
        ))}
      </div>

      {usage && <IncompletenessBanner incomplete={usage.incomplete} />}

      <div className="mb-5 grid grid-cols-4 gap-3">
        <Stat label="Cost" value={fmtCost(t?.cost_usd ?? 0)} />
        <Stat label="Tokens in" value={fmtTokens(t?.tok_in ?? 0)} />
        <Stat label="Tokens out" value={fmtTokens(t?.tok_out ?? 0)} />
        <Stat label="Events" value={String(t?.events ?? 0)} />
      </div>

      {blocks?.current && (
        <div className="mb-5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 font-mono text-[12px]">
          <div className="mb-2 text-[10px] uppercase tracking-wider text-[oklch(0.55_0.01_265)]">current 5h block (UTC)</div>
          <div className="flex flex-wrap gap-5">
            <span>spend {fmtCost(blocks.current.spend)}</span>
            <span>burn {fmtCost(blocks.current.burn_per_h)}/h</span>
            <span>projected {fmtCost(blocks.current.projected)}</span>
            <span className="text-[var(--brand-ember)]">resets in {fmtDuration(Math.max(0, Date.parse(blocks.current.resets_at) - Date.now()))}</span>
          </div>
        </div>
      )}

      <div className="mb-2 flex gap-1 font-mono text-[11px]">
        {(["day", "model", "app", "session"] as Group[]).map((g) => (
          <button key={g} onClick={() => setGroup(g)}
            className={`px-3 py-1 ${group === g ? "border-b-2 border-[var(--brand-ember)] text-[oklch(0.9_0.01_265)]" : "text-[oklch(0.5_0.01_265)]"}`}>
            by {g}
          </button>
        ))}
      </div>
      <table className="w-full font-mono text-[11px]">
        <thead className="text-[oklch(0.5_0.01_265)]">
          <tr className="border-b border-[var(--color-border)] text-left">
            <th className="py-1">{group}</th><th>cost</th><th>tokens</th><th>events</th>
          </tr>
        </thead>
        <tbody>
          {usage?.groups.map((row) => (
            <tr key={row.key} className="border-b border-[var(--color-border)]/40">
              <td className="py-1 text-[oklch(0.8_0.01_265)]">{row.key ?? "—"}</td>
              <td className="text-[var(--color-done)]">{fmtCost(row.cost_usd)}</td>
              <td>{fmtTokens(row.tok_total)}</td>
              <td className="text-[oklch(0.55_0.01_265)]">{row.events}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <div className="font-mono text-[10px] uppercase tracking-wider text-[oklch(0.55_0.01_265)]">{label}</div>
      <div className="mt-1 font-mono text-xl text-[oklch(0.9_0.01_265)]">{value}</div>
    </div>
  );
}
