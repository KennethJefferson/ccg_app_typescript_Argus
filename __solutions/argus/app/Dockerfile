# syntax=docker/dockerfile:1

# ---- stage 1: build the web UI ----
# oven/bun:1 (bun 1.3.x) — full image: the web build runs `tsc --noEmit && vite
# build`, so it needs web's devDeps (vite/tsc). NOT --production here.
FROM oven/bun:1 AS web
WORKDIR /app/web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile
COPY web/ ./
RUN bun run build           # → /app/web/dist

# ---- stage 2: install server deps (production) ----
FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# ---- stage 3: runtime (non-root) ----
# oven/bun:1-slim is Debian 13 (trixie): apt-get, and useradd/groupadd (it has
# NEITHER adduser nor addgroup, so we use the shadow-utils tools directly).
FROM oven/bun:1-slim AS runtime
WORKDIR /app
# wget for the compose healthcheck (the slim image ships without it).
RUN apt-get update && apt-get install -y --no-install-recommends wget && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY src ./src
COPY fixtures ./fixtures
COPY package.json ./
COPY --from=web /app/web/dist ./web/dist
RUN mkdir -p /data /data/backup /host/claude /host/pi \
  && groupadd --system argus && useradd --system --gid argus --no-create-home argus \
  && chown -R argus:argus /app /data
USER argus
ENV ARGUS_PORT=27487 \
    ARGUS_DB=/data/argus.db \
    ARGUS_BACKUP_DIR=/data/backup \
    ARGUS_STATIC_DIR=/app/web/dist \
    ARGUS_CLAUDE_DIR=/host/claude \
    ARGUS_PI_DIR=/host/pi
EXPOSE 27487
CMD ["bun", "src/server.ts"]
