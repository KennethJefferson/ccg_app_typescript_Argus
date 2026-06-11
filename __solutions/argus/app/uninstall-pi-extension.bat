@echo off
setlocal
pushd "%~dp0"
echo Uninstalling ARGUS PI extension...
node integrations\pi\uninstall-pi-extension.mjs %*
if errorlevel 1 (
  echo   Uninstall failed.
  popd
  exit /b 1
)
echo Removed ^(takes effect on the next PI session^).
popd
endlocal
