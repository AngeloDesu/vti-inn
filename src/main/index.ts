import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { openDb } from './db/open'
import { dailyBackup } from './domain/backup'
import { registerHandlers } from './ipc'

let win: BrowserWindow | null = null

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: 'Inn Desk',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.on('ready-to-show', () => win?.maximize())
  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })
  if (is.dev && process.env['ELECTRON_RENDERER_URL'])
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

// One copy only: two windows writing the same database file would be unsafe.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    electronApp.setAppUserModelId('com.inndesk.app')
    app.on('browser-window-created', (_, w) => optimizer.watchWindowShortcuts(w))

    const dataDir = app.getPath('userData')
    const dbFile = join(dataDir, 'inn.db')
    const backupDir = join(dataDir, 'backups')
    const db = openDb(dbFile)

    const runBackup = (): void =>
      void dailyBackup(db, backupDir).catch((e) => console.error('daily backup failed', e))
    runBackup()
    // The inn is 24/7 and the app may never be closed: check hourly, writes at most once a day.
    const timer = setInterval(runBackup, 60 * 60 * 1000)

    registerHandlers(ipcMain, db, {
      now: () => Date.now(),
      backupDir,
      dbFile,
      pickSavePath: async (defaultName, ext) => {
        const r = await dialog.showSaveDialog(win!, {
          defaultPath: defaultName,
          filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
        })
        return r.canceled || !r.filePath ? null : r.filePath
      },
      pickOpenPath: async () => {
        const r = await dialog.showOpenDialog(win!, {
          properties: ['openFile'],
          filters: [{ name: 'Backup', extensions: ['db'] }]
        })
        return r.canceled ? null : r.filePaths[0]
      },
      attention: () => {
        if (!win || win.isFocused()) return
        win.flashFrame(true)
        win.once('focus', () => win?.flashFrame(false))
      },
      restart: () => {
        clearInterval(timer)
        app.relaunch()
        app.exit(0)
      }
    })

    app.on('before-quit', () => {
      clearInterval(timer)
      if (db.open) db.close()
    })

    createWindow()
  })

  app.on('window-all-closed', () => app.quit())
}
