export function LiveDot({ color = "var(--color-working)", on = true }: { color?: string; on?: boolean }) {
  return (
    <span className="relative inline-flex h-2 w-2" aria-hidden>
      {on && (
        <span className="absolute inline-flex h-full w-full rounded-full opacity-60"
          style={{ background: color, animation: "argus-ping 1.4s cubic-bezier(0,0,0.2,1) infinite" }} />
      )}
      <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: color }} />
    </span>
  );
}
