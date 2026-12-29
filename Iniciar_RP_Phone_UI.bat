@echo off
title PingChat
cd /d "%~dp0"
echo Starting PingChat on http://localhost:5175 ...
npm run dev -- --open
pause
