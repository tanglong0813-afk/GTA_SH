@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\prepare-walkways.ps1" %*
exit /b %errorlevel%
