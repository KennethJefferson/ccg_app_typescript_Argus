import type { Snapshot, SessionRow, EventRow, GapRow } from "./types";
import { getSnapshot, apiBase } from "./api";
import { useSyncExternalStore, useEffect, useRef } from "react";

const EVENT_CAP = 1000; // §12.4 live buffer cap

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
  hydrate: (snap: Snapshot) => void;
}

export function makeStore(): Store {
  const subs = new Set<() => void>();
  const state: StoreState = {
    sessions: new Map(), events: [], counts: {},
    today: { cost_usd: 0, tok_total: 0, events: 0 }, gaps: [],
    cursor: 0, connected: false, serverRunId: null, version: 0,
  };
  const notify = () => { state.version++; for (const fn of subs) fn(); };
  return {
    state,
    notify,
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    hydrate(snap) {
      state.sessions = new Map(snap.sessions.map((s) => [s.session_id, s]));
      state.counts = snap.counts;
      state.today = snap.today;
      state.gaps = snap.gaps;
      state.cursor = snap.max_rowid;
      state.events = [];
      notify();
    },
  };
}

/** Apply one SSE frame to the store. Returns true iff the caller must
 *  re-hydrate from /api/snapshot (hello reset). Exported for unit tests. */
export function applyFrame(store: Store, event: string, data: any): boolean {
  const s = store.state;
  if (event === "argus.hello") {
    s.serverRunId = data?.serverRunId ?? s.serverRunId;
    if (data?.reset === true) {
      s.events = [];
      store.notify();
      return true; // caller re-hydrates
    }
    return false;
  }
  if (event === "argus.session") {
    const row = data as SessionRow;
    const prev = s.sessions.get(row.session_id);
    // §8.2 monotonicity: keep the row with the higher session_version.
    if (!prev || row.session_version >= prev.session_version) {
      s.sessions.set(row.session_id, row);
      store.notify();
    }
    return false;
  }
  if (event === "argus.event") {
    const row = data as EventRow;
    const last = s.events[s.events.length - 1];
    if (last && last.id === row.id) return false;     // exact dup of tail
    if (s.events.some((e) => e.id === row.id)) return false; // dup elsewhere (replay overlap)
    s.events.push(row);
    if (s.events.length > EVENT_CAP) s.events.splice(0, s.events.length - EVENT_CAP);
    if (row.id > s.cursor) s.cursor = row.id;
    store.notify();
    return false;
  }
  return false;
}

/** Connect the live stream. Hydrates first, then opens EventSource at the
 *  cursor. Native EventSource auto-reconnects with Last-Event-ID; on hello
 *  reset we re-hydrate. Returns a disconnect fn. */
export async function connect(store: Store): Promise<() => void> {
  await getSnapshot().then((snap) => store.hydrate(snap));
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
        const needsRehydrate = applyFrame(store, name, data);
        if (needsRehydrate) {
          es?.close();
          getSnapshot().then((snap) => { store.hydrate(snap); open(); });
        }
      });
    }
  };
  open();

  return () => { closed = true; es?.close(); store.state.connected = false; };
}

// ───────────────────────── React bindings ─────────────────────────

/** Subscribe a component to the store with a selector. useSyncExternalStore
 *  re-runs the selector on every notify; selectors that return collections
 *  should also read state.version (bumped on every notify) so a mutated-in-place
 *  Map/array still triggers a re-render. */
export function useStoreSelector<T>(store: Store, selector: (s: StoreState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.state), () => selector(store.state));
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
