import { useMemo, useRef, useState, useEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { store } from "../store";
import { useStoreSelector, useStoreView } from "../lib/sse";
import { LivePulseChart } from "./LivePulseChart";
import { EventRow } from "./EventRow";
import { GapBand } from "../components/GapBand";
import { RANGES } from "../lib/pulse";
import type { EventRow as Ev } from "../lib/types";

export function LiveTailView() {
  useStoreSelector(store, (s) => s.version);
  const all = store.state.events;
  const [rangeMs, setRangeMs] = useState<number>(RANGES[2].ms);
  const [source, setSource] = useState<string | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [stick, setStick] = useState(true);
  // Low-frequency tick so the pulse window's trailing edge slides on idle (bars
  // age out even with no new events). Gated on prefers-reduced-motion in JS — a
  // setInterval isn't covered by the CSS reduced-motion query.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const nowMs = Date.now(); // re-evaluated each 1s tick (and each event render)

  const filtered = useMemo(() => all.filter((e: Ev) => {
    if (source && e.source !== source) return false;
    if (kind && e.kind !== kind) return false;
    if (text) {
      const hay = `${e.kind ?? ""} ${e.name ?? ""} ${e.source_app ?? ""} ${e.session_id}`.toLowerCase();
      if (!hay.includes(text.toLowerCase())) return false;
    }
    return true;
  }), [all, source, kind, text, store.state.version]);

  const parentRef = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 12,
  });

  useEffect(() => {
    if (stick && parentRef.current) {
      v.scrollToIndex(filtered.length - 1, { align: "end" });
    }
  }, [filtered.length, stick, v]);

  const sources = ["cc", "pi"];
  // useStoreView (NOT useStoreSelector) — derives a fresh array; a raw selector
  // returning a new array each call infinite-loops React 19's useSyncExternalStore.
  const kinds = useStoreView(store, (s) => {
    const set = new Set<string>(); for (const e of s.events) set.add(e.kind ?? "custom"); return [...set].sort();
  });

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-[var(--color-border)] p-3">
        <div className="mb-2 flex items-center gap-2">
          {RANGES.map((r) => (
            <button key={r.label} onClick={() => setRangeMs(r.ms)}
              className={`rounded px-2 py-0.5 font-mono text-[10px] ${rangeMs === r.ms ? "bg-[var(--color-elevated)] text-[var(--brand-ember)]" : "text-[oklch(0.55_0.01_265)]"}`}>
              {r.label}
            </button>
          ))}
        </div>
        <LivePulseChart events={filtered} windowMs={rangeMs} nowMs={nowMs} />
      </div>

      {store.state.gaps.length > 0 && (
        <div className="border-b border-[var(--color-border)] p-2 space-y-1">
          {store.state.gaps.slice(0, 3).map((g) => (
            <GapBand key={g.id} from={g.from_ts} to={g.to_ts} reason={g.reason} />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)] p-2 font-mono text-[10px]">
        <Chip label="all src" active={!source} onClick={() => setSource(null)} />
        {sources.map((s) => <Chip key={s} label={s} active={source === s} onClick={() => setSource(s)} />)}
        <span className="mx-1 opacity-30">|</span>
        <Chip label="all kinds" active={!kind} onClick={() => setKind(null)} />
        {kinds.slice(0, 8).map((k) => <Chip key={k} label={k} active={kind === k} onClick={() => setKind(k)} />)}
        <input id="live-filter" value={text} onChange={(e) => setText(e.target.value)} placeholder="filter…"
          className="ml-auto rounded bg-[var(--color-bg)] px-2 py-0.5 text-[11px] outline-none ring-[var(--brand-violet)] focus:ring-1" />
        <Chip label={stick ? "● live" : "○ paused"} active={stick} onClick={() => setStick((s) => !s)} />
      </div>

      <div ref={parentRef}
        onWheel={() => { if (stick) setStick(false); }}
        className="flex-1 overflow-auto">
        <div style={{ height: v.getTotalSize(), position: "relative" }}>
          {v.getVirtualItems().map((vi) => (
            <div key={vi.key} data-index={vi.index} ref={v.measureElement}
              style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${vi.start}px)` }}>
              <EventRow e={filtered[vi.index]!} />
            </div>
          ))}
        </div>
        {filtered.length === 0 && (
          <div className="scanline flex min-h-[40vh] items-center justify-center">
            <span className="font-mono text-sm text-[oklch(0.45_0.01_265)]">waiting for events…</span>
          </div>
        )}
      </div>
    </div>
  );
}

function Chip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className={`rounded px-2 py-0.5 ${active ? "bg-[var(--color-elevated)] text-[oklch(0.9_0.01_265)]" : "text-[oklch(0.5_0.01_265)] hover:text-[oklch(0.8_0.01_265)]"}`}>
      {label}
    </button>
  );
}
