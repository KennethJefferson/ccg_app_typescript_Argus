@echo off
setlocal
pushd "%~dp0"
echo Stopping ARGUS ^(history volume kept^)...
docker compose down
if errorlevel 1 (
  echo   ERROR: compose down failed.
  popd
  exit /b 1
)
echo Stopped.
popd
endlocal
