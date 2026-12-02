@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 goto use_python
py -3 -m automation serve --open --game
goto finish
:use_python
python -m automation serve --open --game
:finish
if errorlevel 1 pause
