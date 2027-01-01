# TableFlow — Windows `.exe` Installer & Shop Deployment Guide

This project is structured for **offline-first shop installation**:
- **Primary storage stays 100% local & offline** in `%APPDATA%\TableFlow\data\tableflow.sqlite`
- **Automatic daily local backups** are saved in `%APPDATA%\TableFlow\backups\` (last 14 retained)
- **Billing, table tabs, kitchen display (KDS), invoices, receipts, menu edits, expenses, and analytics** work even with **zero internet**
- **Local shop Wi-Fi (LAN)** works offline for kitchen/waiter tablets (`http://<shop-pc-ip>:3010`)
- **Only customer QR scans use the internet** (via a configurable **Public Online QR Base URL**, e.g. Cloudflare Tunnel)

---

## Option A — Build `TableFlow-Setup-1.0.0.exe` on GitHub Actions (Recommended)

Because building a Windows NSIS `.exe` installer works most reliably on Windows:

1. Push this folder to a GitHub repository.
2. Open **Actions → Build Windows Installer (.exe) → Run workflow** (or push a tag like `v1.0.0`).
3. Download the artifact **`TableFlow-Windows-Installer`** containing **`TableFlow-Setup-1.0.0.exe`**.
4. Copy `TableFlow-Setup-1.0.0.exe` onto a USB drive and bring it to the shop.

## Option B — Build `TableFlow-Setup-1.0.0.exe` on a Windows PC

```powershell
npm ci
npm install --no-save electron electron-builder
npm run build
npm run dist:win
```

Output installer: `release\TableFlow-Setup-1.0.0.exe`

---

## At the Shop: 5-Minute Installation Checklist

1. **Run `TableFlow-Setup-1.0.0.exe`** — creates Desktop & Start Menu shortcuts and keeps `%APPDATA%\TableFlow\` data safe across future updates.
2. **Complete the First-Run Setup Wizard** (`/setup` opens automatically on a fresh install):
   - **Step 1**: Shop name, address, phone, GST/tax rate, UPI ID, owner email & password, initial table count.
   - **Step 2**: Set up the workspace with its 14-day trial. All four packages require a paid licence after the trial. HostMesh subscriptions are manually billed: Starter is ₹399/month or ₹3,990/year, Table Orders is ₹799/month or ₹7,990/year, Full Suite is ₹1,299/month or ₹12,990/year, and Enterprise is ₹2,199/month or ₹21,990/year. Annual billing provides 2 months free. After confirming payment, issue the matching monthly or annual licence in Platform Admin and enter it in Settings. When any licence expires, restaurant operations lock until renewal; sign-in, Settings, licence activation, and backups remain available. Monthly keys require a build with monthly licence support; older installers must be updated first.
   - **Step 3**: Confirm local SQLite database path, enter the one-time online setup code, and optionally enter a custom online QR URL.
   - The code enables the public storefront and expires after 24 hours or first use. Generate one from the deployed API using the protected platform-admin key:
     ```powershell
     $secureKey = Read-Host "Platform admin key" -AsSecureString
     $adminKey = [System.Net.NetworkCredential]::new('', $secureKey).Password
     Invoke-RestMethod -Method Post -Uri "https://tableflow-public.vercel.app/api/provision-invite" -Headers @{ "x-platform-admin-key" = $adminKey }
     Remove-Variable adminKey, secureKey
     ```
     Give the returned `code` to the installer operator. Do not share the platform-admin key.
3. **Connect online QR (only if customers scan over 4G/5G)**:
   - Install Cloudflare Tunnel once: `winget install --id Cloudflare.cloudflared`
   - Run `scripts\setup-qr-tunnel.bat` (or set up a permanent named tunnel with `menu.shopdomain.com`).
   - Paste the `https://...` URL into **Settings → Public Online QR Base URL → Apply URL**.
   - Every QR code printed from **QR Codes** and **Payment QR** automatically encodes that online address.
   - *(Note: UPI Payment QR `upi://pay?...` already works offline without any tunnel!)*
4. **Print QR codes**: Open **QR Codes → Print All Cards**.
5. **Backups**: Use **Settings → Backup SQLite** anytime (plus automatic startup backups inside `%APPDATA%\TableFlow\backups\`).

## Standalone Alternative (No Electron)

If a shop PC already has Node.js 22+:
- Run `scripts\install-shop.bat` once to build and launch the Setup Wizard.
- Run `scripts\start-tableflow-lan.bat` daily for normal startup.
