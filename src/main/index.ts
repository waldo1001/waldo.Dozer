import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import type { Diagnostics } from '../shared/diagnostics'
import { checkClaudeBinary, checkSqlite } from './platform/diagnostics'

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1100,
    height: 720,
    title: 'Claunes Agents',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  if (process.env['ELECTRON_RENDERER_URL']) {
    void window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

ipcMain.handle('diagnostics:get', async (): Promise<Diagnostics> => ({
  appVersion: app.getVersion(),
  electron: process.versions.electron ?? 'unknown',
  sqlite: checkSqlite(),
  claudeBinary: await checkClaudeBinary()
}))

void app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Decision 22: closing the window keeps the app running. Quit goes through the app menu.
app.on('window-all-closed', () => undefined)
