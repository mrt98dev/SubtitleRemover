import { app, BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { Controller } from './controller'
import { autoUpdater } from 'electron-updater'
import { IPC } from '@shared/api'
import { registerIpc, sendToWindow } from './ipc'
import { initUpdater, type Updater, type UpdaterLike } from './updater'
import { Logger } from './log'
import { appPaths } from './paths'

// Cho phép tách userData (test smoke, chạy song song nhiều bản).
if (process.env.SR_USER_DATA) app.setPath('userData', process.env.SR_USER_DATA)
const SMOKE = process.env.SR_SMOKE === '1'

let win: BrowserWindow | null = null
let updater: Updater | null = null

function createWindow(log: Logger): BrowserWindow {
  const w = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    title: 'SubtitleRemover',
    backgroundColor: '#16181d',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  w.once('ready-to-show', () => !SMOKE && w.show())
  // Link ngoài mở bằng trình duyệt, không mở cửa sổ Electron mới.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  w.webContents.on('will-navigate', (e, url) => {
    if (url !== w.webContents.getURL()) e.preventDefault()
  })
  w.webContents.on('render-process-gone', (_e, d) => {
    log.error(`renderer gone: ${d.reason}`)
    if (SMOKE) app.exit(1)
  })
  w.webContents.on('console-message', (e) => {
    if (e.level === 'error') log.line(`[renderer] ${e.message}`)
  })
  if (SMOKE) {
    w.webContents.once('did-finish-load', () => setTimeout(() => app.exit(0), 2000))
    w.webContents.once('did-fail-load', () => app.exit(1))
  }
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void w.loadFile(join(__dirname, '../renderer/index.html'))
  return w
}

if (!app.requestSingleInstanceLock() && !SMOKE) {
  app.quit()
} else {
  const paths = appPaths()
  const log = new Logger(paths.logsDir)
  log.info(`SubtitleRemover ${app.getVersion()} ${process.platform}-${process.arch} packaged=${app.isPackaged}`)
  process.on('uncaughtException', (e) => log.error('uncaughtException', e))
  const ctl = new Controller(paths, log)

  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(async () => {
    try {
      await ctl.init()
    } catch (e) {
      log.error('init lỗi', e)
      if (SMOKE) app.exit(1)
    }
    registerIpc(ctl, () => win, () => updater)
    win = createWindow(log)
    updater = initUpdater(
      autoUpdater as unknown as UpdaterLike,
      { packaged: app.isPackaged, smoke: SMOKE, enabled: ctl.settings.get().autoUpdate, env: process.env },
      (s) => sendToWindow(win, IPC.updateStatus, s),
      (m) => log.info(m)
    )
    if (!SMOKE && ctl.runtime) void ctl.startEngine()
  })

  let quitting = false
  app.on('before-quit', (e) => {
    if (quitting) return
    quitting = true
    e.preventDefault()
    ctl.shutdown().finally(() => app.exit(0))
  })
  app.on('window-all-closed', () => app.quit())
}
