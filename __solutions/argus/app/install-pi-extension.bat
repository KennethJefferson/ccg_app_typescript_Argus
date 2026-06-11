@echo off
setlocal
pushd "%~dp0"
echo Installing ARGUS PI extension ^(copies argus-pi.ts into your PI extensions dir^)...
node integrations\pi\install-pi-extension.mjs %*
if errorlevel 1 (
  echo   Install failed ^(see message above^).
  popd
  exit /b 1
)
echo Done ^(takes effect on the next PI session^).
popd
endlocal
