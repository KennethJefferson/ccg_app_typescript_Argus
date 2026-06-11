import { test, expect } from "@playwright/test";

test.beforeAll(async ({ request }) => {
  // Seed one needs_you session via the real ingest path (ARGUS_DEMO=1 enables
  // the generic /api/ingest route). Guarantees at least one card.
  const res = await request.post("http://127.0.0.1:27487/api/ingest", {
    data: { source: "cc", session_id: "e2e-needs", ts: new Date().toISOString(),
            kind: "permission_request", name: "Bash", cwd: "/tmp/e2e", source_app: "e2e",
            payload: { tool_name: "Bash" }, ingest_path: "hook" },
  });
  expect(res.ok()).toBeTruthy();
});

test("Fleet renders the deck and shows a session card", async ({ page }) => {
  const start = Date.now();
  await page.goto("/");
  await expect(page.getByText("ARGUS")).toBeVisible();
  // The "Needs you" stat card is always-present chrome; once the seeded session
  // lands it ALSO appears as a group heading, so scope to the stat label (exact)
  // to avoid a strict-mode multi-match.
  await expect(page.getByText("Needs you", { exact: true })).toBeVisible();
  const paint = Date.now() - start;
  console.log(`fleet first paint: ${paint}ms`); // §13: ≤1s on bench hw (recorded)
  // The seeded session's source_app "e2e" should appear once the snapshot loads.
  await expect(page.getByText("e2e").first()).toBeVisible({ timeout: 10_000 });
});

test("command palette opens with Ctrl-K and navigates", async ({ page }) => {
  await page.goto("/");
  // Wait for the chrome to render so AppShell has mounted and its keydown
  // useEffect is attached — pressing Ctrl-K before the listener exists is a
  // no-op that would flake the toggle.
  await expect(page.getByText("ARGUS")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.getByPlaceholder("Jump to…")).toBeVisible();
  await page.getByText("Go to Live Tail").click();
  await expect(page).toHaveURL(/\/live$/);
});

test("a deep link to a session route serves the SPA (no 403/404 HTML)", async ({ page }) => {
  const res = await page.goto("/session/e2e-needs");
  expect(res?.status()).toBe(200);
  await expect(page.getByText("ARGUS")).toBeVisible();
});
