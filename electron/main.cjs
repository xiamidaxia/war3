const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron')
const path = require('node:path')
const installedMaps = () => require('./maps.cjs').installedMaps()
app.setName('星炬谷')
const modes = ['vale', 'map', 'practice', 'battle', 'editor', 'preview']
const scenarios = ['battle', 'editor', 'preview']
const mapFlag = process.argv.find((s) => s.startsWith('--map='))
const initialMode = process.argv.includes('--battle')
  ? 'battle'
  : process.argv.includes('--editor')
    ? 'editor'
    : process.argv.includes('--legacy') || mapFlag
      ? 'map'
      : 'vale'
let selectedMap, win
function showMode(mode) {
  if (mode === 'vale') return win.loadFile(path.join(__dirname, '../dist/index.html'))
  const available = installedMaps()
  if (!selectedMap)
    selectedMap =
      require('./maps.cjs').findMap(mapFlag?.slice(6))?.id ||
      available.find((m) => m.id === 'tr')?.id ||
      available[0]?.id ||
      'tr'
  win.loadFile(path.join(__dirname, '../dist/legacy.html'), { query: { mode, map: selectedMap } })
}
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
  showMode(initialMode)
}
app.whenReady().then(() => {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]),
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
    if (event.senderFrame !== win.webContents.mainFrame || typeof json !== 'string' || json.length > 2e6)
      throw Error('无效场景')
    const url = new URL(event.senderFrame.url)
    const vale = url.pathname.endsWith('/index.html')
    const scene = JSON.parse(json)
    if (
      vale
        ? scene?.format !== 'vale/1'
        : url.searchParams.get('mode') !== 'editor' || scene?.version !== 1
    )
      throw Error('无效场景')
    const choice = await dialog.showSaveDialog(win, {
      title: '导出场景',
      defaultPath: vale ? '星炬谷地图.json' : '工坊场景.json',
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
    return require('./data.cjs').loadWorld(scenario, scenario ? 'tr' : query.get('map'))
  })
  open()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) open()
  })
})
app.on('window-all-closed', () => app.quit())
