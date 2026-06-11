import type { Status } from "../lib/types";

const STRIP: Record<string, string> = {
  working: "var(--color-working)", needs_you: "var(--color-needs)",
  idle: "oklch(0.5 0.01 265)", done: "var(--color-done)",
  error: "var(--color-error)", unknown: "oklch(0.4 0.01 265)",
};

export function StatusStrip({ status, pulse }: { status: Status | null; pulse?: boolean }) {
  const color = STRIP[status ?? "unknown"] ?? STRIP.unknown;
  return (
    <span
      data-testid="statusstrip"
      className="absolute left-0 top-0 h-full w-1 rounded-l"
      style={{ background: color, animation: pulse ? "argus-pulse 1.6s ease-in-out infinite" : undefined }}
    />
  );
}
