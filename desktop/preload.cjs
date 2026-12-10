'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('brandKitDesktop', {
  platform: process.platform,
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  getStatus: () => ipcRenderer.invoke('settings:get'),
  saveKey: (input) => ipcRenderer.invoke('settings:save-key', input),
  clearKey: () => ipcRenderer.invoke('settings:clear-key'),
  saveZip: (input) => {
    const bytes = input?.bytes
    const payload =
      bytes instanceof Uint8Array
        ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
        : bytes
    return ipcRenderer.invoke('file:save-zip', {
      filename: input?.filename,
      bytes: payload,
    })
  },
  showInFolder: (filePath) => ipcRenderer.invoke('file:show', filePath),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  onOpenSettings: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('settings:open', listener)
    return () => ipcRenderer.removeListener('settings:open', listener)
  },
})
