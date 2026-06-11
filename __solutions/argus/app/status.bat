@echo off
setlocal
pushd "%~dp0"
echo === docker compose ps ===
docker compose ps
echo.
echo === /healthz ===
curl -s http://127.0.0.1:27487/healthz
echo.
popd
endlocal
