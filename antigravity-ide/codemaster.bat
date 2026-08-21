@echo off
node "%~dp0kookie.js" codemaster %*
if "%~1"=="" pause
