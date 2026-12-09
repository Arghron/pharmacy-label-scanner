@echo off
title Pharmacy 2D Label Scanner (Offline Server)
cd /d "%~dp0"
echo Starting local offline server on http://localhost:8080 ...
start "" "http://localhost:8080/index.html"

where python >nul 2>nul
if %ERRORLEVEL%==0 (
  python start-server.py --port 8080
) else (
  echo Python not found; using built-in Windows PowerShell server...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-server-win.ps1" -Port 8080
)
pause
