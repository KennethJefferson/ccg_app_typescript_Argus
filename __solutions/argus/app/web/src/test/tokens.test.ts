import { describe, test, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(__dirname, "..", "index.css"), "utf8");

/** Read the production bundle's CSS, or null if no build exists yet. */
function readBuiltCss(): string | null {
  const assetsDir = join(__dirname, "..", "..", "dist", "assets");
  if (!existsSync(assetsDir)) return null;
  const cssFiles = readdirSync(assetsDir).filter((f) => f.endsWith(".css"));
  if (cssFiles.length === 0) return null;
  return cssFiles.map((f) => readFileSync(join(assetsDir, f), "utf8")).join("\n");
}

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

  // Regression guard: tokens must survive into the PRODUCTION build. Tailwind v4's
  // @theme tree-shakes unreferenced custom properties; declaring them in :root keeps
  // them. This catches a future regression (e.g. someone moving tokens back to @theme)
  // that source-only assertions would miss. Skips if no `bun run build` output exists.
  const builtCss = readBuiltCss();
  test.skipIf(builtCss === null)(
    "all tokens survive into the production dist CSS :root (not tree-shaken)",
    () => {
      const required = [
        "--color-surface", "--color-elevated", "--color-hover",
        "--color-border", "--color-border-strong",
        "--color-working", "--color-done", "--color-error",
        "--color-needs", "--color-needs-inferred",
        "--brand-ember", "--brand-violet",
        "--color-source-cc", "--color-source-pi", "--ease-out",
      ];
      for (const token of required) {
        expect(builtCss).toContain(token);
      }
    },
  );
});
