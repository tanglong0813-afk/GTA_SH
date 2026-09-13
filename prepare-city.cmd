@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\prepare-city.ps1" %*
exit /b %errorlevel%
