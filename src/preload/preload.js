'use strict';
// Única ponte entre a interface e o sistema. A interface não tem Node, só estas duas funções.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('claudio', {
  invoke(channel, payload) {
    if (typeof channel !== 'string' || !/^[a-z]+:[A-Za-z]+$/.test(channel)) return Promise.reject(new Error('Canal inválido'));
    return ipcRenderer.invoke('claudio:invoke', channel, payload);
  },
  on(handler) {
    const listener = (_e, msg) => handler(msg);
    ipcRenderer.on('claudio:event', listener);
    return () => ipcRenderer.removeListener('claudio:event', listener);
  },
});
