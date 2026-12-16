@echo off
title Verbali Riunioni
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Serve Node.js: scaricalo da https://nodejs.org e riprova.
  pause
  exit /b 1
)
where uv >nul 2>nul || (
  echo Serve uv: scaricalo da https://docs.astral.sh/uv e riprova.
  pause
  exit /b 1
)
if not exist node_modules call npm install
set PRONTO=1
if not exist modelli\whisper\completo set PRONTO=0
if not exist audio\.venv set PRONTO=0
if %PRONTO%==0 (
  echo Primo avvio: preparo la trascrizione e scarico i modelli, circa 1,7 GB.
  uv run --project audio python audio\scarica_modelli.py || (
    echo Download non riuscito: controlla la connessione e riprova.
    pause
    exit /b 1
  )
)
node server.js --apri
pause
