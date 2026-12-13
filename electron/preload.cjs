const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('island', {
  maps: () => ipcRenderer.invoke('list-maps'),
  exportScene: (json) => ipcRenderer.invoke('export-scene', json),
  load: () => ipcRenderer.invoke('load-world'),
  openMode: (mode, id) => ipcRenderer.send('open-mode', mode, id),
})
