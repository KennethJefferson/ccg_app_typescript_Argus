import { NavLink } from "react-router";

const NAV = [
  { to: "/", label: "Fleet", glyph: "▦" },
  { to: "/live", label: "Live", glyph: "≋" },
  { to: "/usage", label: "Usage", glyph: "$" },
  { to: "/status", label: "Status", glyph: "♥" },
  { to: "/settings", label: "Settings", glyph: "⚙" },
];

export function IconRail() {
  return (
    <nav className="flex h-full w-14 flex-col items-center gap-1 border-r border-[var(--color-border)] bg-[var(--color-surface)] py-3">
      <div className="wordmark mb-4 font-mono text-[10px] font-semibold tracking-widest" aria-label="ARGUS">
        ARGUS
      </div>
      {NAV.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.to === "/"}
          aria-label={n.label}
          title={n.label}
          className={({ isActive }) =>
            `flex h-10 w-10 items-center justify-center rounded-md text-lg transition-colors duration-150 ` +
            (isActive
              ? "bg-[var(--color-elevated)] text-[var(--brand-ember)]"
              : "text-[oklch(0.6_0.01_265)] hover:bg-[var(--color-hover)] hover:text-[oklch(0.9_0.01_265)]")
          }
        >
          <span aria-hidden>{n.glyph}</span>
        </NavLink>
      ))}
    </nav>
  );
}
