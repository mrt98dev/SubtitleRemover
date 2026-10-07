import { outputPath } from '@shared/outputName'
import type { AppSettings, Job, Quality, Region, RegionKind, RemoveSpec, VideoInfo } from '@shared/types'
import { defaultLogoBox, suggestSubtitleBox } from '../../shared/geometry'

export function nextRegionId(regions: Region[]): string {
  let n = regions.length + 1
  while (regions.some((r) => r.id === `r${n}`)) n++
  return `r${n}`
}

export function newRegion(kind: RegionKind, video: VideoInfo, regions: Region[]): Region {
  const bbox = kind === 'subtitle' ? suggestSubtitleBox(video.width, video.height) : defaultLogoBox(video.width, video.height)
  return { id: nextRegionId(regions), kind, bbox, time_range: null }
}

export function buildSpec(
  video: VideoInfo,
  regions: Region[],
  quality: Quality,
  settings: Pick<AppSettings, 'outputDir' | 'nameTemplate' | 'encoder'>
): RemoveSpec {
  return {
    source: video.path,
    output: outputPath(video.path, settings),
    quality,
    encoder: settings.encoder,
    regions: regions.map((r) => ({ id: r.id, kind: r.kind, bbox: r.bbox, time_range: r.time_range ?? null }))
  }
}

export const isActive = (job: Job | null): boolean => !!job && (job.status === 'queued' || job.status === 'running')
