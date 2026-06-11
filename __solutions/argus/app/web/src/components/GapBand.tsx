import { fmtRelative } from "../lib/format";

export function GapBand(
  { from, to, reason }: { from: string | null; to: string | null; reason: string | null },
) {
  return (
    <div data-testid="gapband"
      className="gap-hatch flex items-center gap-2 rounded border border-[var(--color-needs)]/30 px-2 py-1 font-mono text-[11px] text-[var(--color-needs)]">
      <span>⊘ gap</span>
      <span className="opacity-80">{reason ?? "unknown"}</span>
      <span className="opacity-60">{from ? fmtRelative(from) : "?"} → {to ? fmtRelative(to) : "open"}</span>
    </div>
  );
}
