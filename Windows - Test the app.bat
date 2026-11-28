@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher\check-files.ps1"
echo.
echo Starting the app at http://localhost:8765 ...
start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0launcher\server.ps1"
echo The app opens in its own window. You can close this window.
timeout /t 5 >nul
