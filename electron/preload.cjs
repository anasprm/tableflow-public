const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('tableflowDesktop', {
  isDesktop: true,
  platform: process.platform,
  version: '1.0.0',
});
