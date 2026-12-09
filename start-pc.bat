@echo off
title Pharmacy 2D Label Scanner (Offline Server)
cd /d "%~dp0"
echo Starting local offline server on http://localhost:8080 ...
start "" "http://localhost:8080/index.html"
python start-server.py --port 8080
pause
