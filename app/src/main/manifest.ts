import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { PackId } from '@shared/types'
import type { FileEntry } from './downloader'

export interface PackEntry extends FileEntry {
  version: string
}

export interface ModelFile extends FileEntry {
  path: string // tương đối trong models_dir (khớp MODEL_FILES của engine)
}

export interface ModelEntry {
  required: boolean
  license?: string // ghi chú license hiển thị trước khi tải (vd. ProPainter: S-Lab, phi thương mại)
  files: ModelFile[]
}

export interface RuntimeManifest {
  schema: 1
  runtimeVersion: string
  packs: Partial<Record<PackId, PackEntry>>
  models: Record<string, ModelEntry>
}

function isEntry(e: unknown): e is FileEntry {
  const x = e as FileEntry
  return !!x && typeof x.size === 'number' && typeof x.sha256 === 'string' && Array.isArray(x.urls)
}

export function parseManifest(json: unknown): RuntimeManifest {
  const m = json as RuntimeManifest
  if (!m || m.schema !== 1 || typeof m.runtimeVersion !== 'string' || typeof m.packs !== 'object' || typeof m.models !== 'object') {
    throw new Error('runtime manifest không hợp lệ')
  }
  for (const [id, p] of Object.entries(m.packs)) {
    if (!isEntry(p) || typeof (p as PackEntry).version !== 'string') throw new Error(`pack ${id} không hợp lệ`)
  }
  for (const [id, model] of Object.entries(m.models)) {
    if (!Array.isArray(model.files) || !model.files.every((f) => isEntry(f) && typeof f.path === 'string')) {
      throw new Error(`model ${id} không hợp lệ`)
    }
  }
  return m
}

/** Đọc manifest theo thứ tự nguồn; nguồn lỗi thì thử nguồn kế tiếp. Trả về manifest + nguồn đã dùng. */
export async function loadManifest(
  sources: string[],
  fetchImpl: typeof fetch = fetch
): Promise<{ manifest: RuntimeManifest; source: string }> {
  const errors: string[] = []
  for (const src of sources) {
    try {
      let text: string
      if (src.startsWith('http:') || src.startsWith('https:')) {
        const res = await fetchImpl(src, { signal: AbortSignal.timeout(8000) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        text = await res.text()
      } else {
        text = await readFile(src.startsWith('file:') ? fileURLToPath(src) : src, 'utf8')
      }
      return { manifest: parseManifest(JSON.parse(text)), source: src }
    } catch (e) {
      errors.push(`${src}: ${(e as Error).message}`)
    }
  }
  throw new Error(`Không đọc được runtime manifest:\n${errors.join('\n')}`)
}
