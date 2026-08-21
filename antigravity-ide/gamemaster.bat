@echo off
node "%~dp0kookie.js" gamemaster %*
if "%~1"=="" pause
