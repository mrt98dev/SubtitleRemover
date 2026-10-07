import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { engineDeviceArg } from '@shared/device'
import type { AppSettings, EngineState, PackId, RuntimeStatus, SetupProgress } from '@shared/types'
import { DEFAULT_MANIFEST_URL } from './config'
import { findTool } from './ffmpeg'
import { choosePack, detectGpus } from './hardware'
import type { Logger } from './log'
import { loadManifest } from './manifest'
import type { AppPaths } from './paths'
import { RuntimeManager } from './runtime'
import { SettingsStore } from './settingsStore'
import { Sidecar } from './sidecar'

type Listener<T> = (v: T) => void

/** Gom trạng thái main process: settings, runtime/model, sidecar engine. */
export class Controller {
  readonly settings: SettingsStore
  runtime!: RuntimeManager
  gpus: string[] = []
  manifestSource = ''
  private sidecar: Sidecar | null = null
  private installAbort: AbortController | null = null
  private engineListeners = new Set<Listener<EngineState>>()
  private engineState: EngineState = { status: 'stopped', port: null, token: null, error: null }

  constructor(readonly paths: AppPaths, readonly log: Logger) {
    this.settings = new SettingsStore(paths.settingsFile)
  }

  async init(): Promise<void> {
    this.gpus = await detectGpus().catch(() => [])
    const sources = [
      ...(process.env.SR_RUNTIME_MANIFEST ? [process.env.SR_RUNTIME_MANIFEST] : []),
      ...(existsSync(this.paths.userManifest) ? [this.paths.userManifest] : []),
      ...(app.isPackaged ? [DEFAULT_MANIFEST_URL] : []),
      this.paths.bundledManifest
    ]
    const { manifest, source } = await loadManifest(sources)
    
    // Ưu tiên tải models từ trong bộ cài (nếu app được build all-in-one và models có sẵn trong resources)
    for (const model of Object.values(manifest.models)) {
      for (const file of model.files) {
        if (file.parts) {
          for (const [i, p] of file.parts.entries()) {
            p.urls.unshift(`file://${join(this.paths.bundledModelsDir, file.path)}.p${i}`)
          }
        } else {
          file.urls.unshift(`file://${join(this.paths.bundledModelsDir, file.path)}`)
        }
      }
    }

    this.manifestSource = source
    this.log.info(`runtime manifest: ${source}; gpus: ${this.gpus.join(', ') || '-'}`)
    this.runtime = new RuntimeManager({
      runtimeDir: this.paths.runtimeDir,
      modelsDir: this.paths.modelsDir,
      manifest,
      platform: process.platform,
      arch: process.arch,
      recommendedPack: choosePack(process.platform, process.arch, this.gpus),
      devPython: this.paths.devPython
    })
  }

  runtimeStatus(): RuntimeStatus {
    return this.runtime.status(this.settings.get().runtimePack)
  }

  private installing: Promise<RuntimeStatus> | null = null

  /** Cài pack + model; gọi lại khi đang cài sẽ dùng chung lần cài đang chạy (không chạy song song). */
  installRuntime(pack: PackId | null, models: string[], onProgress: Listener<SetupProgress>): Promise<RuntimeStatus> {
    if (this.installing) return this.installing
    this.installing = this.doInstall(pack, models, onProgress).finally(() => {
      this.installing = null
    })
    return this.installing
  }

  private async doInstall(pack: PackId | null, models: string[], onProgress: Listener<SetupProgress>): Promise<RuntimeStatus> {
    const ac = new AbortController()
    this.installAbort = ac
    const required = this.runtimeStatus().requiredModels
    this.log.info(`bắt đầu cài runtime ${pack ?? '(dev)'} models=${[...required, ...models].join(',')}`)
    try {
      await this.runtime.install(pack, [...new Set([...required, ...models])], onProgress, ac.signal)
      if (pack) this.settings.update({ runtimePack: pack })
      this.log.info(`đã cài runtime ${pack ?? '(dev)'}`)
    } catch (e) {
      const cancelled = ac.signal.aborted
      this.log.error('cài runtime lỗi', e)
      onProgress({ phase: cancelled ? 'cancelled' : 'error', file: '', received: 0, total: 0, overallReceived: 0, overallTotal: 0, bytesPerSecond: 0, error: (e as Error).message })
      throw cancelled ? new Error('Đã huỷ') : e
    } finally {
      if (this.installAbort === ac) this.installAbort = null
    }
    const st = this.runtimeStatus()
    if (st.ready) void this.startEngine()
    return st
  }

  cancelInstall(): void {
    this.installAbort?.abort()
  }

  onEngine(cb: Listener<EngineState>): () => void {
    this.engineListeners.add(cb)
    return () => this.engineListeners.delete(cb)
  }

  getEngine(): EngineState {
    return this.engineState
  }

  private setEngine(s: EngineState): void {
    this.engineState = s
    for (const l of this.engineListeners) l(s)
  }

  /** Khởi động engine nếu runtime + model đã sẵn sàng. */
  async startEngine(): Promise<void> {
    const st = this.runtimeStatus()
    const python = this.runtime.pythonPath(st.pack)
    if (!st.ready || !python) return
    await this.sidecar?.stop()
    const s: AppSettings = this.settings.get()
    const env: NodeJS.ProcessEnv = {
      VSR_MODELS_DIR: this.paths.modelsDir,
      VSR_CACHE_DIR: this.paths.cacheDir,
      PYTHONPATH: this.paths.enginePath
    }
    const ffmpeg = findTool('ffmpeg', this.paths.bundledBin)
    const ffprobe = findTool('ffprobe', this.paths.bundledBin)
    if (ffmpeg) env.VSR_FFMPEG = ffmpeg
    if (ffprobe) env.VSR_FFPROBE = ffprobe
    const device = engineDeviceArg(s.device, st.pack, process.platform)
    this.log.info(`start engine: ${python} --device ${device} (ffmpeg=${ffmpeg ?? 'PATH'})`)
    const sc = new Sidecar({
      command: python,
      args: ['-m', 'vsr_engine', 'serve', '--device', device],
      cwd: this.paths.enginePath,
      env,
      log: (l) => {
        this.log.line(l)
        import('electron').then(({ BrowserWindow }) => {
          BrowserWindow.getAllWindows().forEach((w) => {
            if (!w.isDestroyed()) w.webContents.send('engineLog', l)
          })
        }).catch(() => {})
      }
    })
    sc.on('status', (es: EngineState) => this.setEngine(es))
    this.sidecar = sc
    try {
      await sc.start()
    } catch (e) {
      this.log.error('engine không khởi động được', e)
      if (sc.state.status !== 'crashed') this.setEngine({ ...sc.state, status: 'failed', error: (e as Error).message })
    }
  }

  async restartEngine(): Promise<EngineState> {
    await this.startEngine()
    return this.engineState
  }

  async shutdown(): Promise<void> {
    this.installAbort?.abort()
    await this.sidecar?.stop()
  }
}
