import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC, type Api } from '@shared/api'

function on<T>(channel: string, cb: (v: T) => void): () => void {
  const h = (_e: Electron.IpcRendererEvent, v: T): void => cb(v)
  ipcRenderer.on(channel, h)
  return () => ipcRenderer.removeListener(channel, h)
}

const api: Api = {
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  updateSettings: (patch) => ipcRenderer.invoke(IPC.updateSettings, patch),
  runtimeStatus: () => ipcRenderer.invoke(IPC.runtimeStatus),
  installRuntime: (opts) => ipcRenderer.invoke(IPC.installRuntime, opts),
  cancelInstall: () => ipcRenderer.invoke(IPC.cancelInstall),
  onSetupProgress: (cb) => on(IPC.setupProgress, cb),
  getEngine: () => ipcRenderer.invoke(IPC.getEngine),
  restartEngine: () => ipcRenderer.invoke(IPC.restartEngine),
  onEngineStatus: (cb) => on(IPC.engineStatus, cb),
  onEngineLog: (cb) => on('engineLog', cb),
  openVideos: () => ipcRenderer.invoke(IPC.openVideos),
  chooseDir: () => ipcRenderer.invoke(IPC.chooseDir),
  showItem: (p) => ipcRenderer.invoke(IPC.showItem, p),
  openPath: (p) => ipcRenderer.invoke(IPC.openPath, p),
  appInfo: () => ipcRenderer.invoke(IPC.appInfo),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  getUpdateStatus: () => ipcRenderer.invoke(IPC.updateGet),
  checkForUpdates: () => ipcRenderer.invoke(IPC.updateCheck),
  installUpdate: () => ipcRenderer.invoke(IPC.updateInstall),
  onUpdateStatus: (cb) => on(IPC.updateStatus, cb),
  exportReport: () => ipcRenderer.invoke(IPC.exportReport)
}

contextBridge.exposeInMainWorld('api', api)
