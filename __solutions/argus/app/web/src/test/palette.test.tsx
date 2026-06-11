import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { CommandPalette } from "../components/CommandPalette";

describe("command palette", () => {
  test("when open, lists navigation commands", () => {
    render(<MemoryRouter><CommandPalette open onOpenChange={() => {}} /></MemoryRouter>);
    expect(screen.getByText(/Go to Fleet/i)).toBeInTheDocument();
    expect(screen.getByText(/Go to Live Tail/i)).toBeInTheDocument();
  });
  test("when closed, renders nothing", () => {
    const { container } = render(<MemoryRouter><CommandPalette open={false} onOpenChange={() => {}} /></MemoryRouter>);
    expect(container.querySelector("[cmdk-root]")).toBeNull();
  });
});
