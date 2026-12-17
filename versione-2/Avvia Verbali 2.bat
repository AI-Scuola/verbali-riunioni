@echo off
title Verbali Riunioni 2
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Serve Node.js: scaricalo da https://nodejs.org e riprova.
  pause
  exit /b 1
)
if not exist ..\controlli.js (
  echo Manca la cartella del programma: scaricala di nuovo intera.
  pause
  exit /b 1
)

rem Esiti di controlli.js: 1 non puo' partire, 2 mancano le librerie, 3 manca la parte audio
node ..\controlli.js >nul 2>nul
if %errorlevel%==2 (
  echo Scarico le librerie mancanti...
  call npm ci --prefix .. --no-audit --no-fund
  node ..\controlli.js >nul 2>nul
)
if not %errorlevel%==3 goto esito

where uv >nul 2>nul || (
  echo Per la trascrizione serve uv: scaricalo da https://docs.astral.sh/uv e riapri il programma.
  goto esito
)
echo Preparo la trascrizione e scarico i file mancanti: al primo avvio circa 1,7 GB.
uv sync --project ..\audio --reinstall --quiet
if not errorlevel 1 uv run --no-sync --project ..\audio python ..\audio\scarica_modelli.py

:esito
node ..\controlli.js >nul 2>nul
if %errorlevel%==1 goto fermo
if %errorlevel%==2 goto fermo
rem Il modello veloce e' facoltativo: se manca resta la modalita' accurata
if exist ..\modelli\parakeet\completo goto avvia
if not exist ..\audio\.venv\Scripts\python.exe goto avvia
echo Scarico il modello per la trascrizione veloce: circa 490 MB, solo la prima volta.
..\audio\.venv\Scripts\python.exe scarica_veloce.py || echo Download non riuscito: per ora usa la modalita' accurata.

:avvia
node server.js --apri
pause
exit /b 0

:fermo
node ..\controlli.js
echo.
echo Il programma non puo' partire finche' non risolvi gli errori indicati sopra.
pause
exit /b 1
