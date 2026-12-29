@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-Web.ps1"
if errorlevel 1 (
  echo.
  echo Neko Arena failed to start. See the message above.
  pause
)
