import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { IconRail } from "../components/IconRail";

describe("IconRail", () => {
  test("renders the five nav destinations", () => {
    render(<MemoryRouter><IconRail /></MemoryRouter>);
    for (const label of ["Fleet", "Live", "Usage", "Status", "Settings"]) {
      expect(screen.getByRole("link", { name: new RegExp(label, "i") })).toBeInTheDocument();
    }
  });
  test("the wordmark ARGUS is present", () => {
    render(<MemoryRouter><IconRail /></MemoryRouter>);
    expect(screen.getByText("ARGUS")).toBeInTheDocument();
  });
});
