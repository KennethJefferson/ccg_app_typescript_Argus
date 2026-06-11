@echo off
setlocal
pushd "%~dp0"
echo *** TEARDOWN: DESTROYS the argus-data volume ^(all captured history^) and removes images. ***
choice /C YN /M "Are you sure"
if errorlevel 2 (
  echo Aborted.
  popd
  exit /b 0
)
echo Tearing down ^(removing volumes + all images^)...
docker compose down -v --rmi all
if errorlevel 1 (
  echo   ERROR: teardown failed.
  popd
  exit /b 1
)
echo Teardown complete. History destroyed.
popd
endlocal
