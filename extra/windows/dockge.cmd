@echo off
REM Double-click to install (first run) and start Dockge on Windows.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0dockge.ps1" %*
pause
