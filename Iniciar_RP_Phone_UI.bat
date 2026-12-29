@echo off
title RP Phone UI (Standalone)
cd /d "%~dp0"
echo Iniciando RP Phone UI em http://localhost:5175 ...
start "" "http://localhost:5175"
npm run dev
pause
