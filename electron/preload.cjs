const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('island', {
  load: () => ipcRenderer.invoke('turtle-rock'),
  openMode: (mode) => ipcRenderer.send('open-mode', mode),
})
