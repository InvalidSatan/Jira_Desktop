@echo off
setlocal
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo Building JIRA Desktop renderer and Electron main process...
  call npm run build
  if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
  )
)

if not exist "dist-electron\main.cjs" (
  echo Building Electron main process...
  call npm run build:electron
  if errorlevel 1 (
    echo Electron build failed.
    pause
    exit /b 1
  )
)

if exist "%~dp0node_modules\electron\dist\electron.exe" (
  start "" "%~dp0node_modules\electron\dist\electron.exe" .
) else (
  start "" "%~dp0node_modules\.bin\electron.cmd" .
)
