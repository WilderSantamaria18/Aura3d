'use strict';

/**
 * electron/miniIslandPreload.cjs — Preload aislado para la minibarra flotante superior
 * (`contextIsolation: true`, `sandbox: true`).
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('auraIsland', {
  onState: (cb) => {
    const listener = (_event, state) => cb(state);
    ipcRenderer.on('aura:island-state', listener);
    return () => ipcRenderer.removeListener('aura:island-state', listener);
  },
  sendCommand: (cmd) => ipcRenderer.send('aura:island-command', cmd),
  restore: () => ipcRenderer.send('aura:island-restore'),
  dismiss: () => ipcRenderer.send('aura:island-dismiss'),
});
