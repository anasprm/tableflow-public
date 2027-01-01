const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tableflowDesktop', {
  isDesktop: true,
  platform: process.platform,
  getVersion: () => ipcRenderer.invoke('tableflow:desktop-version'),
  updates: {
    getStatus: () => ipcRenderer.invoke('tableflow:update-status'),
    check: () => ipcRenderer.invoke('tableflow:update-check'),
    download: () => ipcRenderer.invoke('tableflow:update-download'),
    install: () => ipcRenderer.invoke('tableflow:update-install'),
    onStatus(callback) {
      const listener = (_event, status) => callback(status);
      ipcRenderer.on('tableflow:update-status', listener);
      return () => ipcRenderer.removeListener('tableflow:update-status', listener);
    },
  },
});
