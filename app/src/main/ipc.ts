import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { IPC, VIDEO_EXTENSIONS } from '@shared/api'
import type { AppInfo, AppSettings, PackId } from '@shared/types'
import type { Controller } from './controller'

const str = (v: unknown): string => {
  if (typeof v !== 'string' || !v) throw new Error('tham số không hợp lệ')
  return v
}

export function registerIpc(ctl: Controller, getWindow: () => BrowserWindow | null): void {
  const send = (channel: string, payload: unknown): void => {
    const w = getWindow()
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload)
  }
  ctl.onEngine((s) => send(IPC.engineStatus, s))

  ipcMain.handle(IPC.getSettings, () => ctl.settings.get())
  ipcMain.handle(IPC.updateSettings, async (_e, patch: Partial<AppSettings>) => {
    const before = ctl.settings.get()
    const after = ctl.settings.update(patch ?? {})
    if (before.device !== after.device && ctl.getEngine().status !== 'stopped') void ctl.restartEngine()
    return after
  })
  ipcMain.handle(IPC.runtimeStatus, () => ctl.runtimeStatus())
  ipcMain.handle(IPC.installRuntime, (_e, opts: { pack: PackId | null; models: string[] }) =>
    ctl.installRuntime(opts?.pack ?? null, Array.isArray(opts?.models) ? opts.models.map(str) : [], (p) => send(IPC.setupProgress, p))
  )
  ipcMain.handle(IPC.cancelInstall, () => ctl.cancelInstall())
  ipcMain.handle(IPC.getEngine, () => ctl.getEngine())
  ipcMain.handle(IPC.restartEngine, () => ctl.restartEngine())
  ipcMain.handle(IPC.openVideos, async () => {
    const w = getWindow()
    const opts: Electron.OpenDialogOptions = {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Video', extensions: VIDEO_EXTENSIONS }]
    }
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? [] : r.filePaths
  })
  ipcMain.handle(IPC.chooseDir, async () => {
    const w = getWindow()
    const opts: Electron.OpenDialogOptions = { properties: ['openDirectory', 'createDirectory'] }
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })
  ipcMain.handle(IPC.showItem, (_e, p: unknown) => shell.showItemInFolder(str(p)))
  ipcMain.handle(IPC.openPath, (_e, p: unknown) => shell.openPath(str(p)))
  ipcMain.handle(IPC.appInfo, (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    gpus: ctl.gpus,
    logsDir: ctl.paths.logsDir
  }))
}
