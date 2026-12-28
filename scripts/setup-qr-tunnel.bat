@echo off
title TableFlow Online QR Bridge (Cloudflare Tunnel)
echo.
echo Exposes ONLY your local TableFlow QR server over HTTPS so customer
echo phones on 4G/5G can scan table QR menus and order while your SQLite
echo database remains 100%% offline on this shop PC.
echo.

where cloudflared >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo [INFO] Install cloudflared first:
  echo   winget install --id Cloudflare.cloudflared
  echo Then re-run this script.
  pause
  exit /b 1
)

echo Copy the https://*.trycloudflare.com URL shown below and paste it into:
echo   TableFlow ^> Settings ^> Public Online QR Base URL
echo.
cloudflared tunnel --url http://127.0.0.1:3010
