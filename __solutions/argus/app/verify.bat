@echo off
setlocal enabledelayedexpansion
pushd "%~dp0"

REM ARGUS verify (§10.5) — two-tier "is everything OK" command.
REM   smoke tier (default, every run): suites + typechecks + UI build + ephemeral
REM     compose-up shape-assert + §11.2 egress smoke.
REM   bench tier (--bench, opt-in, §13): ingest-rate harness.
REM
REM FAST + DETERMINISTIC compose step: point .env's ARGUS_CLAUDE_DIR / ARGUS_PI_DIR
REM at two EMPTY dirs before running this (the Playwright config does the same) so
REM the first-boot tailer has nothing to drain. Against the real ~/.claude the deck
REM still answers (B15 drain-yield), just slower. For the bench, also set ARGUS_DEMO=1
REM in .env (the generic /api/ingest route is demo-gated).

set BENCH=0
if /I "%~1"=="--bench" set BENCH=1

echo ============================================================
echo  ARGUS verify  %~1
echo ============================================================

REM ----------------------------------------------------------------------------
REM §10.5 smoke [test] coverage — every smoke item is traceable to a suite file
REM (run by the bun suite below; "nothing implied but untested"):
REM   exhaustiveness  §4.4   -> exhaustiveness.test.ts
REM   status-machine  §6.1   -> status.test.ts
REM   election        §5.3   -> election.test.ts
REM   identity        §4.2a  -> identity.test.ts
REM   ccusage parity (pricing math/lookup) -> cost.test.ts
REM     NOTE: cost.test.ts proves the pricing math + lookup contract (exact>prefix,
REM     [1m]-variant guard, longest-prefix, 4-class cost, provider scope). The
REM     §10.5 "vendored ccusage corpus replayed vs meta.ccusage_pin" is NOT yet a
REM     test (no corpus/pin fixture exists) — documented gap, not covered here.
REM   install-roundtrip §12.13 -> installer-cc.test.ts + installer-pi.test.ts
REM   shim collector-down §12.12 -> shim.test.ts
REM   (egress §11.2 -> step [6/6]; ephemeral compose shape -> step [5/6])
REM ----------------------------------------------------------------------------
echo [1/6] Server test suite ^(bun test ./test^)...
call bun test ./test
if errorlevel 1 (
  echo   FAIL: server suite.
  popd
  exit /b 1
)

echo [2/6] Web test suite ^(web: bun run test^)...
pushd web
call bun run test
set WEBT=!errorlevel!
popd
if not "!WEBT!"=="0" (
  echo   FAIL: web suite.
  popd
  exit /b 1
)

echo [3/6] Typechecks ^(server + web^)...
call bun run typecheck
if errorlevel 1 (
  echo   FAIL: server typecheck.
  popd
  exit /b 1
)
pushd web
call bun run typecheck
set TCW=!errorlevel!
popd
if not "!TCW!"=="0" (
  echo   FAIL: web typecheck.
  popd
  exit /b 1
)

echo [4/6] Build the UI ^(web/dist for the container^)...
call bun run build
if errorlevel 1 (
  echo   FAIL: web build.
  popd
  exit /b 1
)

echo [5/6] Ephemeral compose up + shape assert...
call docker version >nul 2>&1
if errorlevel 1 (
  echo   FAIL: Docker not running ^(verify needs it for the compose smoke^).
  popd
  exit /b 1
)
docker compose up -d --build
if errorlevel 1 (
  echo   FAIL: compose up.
  popd
  exit /b 1
)
set /a t=0
:vh
set "H="
for /f "delims=" %%H in ('docker inspect --format "{{.State.Health.Status}}" argus 2^>nul') do set "H=%%H"
if "!H!"=="healthy" goto vhok
set /a t+=1
if !t! geq 50 (
  echo   FAIL: never healthy.
  docker compose logs --tail 30 argus
  docker compose down
  popd
  exit /b 1
)
ping -n 4 127.0.0.1 >nul 2>&1
goto vh
:vhok
REM §10.5: "compose up + SEED + assert shape". Seed via /api/ingest/cc (auth-class
REM ingest, NOT generic → NOT demo-gated; works without ARGUS_DEMO=1) so the shape
REM assert below runs against a POPULATED snapshot (>=1 session, non-empty today).
call node scripts\seed-smoke.mjs
set SEED=!errorlevel!
if not "!SEED!"=="0" (
  echo   FAIL: smoke seed.
  docker compose down
  popd
  exit /b 1
)
call node scripts\verify-shape.mjs
set SHAPE=!errorlevel!
docker compose down
if not "!SHAPE!"=="0" (
  echo   FAIL: /api shape assertion.
  popd
  exit /b 1
)

echo [6/6] Egress smoke ^(§11.2^)...
call node scripts\egress-smoke.mjs
if errorlevel 1 (
  echo   FAIL: egress smoke.
  popd
  exit /b 1
)

if not "%BENCH%"=="1" goto :nobench

REM --- BENCH tier (§13), opt-in. ingest-rate needs its OWN live server with
REM ARGUS_DEMO=1 (the generic /api/ingest route is demo-gated). Step [5/6] already
REM tore its compose down, so spin a fresh ephemeral one here off the same .env
REM (which must have ARGUS_DEMO=1 — see the header), then tear it down. Flat code
REM with goto labels (NOT a parenthesized block — labels inside () misparse).
echo === BENCH tier ^(§13^) ===
echo   ingest-rate: ephemeral compose up on a FRESH volume ^(ARGUS_DEMO=1^)...
REM down -v first: throughput on the synchronous write path degrades as the DB/WAL
REM grows, so a fresh empty volume gives the representative number.
docker compose down -v >nul 2>&1
docker compose up -d
if errorlevel 1 (
  echo   BENCH FAIL: compose up for bench.
  popd
  exit /b 1
)
set /a bt=0
:bvh
set "BH="
for /f "delims=" %%H in ('docker inspect --format "{{.State.Health.Status}}" argus 2^>nul') do set "BH=%%H"
if "!BH!"=="healthy" goto :bvhok
set /a bt+=1
if !bt! geq 50 (
  echo   BENCH FAIL: bench server never healthy.
  docker compose down
  popd
  exit /b 1
)
ping -n 4 127.0.0.1 >nul 2>&1
goto :bvh
:bvhok
REM ingest-rate is REPORT-ONLY (exits 0): §13 benches are opt-in + not smoke-gating,
REM and the >=2000 ev/s target is aspirational + hardware-dependent. It prints the
REM measured rate + a PASS/BELOW verdict; it does NOT fail verify on below-target
REM (set BENCH_STRICT=1 in the env to turn it into a hard regression gate).
call node scripts\bench\ingest-rate.mjs
set BR=!errorlevel!
docker compose down
if not "!BR!"=="0" (
  echo   BENCH FAIL: ingest-rate harness errored ^(BENCH_STRICT below-target, or server unreachable / not ARGUS_DEMO=1^).
  popd
  exit /b 1
)
echo   ^(Playwright first-paint bench: run 'bun run test:e2e' — logs 'fleet first paint: Nms'.^)
echo   ^(SSE-latency / 1M-row-query / shim-p95 benches: see scripts\bench\README — hardware-gated harnesses, not smoke-blocking.^)
:nobench

echo.
echo ALL CHECKS PASSED.
popd
endlocal
