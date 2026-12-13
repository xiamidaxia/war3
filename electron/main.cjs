const { app, BrowserWindow, ipcMain, Menu } = require('electron')
const path = require('node:path')
const { loadWorld } = require('./data.cjs')
app.setName('海龟岛 · 地图查看器')
let win
function open() {
  win = new BrowserWindow({
    title: app.name,
    width: 1440,
    height: 930,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0e151c',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.loadFile(path.join(__dirname, '../dist/index.html'), {query: { mode: process.argv.includes('--battle')?'battle':process.argv.includes('--editor')?'editor':'map' }})
}
app.whenReady().then(() => {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]),
  )
  ipcMain.on('open-mode', (event, mode) => {
    if (event.senderFrame === win.webContents.mainFrame && ['map','practice','battle','editor','preview'].includes(mode))
      win.loadFile(path.join(__dirname, '../dist/index.html'), {
        query: { mode },
      })
  })
  ipcMain.handle('turtle-rock', (event) => {
    if (event.senderFrame !== win.webContents.mainFrame) throw Error('无效窗口')
    return loadWorld(['battle','editor','preview'].includes(new URL(event.senderFrame.url).searchParams.get('mode')))
  })
  open()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) open()
  })
})
app.on('window-all-closed', () => app.quit())
