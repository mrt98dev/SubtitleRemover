import { existsSync, readFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as tar from 'tar'
import type { PackId, RuntimeStatus, SetupProgress } from '@shared/types'
import { downloadFile, type FileEntry } from './downloader'
import { availablePacksFor } from './hardware'
import type { RuntimeManifest } from './manifest'

export interface RuntimeOptions {
  runtimeDir: string
  modelsDir: string
  manifest: RuntimeManifest
  platform: string
  arch: string
  recommendedPack: PackId | null
  devPython?: string | null // dev mode: dùng engine/.venv, không cần tải runtime
}

interface Installed {
  version: string
  sha256: string
}

export class RuntimeManager {
  constructor(private opts: RuntimeOptions) {}

  setManifest(m: RuntimeManifest): void {
    this.opts = { ...this.opts, manifest: m }
  }

  get manifest(): RuntimeManifest {
    return this.opts.manifest
  }

  packDir(pack: PackId): string {
    return join(this.opts.runtimeDir, pack)
  }

  private installed(pack: PackId): Installed | null {
    try {
      return JSON.parse(readFileSync(join(this.packDir(pack), 'installed.json'), 'utf8'))
    } catch {
      return null
    }
  }

  isPackInstalled(pack: PackId): boolean {
    const inst = this.installed(pack)
    return !!inst && existsSync(this.pythonFor(pack))
  }

  pythonFor(pack: PackId): string {
    return pack.startsWith('win-') ? join(this.packDir(pack), 'python', 'python.exe') : join(this.packDir(pack), 'python', 'bin', 'python3')
  }

  /** Python để chạy sidecar, null nếu chưa cài. */
  pythonPath(pack: PackId | null): string | null {
    if (this.opts.devPython && existsSync(this.opts.devPython)) return this.opts.devPython
    if (pack && this.isPackInstalled(pack)) return this.pythonFor(pack)
    return null
  }

  modelPresent(id: string): boolean {
    const m = this.opts.manifest.models[id]
    return !!m && m.files.every((f) => existsSync(join(this.opts.modelsDir, f.path)))
  }

  availablePacks(): PackId[] {
    return availablePacksFor(this.opts.platform, this.opts.arch).filter((p) => !!this.opts.manifest.packs[p]?.sha256)
  }

  status(chosen: PackId | null): RuntimeStatus {
    const dev = !!this.opts.devPython && existsSync(this.opts.devPython)
    const pack = chosen ?? this.opts.recommendedPack
    const models = Object.fromEntries(Object.keys(this.opts.manifest.models).map((id) => [id, this.modelPresent(id)]))
    const requiredModels = Object.entries(this.opts.manifest.models).filter(([, m]) => m.required).map(([id]) => id)
    const runtime = dev ? 'dev' : pack && this.isPackInstalled(pack) ? 'installed' : 'missing'
    const plan = this.plan(pack, requiredModels)
    return {
      runtime,
      pack,
      recommendedPack: this.opts.recommendedPack,
      availablePacks: this.availablePacks(),
      models,
      requiredModels,
      downloadSize: plan.reduce((s, f) => s + f.entry.size, 0),
      ready: runtime !== 'missing' && requiredModels.every((id) => models[id])
    }
  }

  /** Danh sách file cần tải để có pack + các model đã chọn. */
  plan(pack: PackId | null, modelIds: string[]): { name: string; entry: FileEntry; dest: string; kind: 'pack' | 'model' }[] {
    const out: { name: string; entry: FileEntry; dest: string; kind: 'pack' | 'model' }[] = []
    const dev = !!this.opts.devPython && existsSync(this.opts.devPython)
    if (!dev && pack) {
      const entry = this.opts.manifest.packs[pack]
      const inst = this.installed(pack)
      if (entry && !(inst && inst.sha256 === entry.sha256 && this.isPackInstalled(pack))) {
        out.push({ name: `${pack}-${entry.version}.tar.gz`, entry, dest: join(this.opts.runtimeDir, 'downloads', `${pack}-${entry.version}.tar.gz`), kind: 'pack' })
      }
    }
    for (const id of modelIds) {
      for (const f of this.opts.manifest.models[id]?.files ?? []) {
        const dest = join(this.opts.modelsDir, f.path)
        if (!existsSync(dest)) out.push({ name: f.path, entry: f, dest, kind: 'model' })
      }
    }
    return out
  }

  async install(pack: PackId | null, modelIds: string[], onProgress: (p: SetupProgress) => void, signal?: AbortSignal): Promise<void> {
    if (pack && !this.opts.manifest.packs[pack] && !this.pythonPath(pack)) {
      throw new Error(`Chưa có gói runtime "${pack}" trong manifest`)
    }
    const items = this.plan(pack, modelIds)
    const overallTotal = items.reduce((s, i) => s + i.entry.size, 0)
    let doneBefore = 0
    let lastT = Date.now()
    let lastBytes = 0
    let speed = 0
    for (const item of items) {
      await downloadFile(item.entry, item.dest, {
        signal,
        onProgress: (received, total) => {
          const now = Date.now()
          const overall = doneBefore + received
          if (now - lastT >= 500) {
            speed = ((overall - lastBytes) * 1000) / (now - lastT)
            lastT = now
            lastBytes = overall
          }
          onProgress({ phase: 'download', file: item.name, received, total, overallReceived: overall, overallTotal, bytesPerSecond: speed })
        }
      })
      doneBefore += item.entry.size
      if (item.kind === 'pack' && pack) {
        onProgress({ phase: 'extract', file: item.name, received: 0, total: 0, overallReceived: doneBefore, overallTotal, bytesPerSecond: 0 })
        await this.extractPack(pack, item.dest, item.entry)
      }
    }
    onProgress({ phase: 'done', file: '', received: 0, total: 0, overallReceived: overallTotal, overallTotal, bytesPerSecond: 0 })
  }

  private async extractPack(pack: PackId, archive: string, entry: FileEntry): Promise<void> {
    const target = this.packDir(pack)
    const tmp = `${target}.extract-${process.pid}-${Date.now()}`
    await rm(tmp, { recursive: true, force: true })
    await mkdir(tmp, { recursive: true })
    await tar.x({ file: archive, cwd: tmp })
    const version = this.opts.manifest.packs[pack]?.version ?? '0'
    await writeFile(join(tmp, 'installed.json'), JSON.stringify({ version, sha256: entry.sha256 } satisfies Installed))
    await rm(target, { recursive: true, force: true })
    await rename(tmp, target)
    await rm(archive, { force: true })
  }
}
