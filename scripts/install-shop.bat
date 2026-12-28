@echo off
title TableFlow Shop Installer (Offline SQLite + Local Server)
echo.
echo ======================================================
echo   TableFlow Restaurant POS - First-Time Shop Setup
echo ======================================================
echo.

where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo [ERROR] Node.js 22+ is required. Download from https://nodejs.org/
  pause
  exit /b 1
)

set "DATA_DIR=%APPDATA%\TableFlow\data"
set "BACKUP_DIR=%APPDATA%\TableFlow\backups"
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"

echo [1/3] Installing dependencies...
call npm ci --omit=dev
if %ERRORLEVEL% NEQ 0 call npm install

echo [2/3] Building interface...
call npm run build

echo [3/3] Creating local startup configuration...
set "DB_PATH=%DATA_DIR%\tableflow.sqlite"
set "TABLEFLOW_FRESH=1"
set "PORT=3010"

echo.
echo Setup complete!
echo Offline SQLite database: %DB_PATH%
echo Automatic backups:       %BACKUP_DIR%
echo.
echo Starting TableFlow on http://localhost:3010/setup ...
start "" "http://localhost:3010/setup"
node --no-warnings server/index.js
