const { app, BrowserWindow, Tray, Menu, shell, nativeImage, dialog, ipcMain } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const PORT = Number(process.env.PORT || 3010);
const APP_URL = `http://127.0.0.1:${PORT}`;
let mainWindow = null;
let tray = null;
let updateState = { status: 'idle', version: '', message: '' };

function setUpdateState(status, version = '', message = '') {
  updateState = { status, version, message };
  mainWindow?.webContents.send('tableflow:update-status', updateState);
}

autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.on('checking-for-update', () => setUpdateState('checking'));
autoUpdater.on('update-available', (info) => setUpdateState('available', info.version));
autoUpdater.on('update-not-available', () => setUpdateState('current'));
autoUpdater.on('download-progress', (progress) => setUpdateState('downloading', '', `${Math.round(progress.percent)}% downloaded`));
autoUpdater.on('update-downloaded', (info) => setUpdateState('downloaded', info.version));
autoUpdater.on('error', () => setUpdateState('error', '', 'Update check failed. Check the connection and release feed.'));

ipcMain.handle('tableflow:desktop-version', () => app.getVersion());
ipcMain.handle('tableflow:update-status', () => updateState);
ipcMain.handle('tableflow:update-check', async () => {
  if (!app.isPackaged) return { status: 'unavailable', message: 'Updates are available in the installed desktop app.' };
  try {
    await autoUpdater.checkForUpdates();
    return updateState;
  } catch {
    setUpdateState('error', '', 'Update check failed. Check the connection and release feed.');
    return updateState;
  }
});
ipcMain.handle('tableflow:update-download', async () => {
  if (!app.isPackaged) return { status: 'unavailable', message: 'Updates are available in the installed desktop app.' };
  try {
    await autoUpdater.downloadUpdate();
    return updateState;
  } catch {
    setUpdateState('error', '', 'Update download failed. Check the connection and release feed.');
    return updateState;
  }
});
ipcMain.handle('tableflow:update-install', () => {
  if (updateState.status !== 'downloaded') return { status: updateState.status, message: 'No downloaded update is ready to install.' };
  setImmediate(() => autoUpdater.quitAndInstall());
  return { status: 'installing', version: updateState.version };
});

// Single-instance lock so shop staff never open two conflicting servers
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

function getUserDataDirs() {
  const base = path.join(app.getPath('appData'), 'HostMesh');
  const dataDir = path.join(base, 'data');
  const backupDir = path.join(base, 'backups');
  const uploadsDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });
  return { base, dataDir, backupDir, uploadsDir, dbPath: path.join(dataDir, 'tableflow.sqlite') };
}

function getIconPath() {
  const p = path.join(__dirname, '..', 'build', 'icon.png');
  return fs.existsSync(p) ? p : undefined;
}

async function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${APP_URL}/api/health`);
      if (res.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function startEmbeddedServer() {
  const { dbPath, backupDir, uploadsDir } = getUserDataDirs();
  process.env.DB_PATH = dbPath;
  process.env.BACKUP_DIR = backupDir;
  process.env.UPLOADS_DIR = uploadsDir;
  process.env.PORT = String(PORT);
  process.env.HOST = '0.0.0.0';
  // Fresh shop installs launch the First-Run Setup Wizard with zero demo clutter
  process.env.TABLEFLOW_FRESH = '1';

  const serverEntry = path.join(__dirname, '..', 'server', 'bootstrap.js');
  await import(pathToFileURL(serverEntry).href);
  const ready = await waitForServer();
  if (!ready) {
    dialog.showErrorBox('HostMesh Startup Error', `Local server did not respond on ${APP_URL}.`);
  }
}

async function createWindow() {
  let initialUrl = APP_URL;
  try {
    const status = await fetch(`${APP_URL}/api/setup/status`).then((r) => r.json());
    if (status?.needsSetup) initialUrl = `${APP_URL}/setup`;
    else initialUrl = `${APP_URL}/login`;
  } catch {}

  const iconPath = getIconPath();
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'HostMesh — Restaurant Ordering, Kitchen Display & Billing',
    backgroundColor: '#f6f5f1',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadURL(initialUrl);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!app.isQuiting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const { backupDir, base } = getUserDataDirs();
  const iconPath = getIconPath();
  const icon = iconPath ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }) : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip(`HostMesh running locally on port ${PORT}`);
  const menu = Menu.buildFromTemplate([
    { label: 'Open HostMesh POS', click: () => mainWindow?.show() },
    { label: 'Open Kitchen Display', click: () => { mainWindow?.loadURL(`${APP_URL}/app/kitchen`); mainWindow?.show(); } },
    { label: 'Open Settings & QR Setup', click: () => { mainWindow?.loadURL(`${APP_URL}/app/settings`); mainWindow?.show(); } },
    { type: 'separator' },
    { label: 'Open Offline Backups Folder', click: () => shell.openPath(backupDir) },
    { label: 'Open Data Folder', click: () => shell.openPath(base) },
    { type: 'separator' },
    {
      label: 'Quit HostMesh',
      click: () => {
        app.isQuiting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => mainWindow?.show());
}

app.whenReady().then(async () => {
  try {
    await startEmbeddedServer();
    await createWindow();
    try { createTray(); } catch {}
    if (app.isPackaged) {
      setTimeout(() => {
        autoUpdater.checkForUpdates().catch(() => {
          setUpdateState('error', '', 'Update check failed. Check the connection and release feed.');
        });
      }, 10_000);
    }
  } catch (err) {
    dialog.showErrorBox('HostMesh Startup Error', String(err?.stack || err));
    app.quit();
  }
});

app.on('before-quit', () => {
  app.isQuiting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && app.isQuiting) {
    app.quit();
  }
});
