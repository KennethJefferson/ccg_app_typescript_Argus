import { useState } from "react";
import type { EventRow as Ev } from "../lib/types";
import { colorForKey } from "../lib/hash";
import { kindEmoji, summarize } from "../lib/kinds";
import { fmtCost, fmtTokens, fmtRelative, session8 } from "../lib/format";

export function EventRow({ e }: { e: Ev }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const tok = (e.tok_in ?? 0) + (e.tok_out ?? 0) + (e.tok_cache_r ?? 0) + (e.tok_cache_w ?? 0);
  const kind = e.kind ?? "custom";
  const copyPayload = () => {
    navigator.clipboard?.writeText(JSON.stringify(e.payload, null, 2)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1000);
    });
  };
  return (
    <div className="border-b border-[var(--color-border)]/50 px-3 py-1.5 font-mono text-[11px] hover:bg-[var(--color-hover)]">
      <div className="flex items-center gap-2">
        {/* dual identity stripes: app-color + session-color */}
        <span className="h-4 w-0.5 rounded" style={{ background: colorForKey(e.source_app ?? "?") }} title={e.source_app ?? ""} />
        <span className="h-4 w-0.5 rounded" style={{ background: colorForKey(e.session_id) }} title={session8(e.session_id)} />
        <span>{kindEmoji(kind)}</span>
        <span className="text-[oklch(0.55_0.01_265)]">{kind}</span>
        <span className="truncate text-[oklch(0.85_0.01_265)]">{summarize(kind, e.name, e.payload)}</span>
        {e.model && <span className="rounded bg-[var(--color-elevated)] px-1 text-[10px]">{e.model}</span>}
        {tok > 0 && <span className="text-[oklch(0.6_0.01_265)]">{fmtTokens(tok)}t</span>}
        {e.cost_usd != null && <span className="text-[var(--color-done)]">{fmtCost(e.cost_usd)}</span>}
        <button onClick={() => setOpen((o) => !o)} className="ml-auto text-[oklch(0.5_0.01_265)] hover:text-[oklch(0.9_0.01_265)]">
          {open ? "▾" : "▸"}
        </button>
        <span className="text-[oklch(0.45_0.01_265)]">{fmtRelative(e.ts)}</span>
      </div>
      {open && (
        <pre className="relative mt-1 max-h-64 overflow-auto rounded bg-[var(--color-bg)] p-2 text-[10px] text-[oklch(0.7_0.01_265)]"
          onClick={copyPayload}
          title={copied ? "copied" : "click to copy payload"}>
          {copied && <span className="absolute right-2 top-2 rounded bg-[var(--color-elevated)] px-1 text-[var(--color-done)]">✓ copied</span>}
          {JSON.stringify(e.payload, null, 2)}
        </pre>
      )}
    </div>
  );
}
