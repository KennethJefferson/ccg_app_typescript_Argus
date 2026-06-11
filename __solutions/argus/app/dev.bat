@echo off
setlocal
pushd "%~dp0"
echo Starting ARGUS DEV stack ^(server --watch; foreground^). Ctrl-C to stop.
echo   For UI hot-reload, run 'bun run dev:ui' in web\ separately ^(Vite :5173^).
echo   ^(Note: on Windows, server --watch reload may not fire across the bind-mount; restart the stack after src edits.^)
docker compose -f docker-compose.yml -f docker-compose.dev.yml up
popd
endlocal
