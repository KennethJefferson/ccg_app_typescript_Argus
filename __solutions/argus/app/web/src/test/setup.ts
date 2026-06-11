import "@testing-library/jest-dom/vitest";

// jsdom ships no ResizeObserver; cmdk's <Command.List> measures itself with one
// on mount. Provide a no-op stub so palette/overlay components render in tests.
if (!("ResizeObserver" in globalThis)) {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// jsdom also lacks Element.scrollIntoView; cmdk calls it to keep the selected
// command item in view. No-op it so the palette renders without throwing.
if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = function () {};
}
