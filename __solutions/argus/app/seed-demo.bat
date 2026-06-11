@echo off
setlocal
pushd "%~dp0"
echo Seeding demo fleet to http://127.0.0.1:27487/api/ingest ...
echo   ^(requires the server running with ARGUS_DEMO=1 - set ARGUS_DEMO=1 in .env, or use dev.bat^)
set ARGUS_URL=http://127.0.0.1:27487
bun scripts\seed-demo.ts
if errorlevel 1 (
  echo   ERROR: seed failed ^(is the server up with ARGUS_DEMO=1?^).
  popd
  exit /b 1
)
echo Demo fleet seeded. Open http://127.0.0.1:27487/
popd
endlocal
