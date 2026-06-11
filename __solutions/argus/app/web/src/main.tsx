import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router";
import "./index.css";
import { AppShell } from "./components/AppShell";
import { FleetView } from "./views/FleetView";
import { LiveTailView } from "./views/LiveTailView";
import { UsageView } from "./views/UsageView";
import { StatusView } from "./views/StatusView";
import { SessionDetailView } from "./views/SessionDetailView";

function Placeholder({ name }: { name: string }) {
  return <div className="p-6 font-mono text-sm text-[oklch(0.6_0.01_265)]">{name}</div>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<AppShell><FleetView /></AppShell>} />
        <Route path="/live" element={<AppShell><LiveTailView /></AppShell>} />
        <Route path="/usage" element={<AppShell><UsageView /></AppShell>} />
        <Route path="/status" element={<AppShell><StatusView /></AppShell>} />
        <Route path="/session/:id" element={<AppShell><SessionDetailView /></AppShell>} />
        <Route path="/settings" element={<AppShell><Placeholder name="Settings (v1: pricing table + env readout — see Usage/Status)" /></AppShell>} />
        <Route path="*" element={<AppShell><Placeholder name="Not found" /></AppShell>} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
