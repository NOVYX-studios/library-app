const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  create: () => ipcRenderer.invoke('create'),
  choose: key => ipcRenderer.invoke('choose', key),
  copyClaude: () => ipcRenderer.invoke('copy-claude'),
  chat: link => ipcRenderer.invoke('chat', link),
  group: (id, group) => ipcRenderer.invoke('group', id, group),
  layout: wanted => ipcRenderer.invoke('layout', wanted),
  pathOf: file => webUtils.getPathForFile(file),
  add: item => ipcRenderer.invoke('add', item),
});
