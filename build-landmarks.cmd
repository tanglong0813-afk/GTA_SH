@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-landmarks.ps1" %*
exit /b %errorlevel%
