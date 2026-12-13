const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron')
const path = require('node:path')
const { loadWorld } = require('./data.cjs')
const { findMap, installedMaps } = require('./maps.cjs')
app.setName('比赛地图查看器')
const modes = ['map', 'practice', 'battle', 'editor', 'preview']
const scenarios = ['battle', 'editor', 'preview']
const initialMode = process.argv.includes('--battle')
  ? 'battle'
  : process.argv.includes('--editor')
    ? 'editor'
    : 'map'
let selectedMap = findMap(process.argv.find((s) => s.startsWith('--map='))?.slice(6))?.id
let win
function showMode(mode) {
  win.loadFile(path.join(__dirname, '../dist/index.html'), { query: { mode, map: selectedMap } })
}
function open() {
  const available = installedMaps()
  if (!selectedMap) selectedMap = available.find((m) => m.id === 'tr')?.id || available[0]?.id || 'tr'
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
  showMode(initialMode)
}
app.whenReady().then(() => {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]),
  )
  ipcMain.on('open-mode', (event, mode, id) => {
    if (event.senderFrame !== win.webContents.mainFrame || !modes.includes(mode)) return
    if (id !== undefined) {
      if (mode !== 'map' || !installedMaps().some((m) => m.id === id)) return
      selectedMap = id
    }
    showMode(mode)
  })
  ipcMain.handle('export-scene', async (event, json) => {
    if (
      event.senderFrame !== win.webContents.mainFrame ||
      new URL(event.senderFrame.url).searchParams.get('mode') !== 'editor' ||
      typeof json !== 'string' ||
      json.length > 1500000 ||
      JSON.parse(json)?.version !== 1
    )
      throw Error('无效场景')
    const choice = await dialog.showSaveDialog(win, {
      title: '导出场景',
      defaultPath: '工坊场景.json',
      filters: [{ name: '场景 JSON', extensions: ['json'] }],
    })
    if (choice.canceled || !choice.filePath) return false
    if (path.extname(choice.filePath).toLowerCase() !== '.json') throw Error('请选择 JSON 文件')
    await require('node:fs/promises').writeFile(choice.filePath, json, 'utf8')
    return true
  })
  ipcMain.handle('list-maps', (event) => {
    if (event.senderFrame !== win.webContents.mainFrame) throw Error('无效窗口')
    return installedMaps()
  })
  ipcMain.handle('load-world', (event) => {
    if (event.senderFrame !== win.webContents.mainFrame) throw Error('无效窗口')
    const query = new URL(event.senderFrame.url).searchParams
    // The west-shore scenario and its saved edits have their own Turtle Rock coordinates.
    const scenario = scenarios.includes(query.get('mode'))
    return loadWorld(scenario, scenario ? 'tr' : query.get('map'))
  })
  open()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) open()
  })
})
app.on('window-all-closed', () => app.quit())
