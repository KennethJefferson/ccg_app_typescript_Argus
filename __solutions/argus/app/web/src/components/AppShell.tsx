import type { ReactNode } from "react";
import { Outlet } from "react-router";
import { IconRail } from "./IconRail";
import { useLiveConnection, useStoreSelector } from "../lib/sse";
import { store } from "../store";

// drawer: reserved for a future SessionDetail split-view; the layout route passes none today.
export function AppShell({ drawer }: { drawer?: ReactNode }) {
  useLiveConnection(store);
  const connected = useStoreSelector(store, (s) => s.connected);
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--color-bg)]">
      <IconRail />
      <main className="min-w-0 flex-1 overflow-auto"><Outlet /></main>
      {drawer ? (
        <aside className="w-[420px] shrink-0 overflow-auto border-l border-[var(--color-border)] bg-[var(--color-surface)]">
          {drawer}
        </aside>
      ) : null}
      <div
        aria-hidden
        title={connected ? "live" : "disconnected"}
        className={`pointer-events-none fixed bottom-2 right-2 h-2 w-2 rounded-full ${
          connected ? "bg-[var(--color-working)]" : "bg-[var(--color-error)]"
        }`}
        style={connected ? { animation: "argus-pulse 2s infinite" } : undefined}
      />
    </div>
  );
}
