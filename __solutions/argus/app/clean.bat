@echo off
setlocal
pushd "%~dp0"
echo Removing ARGUS containers + local image ^(data volume KEPT^)...
docker compose down --rmi local
if errorlevel 1 (
  echo   ERROR: clean failed.
  popd
  exit /b 1
)
echo Cleaned ^(history volume preserved^).
popd
endlocal
