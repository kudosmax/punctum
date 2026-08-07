'use strict'

const { contextBridge, ipcRenderer } = require('electron')

const invoke = async (channel, ...args) => {
  const result = await ipcRenderer.invoke(channel, ...args)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

contextBridge.exposeInMainWorld('si', {
  listPoems: () => invoke('poems:list'),
  createPoem: (dir) => invoke('poems:create', dir),
  savePoem: (rel, title, body) => invoke('poems:save', rel, title, body),
  deletePoem: (rel) => invoke('poems:delete', rel),
  movePoem: (rel, targetDir) => invoke('poems:move', rel, targetDir),
  saveFavorites: (rels) => invoke('favorites:save', rels),
  moveFolder: (rel, targetDir) => invoke('folders:move', rel, targetDir),
  createFolder: (parent) => invoke('folders:create', parent),
  renameFolder: (rel, newName) => invoke('folders:rename', rel, newName),
  deleteFolder: (rel) => invoke('folders:delete', rel),
  tidyPlan: () => invoke('poems:tidy-plan'),
  tidyApply: (moves) => invoke('poems:tidy-apply', moves),
  contextMenu: (target) => invoke('menu:context', target),
  folderMenu: () => invoke('folder:menu'),
  switchFolder: (folder) => invoke('folder:switch', folder),
  chooseFolder: () => invoke('folder:choose'),
  onNewPoem: (callback) => ipcRenderer.on('menu:new-poem', callback),
  onTidy: (callback) => ipcRenderer.on('menu:tidy', callback),
  onFlush: (callback) => ipcRenderer.on('app:flush', callback),
  flushed: () => ipcRenderer.send('app:flushed')
})
