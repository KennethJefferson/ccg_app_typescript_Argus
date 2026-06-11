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
        <Route element={<AppShell />}>
          <Route path="/" element={<FleetView />} />
          <Route path="/live" element={<LiveTailView />} />
          <Route path="/usage" element={<UsageView />} />
          <Route path="/status" element={<StatusView />} />
          <Route path="/session/:id" element={<SessionDetailView />} />
          <Route path="/settings" element={<Placeholder name="Settings (v1: pricing table + env readout — see Usage/Status)" />} />
          <Route path="*" element={<Placeholder name="Not found" />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
