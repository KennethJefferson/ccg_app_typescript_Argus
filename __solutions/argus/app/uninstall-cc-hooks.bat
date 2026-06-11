@echo off
setlocal
pushd "%~dp0"
echo Uninstalling ARGUS Claude Code hooks ^(removes argus entries by marker; does NOT restore a backup^)...
node integrations\cc\uninstall-cc-hooks.mjs %*
if errorlevel 1 (
  echo   Uninstall failed ^(see message above^).
  popd
  exit /b 1
)
echo Done. ARGUS hooks removed.
popd
endlocal
