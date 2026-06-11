const SOURCE_COLOR: Record<string, string> = { cc: "var(--color-source-cc)", pi: "var(--color-source-pi)" };
export function SourceBadge({ source }: { source: string }) {
  const c = SOURCE_COLOR[source] ?? "#888888";
  return (
    <span className="rounded px-1.5 text-[10px] font-semibold uppercase"
      style={{ background: `color-mix(in oklab, ${c} 13%, transparent)`, color: c }}>
      {source}
    </span>
  );
}
