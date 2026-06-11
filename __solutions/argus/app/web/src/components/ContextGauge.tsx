export function ContextGauge({ pct }: { pct: number | null }) {
  const level = pct == null ? "unknown" : pct >= 90 ? "crit" : pct >= 75 ? "warn" : "ok";
  const color = level === "crit" ? "var(--color-error)" : level === "warn" ? "var(--color-needs)" : "var(--color-working)";
  const w = pct == null ? 0 : Math.min(100, Math.max(0, pct));
  return (
    <div data-testid="gauge" data-level={level}
      className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-elevated)]"
      title={pct == null ? "context: unknown" : `context ${w.toFixed(0)}%`}>
      <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${w}%`, background: color }} />
    </div>
  );
}
