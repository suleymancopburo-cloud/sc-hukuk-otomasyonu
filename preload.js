const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('state:get'),
  saveDebtors: (list) => ipcRenderer.invoke('debtors:save', list),
  saveConfig: (patch) => ipcRenderer.invoke('config:set', patch),
  saveDevice: (dev) => ipcRenderer.invoke('device:save', dev),
  removeDevice: (id) => ipcRenderer.invoke('device:remove', id),
  peers: () => ipcRenderer.invoke('peers:list'),
  sendChat: (args) => ipcRenderer.invoke('chat:send', args),
  pickFile: () => ipcRenderer.invoke('file:pick'),
  openFile: (p) => ipcRenderer.invoke('file:open', p),
  importPdfs: () => ipcRenderer.invoke('vekalet:import'),
  deleteVekalet: (id) => ipcRenderer.invoke('vekalet:delete', id),
  notify: (title, body) => ipcRenderer.invoke('notify', { title, body }),
  requestNotifications: () => ipcRenderer.invoke('notify:permission'),
  onMessage: (cb) => ipcRenderer.on('message:received', (_e, m) => cb(m)),
  setupStatus: () => ipcRenderer.invoke('setup:status'),
  setupInstall: (keys) => ipcRenderer.invoke('setup:install', keys),
  onSetupLog: (cb) => ipcRenderer.on('setup:log', (_e, t) => cb(t)),
});
