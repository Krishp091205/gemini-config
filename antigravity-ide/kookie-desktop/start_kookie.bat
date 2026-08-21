@echo off
title ⚡ KOOKIE — Desktop AI Agent
cd /d "%~dp0"

echo =====================================================================
echo   ⚡ KOOKIE — Live Desktop AI Agent for Krish
echo =====================================================================
echo.

if not exist node_modules (
  echo   Installing dependencies (first run)...
  call npm install
  if errorlevel 1 goto :error
)

echo   Launching Kookie (Claude Code agent auto-starts with it)...
start "" /B npm start

echo.
echo   ⚡ PikaPi! Kookie is live on your desktop!
echo   Claude Code (fast mode) auto-launches through OmniRoute -> Antigravity.
echo   Tip: Press Ctrl+Shift+K anytime to wake Kookie.
echo   Kookie lives in the system tray — right-click to quit.
echo.
exit /b 0

:error
echo   [ERROR] npm install failed. Please run it manually:
echo     cd kookie-desktop
echo     npm install
pause
exit /b 1
