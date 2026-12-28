@echo off
rem Starts Grim's Tether (builds it first if needed). It lives in the tray afterwards.
cd /d "%~dp0"
if not exist "dist\windows\GrimsTether.exe" (
    echo First run: building Grim's Tether, this takes a minute...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build.ps1" -Windows
    if errorlevel 1 (
        echo.
        echo Build failed. Make sure the .NET 9 SDK is installed: https://dotnet.microsoft.com/download
        pause
        exit /b 1
    )
)
start "" "dist\windows\GrimsTether.exe"
