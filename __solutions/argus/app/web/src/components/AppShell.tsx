import type { ReactNode } from "react";
import { useState, useEffect } from "react";
import { Outlet, useNavigate } from "react-router";
import { IconRail } from "./IconRail";
import { CommandPalette } from "./CommandPalette";
import { KeymapOverlay } from "./KeymapOverlay";
import { useLiveConnection, useStoreSelector } from "../lib/sse";
import { store } from "../store";

// drawer: reserved for a future SessionDetail split-view; the layout route passes none today.
export function AppShell({ drawer }: { drawer?: ReactNode }) {
  useLiveConnection(store);
  const connected = useStoreSelector(store, (s) => s.connected);
  const navigate = useNavigate();
  const [palette, setPalette] = useState(false);
  const [keymap, setKeymap] = useState(false);
  useEffect(() => {
    let gPending = false;
    let gTimer: ReturnType<typeof setTimeout> | null = null;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA";
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); return; }
      if (e.key === "Escape") { setPalette(false); setKeymap(false); return; }
      if (typing) return;
      if (e.key === "/") {
        const el = document.getElementById("live-filter") as HTMLInputElement | null;
        if (el) { e.preventDefault(); el.focus(); }
        return;
      }
      if (e.key === "?") { setKeymap((k) => !k); return; }
      if (e.key === "g") { gPending = true; if (gTimer) clearTimeout(gTimer); gTimer = setTimeout(() => { gPending = false; }, 600); return; }
      if (gPending) {
        if (e.key === "f") { navigate("/"); gPending = false; }
        else if (e.key === "l") { navigate("/live"); gPending = false; }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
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
      <CommandPalette open={palette} onOpenChange={setPalette} />
      <KeymapOverlay open={keymap} onClose={() => setKeymap(false)} />
    </div>
  );
}
