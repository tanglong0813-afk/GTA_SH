@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\dev.ps1" %*
set "GTA_SH_LAUNCH_RESULT=%errorlevel%"
if not "%GTA_SH_LAUNCH_RESULT%"=="0" (
    echo.
    echo Shanghai could not start. See the error above.
    if not "%GTA_SH_NO_PAUSE%"=="1" pause
)
exit /b %GTA_SH_LAUNCH_RESULT%
