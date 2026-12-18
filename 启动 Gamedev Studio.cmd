@echo off
setlocal
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="
if exist "release\Gamedev Studio\Gamedev Studio.exe" (
  start "" "release\Gamedev Studio\Gamedev Studio.exe"
  exit /b
)
if not exist "node_modules\.bin\electron.cmd" (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd start
if errorlevel 1 goto failed
exit /b
:failed
echo Unable to start Gamedev Studio. See README.md.
pause
exit /b 1
