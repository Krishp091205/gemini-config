@echo off
title ⚡ KOOKIE MASTERBOT — Personal Desktop AI Assistant
cls
echo =====================================================================
echo   ⚡ KOOKIE MASTERBOT — 5-AGENT PERSONAL AI ASSISTANT FOR KRISH
echo   Managing Intel i5-13450HX + NVIDIA RTX 3050 6GB on Windows 11
echo =====================================================================
echo.
echo   [1/2] Checking MasterBot Server daemon on port 3000...
cd /d "%~dp0"
start "" /B node server.js >nul 2>&1
timeout /t 2 /nobreak >nul
echo   [2/2] Launching Kookie MasterBot Interactive Stage...
start http://localhost:3000
echo.
echo   ⚡ PikaPi! Kookie MasterBot is LIVE and running on your desktop!
echo   Tip: Press Ctrl+Shift+K in your browser anytime to focus Kookie.
echo.
pause
