@echo off
setlocal
pushd "%~dp0"
echo Tailing ARGUS logs ^(Ctrl-C to stop^)...
docker compose logs -f --tail 200
popd
endlocal
