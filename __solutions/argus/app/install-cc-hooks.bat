@echo off
setlocal
pushd "%~dp0"
echo Installing ARGUS Claude Code hooks ^(modifies ~/.claude/settings.json; CAS-safe, reversible^)...
echo   Flags: --force ^(override running-CC caution^), --http ^(native-http mode^), --url ^<url^>, --settings ^<path^>.
node integrations\cc\install-cc-hooks.mjs %*
if errorlevel 1 (
  echo   Install aborted/failed ^(see message above^).
  popd
  exit /b 1
)
echo Done. Hooks installed ^(uninstall with uninstall-cc-hooks.bat^).
popd
endlocal
