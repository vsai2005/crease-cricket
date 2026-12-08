@echo off
setlocal
cd /d "%~dp0"
rem The watchdog restarts the control room if it ends unexpectedly. A second copy exits at once.
rem DISABLED (direct Claude Code development): start "Cricket watchdog" /min cmd /c "py -3 -m automation watchdog || python -m automation watchdog"
where py >nul 2>nul
if errorlevel 1 goto use_python
py -3 -m automation serve --open --game
goto finish
:use_python
python -m automation serve --open --game
:finish
if errorlevel 1 pause
