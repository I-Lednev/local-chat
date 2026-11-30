@echo off
setlocal
chcp 65001 >nul
title Local Chat
cd /d "%~dp0"

set "PYEXE=%~dp0runtime\python\python.exe"

if exist "%PYEXE%" goto run

where py >nul 2>nul
if not errorlevel 1 (
  py -3 server.py %*
  goto end
)
where python >nul 2>nul
if not errorlevel 1 (
  python server.py %*
  goto end
)

echo.
echo   Python not found. The folder runtime\python must be next to this file.
echo.
pause
exit /b 1

:run
"%PYEXE%" server.py %*
if errorlevel 1 pause

:end
endlocal