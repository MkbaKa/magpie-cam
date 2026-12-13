@echo off
powershell.exe -NoProfile -File "%~dp0manage.ps1" Gallery
if errorlevel 1 pause
