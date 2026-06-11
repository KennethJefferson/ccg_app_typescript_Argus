import type { Snapshot, SessionRow, EventRow, GapRow } from "./types";
import { getSnapshot, apiBase } from "./api";
import { useSyncExternalStore, useEffect, useRef, useMemo } from "react";

const EVENT_CAP = 1000; // §12.4 live buffer cap

/** What the caller must do after applyFrame, per DESIGN.md §8.2:
 *  - "reset"     → stream cursor invalid: close ES, GET /api/snapshot, reopen.
 *  - "rehydrate" → stream healthy: GET /api/snapshot to rebase session state,
 *                  but KEEP the stream open (do not thrash a live connection).
 *  - null        → nothing to do (frame applied or rejected in place). */
export type FrameSignal = "reset" | "rehydrate" | null;

export interface StoreState {
  sessions: Map<string, SessionRow>;
  events: EventRow[];               // oldest → newest, capped EVENT_CAP
  counts: Record<string, number>;
  today: { cost_usd: number; tok_total: number; events: number };
  gaps: GapRow[];
  cursor: number;                   // highest rowid seen (SSE ?since seed)
  connected: boolean;
  serverRunId: string | null;
  version: number;                  // bumped on every notify; selectors read it to re-render
}

export interface Store {
  state: StoreState;
  subscribe: (fn: () => void) => () => void;
  notify: () => void;
  /** Rebase from a snapshot. `keepEvents:true` (non-reset hello rehydrate)
   *  rebases session state without nuking the live buffer; default clears it
   *  (fresh connect / reset = full resync). */
  hydrate: (snap: Snapshot, opts?: { keepEvents?: boolean }) => void;
}

export function makeStore(): Store {
  const subs = new Set<() => void>();
  const state: StoreState = {
    sessions: new Map(), events: [], counts: {},
    today: { cost_usd: 0, tok_total: 0, events: 0 }, gaps: [],
    cursor: 0, connected: false, serverRunId: null, version: 0,
  };
  const notify = () => {
    state.version++;
    // subscribers must not synchronously mutate the store (would re-enter notify);
    // useSyncExternalStore subs only schedule a React render — safe.
    for (const fn of subs) fn();
  };
  return {
    state,
    notify,
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    hydrate(snap, opts) {
      state.sessions = new Map(snap.sessions.map((s) => [s.session_id, s]));
      state.counts = snap.counts;
      state.today = snap.today;
      state.gaps = snap.gaps;
      state.cursor = snap.max_rowid;
      if (!opts?.keepEvents) state.events = [];
      notify();
    },
  };
}

/** Apply one SSE frame to the store. Returns a FrameSignal telling the caller
 *  whether to rebase from /api/snapshot — "reset" (resync + reopen) or
 *  "rehydrate" (rebase session state, keep the stream open) per §8.2 — or null.
 *  Exported for unit tests. The wire field is snake_case `server_run_id`
 *  (server src/sse.ts Hello); the client stores it as `serverRunId`. */
export function applyFrame(store: Store, event: string, data: any): FrameSignal {
  const s = store.state;
  if (event === "argus.hello") {
    s.serverRunId = data?.server_run_id ?? s.serverRunId;
    if (data?.reset === true) {
      // Stream cursor is invalid (prune / server restart): full resync.
      s.events = [];
      store.notify();
      return "reset";
    }
    // §8.2/§376: the client MUST rebase session state on EVERY hello — a normal
    // ?since reconnect replays EVENTS only, so sessions that changed while
    // disconnected would otherwise stay stale. Keep the (healthy) stream open.
    store.notify(); // serverRunId may have changed
    return "rehydrate";
  }
  if (event === "argus.session") {
    const row = data as SessionRow;
    const prev = s.sessions.get(row.session_id);
    // §8.2/§376 monotonicity: apply only if the version strictly EXCEEDS what we hold.
    if (!prev || row.session_version > prev.session_version) {
      s.sessions.set(row.session_id, row);
      store.notify();
    }
    return null;
  }
  if (event === "argus.event") {
    const row = data as EventRow;
    const last = s.events[s.events.length - 1];
    if (last && last.id === row.id) return null;     // exact dup of tail
    if (s.events.some((e) => e.id === row.id)) return null; // dup elsewhere (replay overlap)
    s.events.push(row);
    if (s.events.length > EVENT_CAP) s.events.splice(0, s.events.length - EVENT_CAP);
    if (row.id > s.cursor) s.cursor = row.id;
    store.notify();
    return null;
  }
  return null;
}

/** Connect the live stream. Hydrates first, then opens EventSource at the
 *  cursor. Native EventSource auto-reconnects with Last-Event-ID; on every
 *  hello we rebase session state from /api/snapshot (§8.2) — closing+reopening
 *  only on reset. Returns a disconnect fn. */
export async function connect(store: Store): Promise<() => void> {
  try {
    const snap = await getSnapshot();
    store.hydrate(snap);
  } catch {
    // server not up yet — open the stream anyway; the first argus.hello will
    // rehydrate, and EventSource auto-retries the connection itself.
  }
  let es: EventSource | null = null;
  let closed = false;

  const open = () => {
    if (closed) return;
    const url = `${apiBase}/api/stream?since=${store.state.cursor}`;
    es = new EventSource(url);
    es.addEventListener("open", () => { store.state.connected = true; store.notify(); });
    es.addEventListener("error", () => { store.state.connected = false; store.notify(); });
    for (const name of ["argus.hello", "argus.session", "argus.event"]) {
      es.addEventListener(name, (e) => {
        let data: unknown = null;
        try { data = JSON.parse((e as MessageEvent).data); } catch { return; }
        const sig = applyFrame(store, name, data);
        if (sig === "reset") {
          // cursor invalid: drop the stream, full-resync, reopen at new cursor.
          // .finally(open) so a failed snapshot still reopens (hello retries rehydrate).
          es?.close();
          getSnapshot()
            .then((snap) => store.hydrate(snap))
            .catch(() => { /* snapshot blip; reopen anyway, hello retries rehydrate */ })
            .finally(() => open());
        } else if (sig === "rehydrate") {
          // healthy stream: rebase session state, keep it open (no thrash).
          getSnapshot()
            .then((snap) => store.hydrate(snap, { keepEvents: true }))
            .catch(() => { /* transient; next hello rebases */ });
        }
      });
    }
  };
  open();

  return () => { closed = true; es?.close(); store.state.connected = false; };
}

// ───────────────────────── React bindings ─────────────────────────

/** Subscribe a component to the store with a SCALAR/STABLE selector ONLY —
 *  one that returns a primitive or an already-stored reference, e.g.
 *  `s => s.connected`, `s => s.version`, `s => s.sessions.get(id)`.
 *  A selector that builds a NEW collection each call (`s => [...s.sessions.values()]`,
 *  any `.map`/`.filter`) will THROW in React 19 ("getSnapshot should be cached")
 *  because useSyncExternalStore compares snapshots by identity — use useStoreView
 *  for those. */
export function useStoreSelector<T>(store: Store, selector: (s: StoreState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.state), () => selector(store.state));
}

/** Derived view over the in-place-mutated store. Subscribes to the version
 *  counter (always referentially stable) and recomputes `derive` only when it
 *  bumps. Collection-returning derives are SAFE here by construction. */
export function useStoreView<T>(store: Store, derive: (s: StoreState) => T): T {
  const version = useSyncExternalStore(
    store.subscribe, () => store.state.version, () => store.state.version);
  return useMemo(() => derive(store.state), [store, version]);
}

/** Mount-time live connection. One per app (call in AppShell). */
export function useLiveConnection(store: Store): void {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let disconnect: (() => void) | null = null;
    connect(store).then((d) => { disconnect = d; });
    return () => { disconnect?.(); };
  }, [store]);
}
