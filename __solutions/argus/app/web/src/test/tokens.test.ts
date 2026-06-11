import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(__dirname, "..", "index.css"), "utf8");

describe("design tokens (§9.3)", () => {
  test("OKLCH charcoal surface ladder is defined (hue 265)", () => {
    expect(css).toContain("oklch(0.145 0.006 265)"); // --bg
    expect(css).toContain("0.175"); // surface
    expect(css).toContain("0.205"); // elevated
  });
  test("brand gradient is ember→violet 135deg", () => {
    expect(css).toContain("#D97757");
    expect(css).toContain("#8B5CF6");
    expect(css).toContain("135deg");
  });
  test("status colors are defined and distinct from brand", () => {
    expect(css).toContain("oklch(0.72 0.155 245)");  // working blue
    expect(css).toContain("oklch(0.755 0.165 168)"); // done teal
    expect(css).toContain("oklch(0.80 0.16 75)");    // needs_you amber
    expect(css).toContain("oklch(0.637 0.237 25)");  // error red
  });
  test("fonts are bundled locally (no external fetch)", () => {
    expect(css).toContain("@font-face");
    expect(css).toContain("/fonts/Geist");
    expect(css).not.toContain("fonts.googleapis.com");
    expect(css).not.toContain("https://");
  });
});
