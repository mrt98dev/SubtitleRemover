import { outputPath } from '@shared/outputName'
import type { AppSettings, Job, Algorithm, Region, RegionKind, RemoveSpec, VideoInfo } from '@shared/types'
import { defaultLogoBox, scaleBbox, suggestSubtitleBox } from '../../shared/geometry'

export interface QueueItem {
  id: string
  path: string
  name: string
  info: VideoInfo | null // null khi đang probe
  error: string | null
  regions: Region[]
  algorithm: Algorithm
  job: Job | null // job xoá gần nhất
  proxy: string | null // đường dẫn proxy trong cache engine
  proxyJobId: string | null
}

export const baseName = (p: string): string => p.split(/[\\/]/).pop() ?? p

export function nextRegionId(regions: Region[]): string {
  let n = regions.length + 1
  while (regions.some((r) => r.id === `r${n}`)) n++
  return `r${n}`
}

export function newRegion(kind: RegionKind, video: VideoInfo, regions: Region[]): Region {
  const bbox = kind === 'subtitle' ? suggestSubtitleBox(video.width, video.height) : defaultLogoBox(video.width, video.height)
  return { id: nextRegionId(regions), kind, bbox, time_range: null, detect: kind === 'subtitle' ? 'auto' : 'fixed', mask: null }
}

let seq = 0
export function makeItem(path: string): QueueItem {
  return { id: `v${++seq}-${Date.now().toString(36)}`, path, name: baseName(path), info: null, error: null, regions: [], algorithm: 'sttn', job: null, proxy: null, proxyJobId: null }
}

/** Thêm file vào hàng đợi, bỏ file đã có. */
export function addPaths(items: QueueItem[], paths: string[]): { items: QueueItem[]; added: QueueItem[] } {
  const seen = new Set(items.map((i) => i.path))
  const added: QueueItem[] = []
  for (const p of paths) {
    if (seen.has(p)) continue
    seen.add(p)
    added.push(makeItem(p))
  }
  return { items: [...items, ...added], added }
}

/** Copy Region sang video khác độ phân giải: scale bbox; mask (PNG) giữ nguyên vì engine resize theo bbox. */
export function scaleRegions(regions: Region[], from: VideoInfo, to: VideoInfo): Region[] {
  return regions.map((r) => ({ ...r, bbox: scaleBbox(r.bbox, from, to) }))
}

export function applyRegionsToAll(items: QueueItem[], sourceId: string): QueueItem[] {
  const src = items.find((i) => i.id === sourceId)
  if (!src?.info) return items
  return items.map((it) =>
    it.id === src.id || !it.info || isActive(it.job) ? it : { ...it, regions: scaleRegions(src.regions, src.info!, it.info), algorithm: src.algorithm }
  )
}

export function buildSpec(item: QueueItem, settings: Pick<AppSettings, 'outputDir' | 'nameTemplate' | 'encoder'>): RemoveSpec {
  if (!item.info) throw new Error('video chưa sẵn sàng')
  return {
    source: item.path,
    output: outputPath(item.path, settings),
    algorithm: item.algorithm,
    encoder: settings.encoder,
    regions: item.regions.map((r) => ({
      id: r.id,
      kind: r.kind,
      bbox: r.bbox,
      time_range: r.time_range ?? null,
      detect: r.kind === 'subtitle' ? (r.detect ?? 'fixed') : 'fixed',
      mask: r.mask ?? null,
      track: r.track ?? null,
      maskEdits: r.maskEdits ?? null
    }))
  }
}

/** Đổi tên output trùng nhau trong cùng một lượt (vd. hai video cùng tên ở hai thư mục) → thêm _2, _3… */
export function uniqueOutputs(specs: RemoveSpec[]): RemoveSpec[] {
  const used = new Set<string>()
  return specs.map((s) => {
    let out = s.output
    let n = 2
    while (used.has(out)) out = s.output.replace(/(\.[^./\\]+)?$/, (ext) => `_${n++}${ext}`)
    used.add(out)
    return out === s.output ? s : { ...s, output: out }
  })
}

export const isActive = (job: Job | null): boolean => !!job && (job.status === 'queued' || job.status === 'running')

/** Item sẽ được "Xử lý tất cả": đã probe, có vùng, chưa chạy xong và không đang chạy. */
export const isPending = (it: QueueItem): boolean => !!it.info && it.regions.length > 0 && !isActive(it.job) && it.job?.status !== 'done'
