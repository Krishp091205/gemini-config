@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_bot.ps1"
"C:\Users\Krish\MasterAgent\.venv-voice\Scripts\python.exe" "%~dp0bot_chat.py"
