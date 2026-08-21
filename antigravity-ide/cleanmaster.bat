@echo off
node "%~dp0kookie.js" cleanmaster %*
if "%~1"=="" pause
