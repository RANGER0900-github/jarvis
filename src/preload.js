'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('jarvis', {
  dropped: (file) => require('electron').webUtils.getPathForFile(file),
  call: async (name, data) => {
    const { ok, value, error } = await ipcRenderer.invoke('jarvis', name, data);
    if (!ok) throw new Error(error);
    return value;
  },
  listen: (fn) => ipcRenderer.on('message', (_event, what, data) => fn(what, data)),
});
