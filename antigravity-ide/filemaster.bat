@echo off
node "%~dp0kookie.js" filemaster %*
if "%~1"=="" pause
