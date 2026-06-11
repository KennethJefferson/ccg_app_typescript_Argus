import type { ReactNode } from "react";
import { Command } from "cmdk";
import { useNavigate } from "react-router";

interface Props { open: boolean; onOpenChange: (o: boolean) => void; }

export function CommandPalette({ open, onOpenChange }: Props) {
  const navigate = useNavigate();
  if (!open) return null;
  const go = (to: string) => { navigate(to); onOpenChange(false); };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[15vh]" onClick={() => onOpenChange(false)}>
      <Command
        className="w-[560px] overflow-hidden rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-elevated)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}>
        <Command.Input autoFocus placeholder="Jump to…"
          className="w-full border-b border-[var(--color-border)] bg-transparent px-4 py-3 font-mono text-sm outline-none" />
        <Command.List className="max-h-80 overflow-auto p-2">
          <Command.Empty className="p-3 font-mono text-[11px] text-[oklch(0.5_0.01_265)]">no matches</Command.Empty>
          <Command.Group heading="Navigate">
            <Item onSelect={() => go("/")}>Go to Fleet</Item>
            <Item onSelect={() => go("/live")}>Go to Live Tail</Item>
            <Item onSelect={() => go("/usage")}>Go to Usage</Item>
            <Item onSelect={() => go("/status")}>Go to Status</Item>
          </Command.Group>
        </Command.List>
      </Command>
    </div>
  );
}

function Item({ children, onSelect }: { children: ReactNode; onSelect: () => void }) {
  return (
    <Command.Item onSelect={onSelect}
      className="cursor-pointer rounded px-3 py-2 font-mono text-[12px] text-[oklch(0.8_0.01_265)] aria-selected:bg-[var(--color-hover)] aria-selected:text-[var(--brand-ember)]">
      {children}
    </Command.Item>
  );
}
