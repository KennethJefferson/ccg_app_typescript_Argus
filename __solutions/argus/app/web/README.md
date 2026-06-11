# ARGUS web UI

React 19 + Vite + Tailwind v4 SPA. A pure consumer of the ARGUS read API + SSE stream — no server logic lives here.

## Build

    cd web && bun install && bun run build

Emits `web/dist/` (static SPA: `index.html` + hashed `assets/*` + bundled `fonts/*`). `bun run build` runs `tsc --noEmit && vite build`.

The repo-root convenience script `bun run build` (in `app/package.json`) runs this for you (`cd web && bun install && bun run build`).

## How it's served (production)

The Bun/Hono server serves `web/dist/` at `/`:
- `GET /` → the SPA shell (`index.html`).
- `GET /assets/*`, `/fonts/*` → static assets with long-lived immutable cache headers (hashed filenames); `index.html` is `no-cache`.
- Unknown non-asset routes (e.g. `/session/<id>`, `/live`) → SPA fallback to `index.html` at 200 (client-side routing).
- `/api/*` and `/healthz` are unaffected (the catch-all guards them → JSON 404 for unmatched API paths, never the SPA).

Served only when the server resolves a static dir: `staticDir` defaults to `<server>/../web/dist`; override with the `ARGUS_STATIC_DIR` env var (Docker points this at wherever it copies the build). If the dir is absent, the server runs API-only (`GET /` → JSON 404) — never crashes.

The static route is gated by an always-allow `"static"` auth class (loopback-only deck; assets carry no secrets; no token required even when `ARGUS_TOKEN` is set). The Host guard still applies to API routes; `static` is exempt (behaves like `health`).

## Dev

    bun run dev:ui     # Vite on :5173, proxies /api + /healthz → 127.0.0.1:27487

Run alongside the server (`bun run dev` from `app/`). The Vite dev server gives HMR; the API/SSE are proxied to the running Bun server.

## Docker (Plan 4) contract

- Builder stage: run `bun run build` (builds `web/`), then copy `web/dist` into the runtime image.
- Set `ARGUS_STATIC_DIR` in the runtime to the copied dist path.
- `start.bat` polls `/healthz`, then opens `http://127.0.0.1:27487/`.
- **Zero egress (§11.2):** the built bundle makes NO external requests — Geist/Geist Mono fonts are bundled locally under `web/public/fonts/` → `dist/fonts/` (OFL), no Google Fonts/CDN, no telemetry. Plan 4's egress smoke must still pass with the UI served.

## Tests

- Unit/component: `cd web && bun run test` (Vitest + jsdom). NOTE: use `bun run test` (Vitest), NOT `bun test` — Bun's native test runner has no DOM and reports false failures on the component tests.
- E2E (production path): from `app/`, `bun run build && bun run test:e2e` (Playwright; boots the real Bun server with isolated empty watch-dirs + a temp DB, serves the built SPA, asserts first-paint + palette nav + SPA deep-link). Requires chromium (`bunx playwright install chromium`).

## Stack notes

- Design tokens (§9.3) live in a plain `:root {}` block in `src/index.css` (NOT Tailwind `@theme` — `@theme` tree-shakes unused custom properties out of the production build; the UI consumes tokens via `bg-[var(--x)]` arbitrary-values + inline styles).
- The live data layer is a single SSE store (`src/lib/sse.ts`): hydrate from `/api/snapshot`, then apply `argus.hello`/`argus.event`/`argus.session` frames. The shell mounts one persistent SSE connection for the app lifetime (AppShell is a react-router layout route).
