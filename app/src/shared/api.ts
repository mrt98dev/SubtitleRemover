import type { AppInfo, AppSettings, EngineState, PackId, RuntimeStatus, SetupProgress } from './types'

/** API mà preload expose cho renderer qua `window.api`. */
export interface Api {
  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  runtimeStatus(): Promise<RuntimeStatus>
  installRuntime(opts: { pack: PackId | null; models: string[] }): Promise<RuntimeStatus>
  cancelInstall(): Promise<void>
  onSetupProgress(cb: (p: SetupProgress) => void): () => void
  getEngine(): Promise<EngineState>
  restartEngine(): Promise<EngineState>
  onEngineStatus(cb: (s: EngineState) => void): () => void
  openVideos(): Promise<string[]>
  chooseDir(): Promise<string | null>
  showItem(path: string): Promise<void>
  openPath(path: string): Promise<string>
  appInfo(): Promise<AppInfo>
  getPathForFile(file: File): string
}

export const IPC = {
  getSettings: 'settings:get',
  updateSettings: 'settings:update',
  runtimeStatus: 'runtime:status',
  installRuntime: 'runtime:install',
  cancelInstall: 'runtime:cancel',
  setupProgress: 'runtime:progress',
  getEngine: 'engine:get',
  restartEngine: 'engine:restart',
  engineStatus: 'engine:status',
  openVideos: 'dialog:openVideos',
  chooseDir: 'dialog:chooseDir',
  showItem: 'shell:showItem',
  openPath: 'shell:openPath',
  appInfo: 'app:info'
} as const

export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'flv', 'wmv', 'ts', 'mts', 'm2ts', 'mpg', 'mpeg', '3gp']
