@echo off
title TableFlow Local Server (Offline-First)
set "DATA_DIR=%APPDATA%\TableFlow\data"
set "BACKUP_DIR=%APPDATA%\TableFlow\backups"
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"

set "DB_PATH=%DATA_DIR%\tableflow.sqlite"
set "BACKUP_DIR=%BACKUP_DIR%"
set "TABLEFLOW_FRESH=1"
set "PORT=3010"
set "HOST=0.0.0.0"

echo Starting TableFlow offline server on http://localhost:3010 ...
start "" "http://localhost:3010"
node --no-warnings server/index.js
