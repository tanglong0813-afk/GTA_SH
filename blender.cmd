@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\toolchain.ps1" -LaunchBlender %*
exit /b %errorlevel%
