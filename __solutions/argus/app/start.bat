@echo off
setlocal enabledelayedexpansion
pushd "%~dp0"

echo [1/4] Checking Docker...
docker version >nul 2>&1
if errorlevel 1 (
  echo   ERROR: Docker is not running. Start Docker Desktop and retry.
  popd
  exit /b 1
)

echo [2/4] Building image...
docker compose build
if errorlevel 1 (
  echo   ERROR: build failed.
  popd
  exit /b 1
)

echo [3/4] Starting service ^(detached^)...
docker compose up -d
if errorlevel 1 (
  echo   ERROR: compose up failed.
  popd
  exit /b 1
)

echo [4/4] Waiting for health ^(first boot can scan a large ~/.claude; up to ~150s^)...
set /a tries=0
:waithealth
set "HEALTH="
for /f "delims=" %%H in ('docker inspect --format "{{.State.Health.Status}}" argus 2^>nul') do set "HEALTH=%%H"
if "!HEALTH!"=="healthy" goto healthy
set /a tries+=1
if !tries! geq 50 (
  echo   NOTE: not 'healthy' yet ^(a large first-boot scan can take a while; the deck answers anyway^). Check logs.bat.
  goto opened
)
rem ping-based ~3s sleep: stdin-independent (timeout /t fails under redirected stdin).
ping -n 4 127.0.0.1 >nul 2>&1
goto waithealth

:healthy
echo   Healthy.
:opened
echo Opening http://127.0.0.1:27487/ ...
start "" "http://127.0.0.1:27487/"
docker compose ps
popd
endlocal
