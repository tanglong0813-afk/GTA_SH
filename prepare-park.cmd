@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\prepare-fuxing-park.ps1" %*
exit /b %errorlevel%
