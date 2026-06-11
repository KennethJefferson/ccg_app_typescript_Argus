const KEYS: [string, string][] = [
  ["⌘K / Ctrl-K", "command palette"], ["g f", "go to Fleet"], ["g l", "go to Live Tail"],
  ["/", "focus filter"], ["?", "this overlay"], ["Esc", "close"],
];

export function KeymapOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="w-[420px] rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-elevated)] p-5" onClick={(e) => e.stopPropagation()}>
        <h2 className="wordmark mb-3 font-mono text-sm font-semibold">Keyboard</h2>
        <div className="space-y-1.5">
          {KEYS.map(([k, d]) => (
            <div key={k} className="flex justify-between font-mono text-[11px]">
              <kbd className="rounded bg-[var(--color-bg)] px-1.5 py-0.5 text-[oklch(0.8_0.01_265)]">{k}</kbd>
              <span className="text-[oklch(0.55_0.01_265)]">{d}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
