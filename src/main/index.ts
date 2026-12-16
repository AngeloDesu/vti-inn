import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { openDb } from './db/open'
import nodemailer from 'nodemailer'
import { dailyBackup } from './domain/backup'
import { getSettings } from './domain/catalog'
import { deliverRemittances, type MailMessage } from './domain/remittance'
import { registerHandlers } from './ipc'

// The data folder stays %APPDATA%\inn-desk whatever the product is called, so renaming the app
// never strands the database. (--user-data-dir still wins, for test copies.)
if (!app.commandLine.hasSwitch('user-data-dir'))
  app.setPath('userData', join(app.getPath('appData'), 'inn-desk'))

let win: BrowserWindow | null = null

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: 'VTI Inn Desk',
    icon,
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
    // Renders the remittance slip to PDF in a hidden window with scripts off.
    const toPdf = async (html: string): Promise<Buffer> => {
      const w = new BrowserWindow({
        show: false,
        webPreferences: { javascript: false, sandbox: true }
      })
      try {
        await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
        return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true })
      } finally {
        w.destroy()
      }
    }
    // shortcut: Gmail only (an app password), add host/port settings if another provider is needed
    const sendMail = async (m: MailMessage): Promise<void> => {
      const s = getSettings(db)
      await nodemailer
        .createTransport({ service: 'gmail', auth: { user: s.smtp_user, pass: s.smtp_pass } })
        .sendMail(m)
    }
    const retryEmail = (): void =>
      void deliverRemittances(db, sendMail, toPdf, Date.now()).catch((e) =>
        console.error('remittance email failed', e)
      )

    runBackup()
    // The inn is 24/7 and the app may never be closed: check hourly, writes at most once a day.
    // Unsent remittance emails (no internet, say) are retried on the same beat.
    const timer = setInterval(() => (runBackup(), retryEmail()), 60 * 60 * 1000)
    setTimeout(retryEmail, 30_000)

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
      toPdf,
      sendMail,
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
