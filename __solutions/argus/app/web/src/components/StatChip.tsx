const PROV: Record<string, string> = {
  computed: "var(--color-working)", reported: "var(--color-done)", unpriced: "var(--color-needs)",
};

export function StatChip(
  { label, value, provenance }: { label: string; value: string; provenance?: "computed" | "reported" | "unpriced" },
) {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-[var(--color-elevated)] px-1.5 py-0.5 font-mono text-[11px]">
      {provenance && (
        <span className="h-1.5 w-1.5 rounded-full" title={`${label}: ${provenance}`}
          style={{ background: PROV[provenance] }} />
      )}
      <span>{value}</span>
    </span>
  );
}
