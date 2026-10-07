import { app } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface AppPaths {
  enginePath: string // thư mục chứa package vsr_engine (PYTHONPATH)
  bundledBin: string // ffmpeg/ffprobe đóng gói
  bundledManifest: string
  bundledModelsDir: string // thư mục models đóng gói sẵn trong file cài đặt
  userManifest: string // userData/runtime-manifest.json (ghi đè, dùng để test pack build local)
  runtimeDir: string
  modelsDir: string
  devPython: string | null
  logsDir: string
  cacheDir: string
  settingsFile: string
}

export function appPaths(): AppPaths {
  const userData = app.getPath('userData')
  const packaged = app.isPackaged
  const appRoot = app.getAppPath() // dev: thư mục app/
  const res = process.resourcesPath
  const win = process.platform === 'win32'
  const engineDev = join(appRoot, '..', 'engine')
  return {
    enginePath: packaged ? join(res, 'engine') : engineDev,
    bundledBin: packaged ? join(res, 'bin') : join(appRoot, 'resources', 'bin', `${process.platform}-${process.arch}`),
    bundledManifest: packaged ? join(res, 'runtime-manifest.json') : join(appRoot, 'resources', 'runtime-manifest.json'),
    bundledModelsDir: packaged ? join(res, 'models') : join(appRoot, 'resources', 'models'),
    userManifest: join(userData, 'runtime-manifest.json'),
    runtimeDir: join(userData, 'runtime'),
    modelsDir: process.env.SR_MODELS_DIR ?? (packaged ? join(userData, 'models') : join(homedir(), '.subtitle-remover', 'models')),
    devPython: packaged ? null : join(engineDev, '.venv', win ? 'Scripts' : 'bin', win ? 'python.exe' : 'python'),
    logsDir: join(userData, 'logs'),
    cacheDir: join(userData, 'cache'),
    settingsFile: join(userData, 'settings.json')
  }
}
