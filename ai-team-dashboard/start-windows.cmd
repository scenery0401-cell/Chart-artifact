@echo off
rem AI team dashboard (Windows). For Galaxy on the same Wi-Fi: start-windows.cmd --lan
cd /d "%~dp0"
node server.js %*
pause
