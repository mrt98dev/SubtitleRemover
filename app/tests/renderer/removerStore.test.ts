import { beforeEach, describe, expect, it } from 'vitest'
import { useRemover } from '@renderer/tools/remover/store'
import { buildSpec, nextRegionId } from '@renderer/tools/remover/model'
import type { Job, VideoInfo } from '@shared/types'

const video: VideoInfo = {
  path: '/v/clip.mp4', width: 1920, height: 1080, fps: 30, duration: 10, frame_count: 300,
  codec: 'h264', bit_rate: null, has_audio: true, audio_codec: 'aac'
}
const job = (id: string, status: Job['status'], progress = 0): Job => ({
  id, kind: 'remove', result: null, status, progress, fps: null, eta_seconds: null, error: null, created_at: 0,
  spec: { source: '', output: '', quality: 'fast', encoder: 'auto', regions: [] }
})

beforeEach(() => useRemover.getState().setVideo(video))

describe('remover store', () => {
  it('adds regions with suggested boxes and unique ids', () => {
    const s = useRemover.getState()
    s.addRegion('subtitle')
    s.addRegion('static_logo')
    const { regions, selectedId } = useRemover.getState()
    expect(regions.map((r) => r.id)).toEqual(['r1', 'r2'])
    expect(selectedId).toBe('r2')
    expect(regions[0].bbox[1]).toBeGreaterThanOrEqual(810)
    expect(nextRegionId([{ id: 'r2', kind: 'subtitle', bbox: [0, 0, 5, 5] }])).toBe('r3')
  })
  it('removes and reselects', () => {
    const s = useRemover.getState()
    s.addRegion('subtitle')
    s.addRegion('static_logo')
    s.removeRegion('r2')
    expect(useRemover.getState().selectedId).toBe('r1')
  })
  it('builds spec with output name and encoder', () => {
    useRemover.getState().addRegion('static_logo', [10, 20, 30, 40])
    const spec = buildSpec(video, useRemover.getState().regions, 'fast', { outputDir: '/out', nameTemplate: '{name}_clean.{ext}', encoder: 'libx264' })
    expect(spec).toEqual({
      source: '/v/clip.mp4', output: '/out/clip_clean.mp4', quality: 'fast', encoder: 'libx264',
      regions: [{ id: 'r1', kind: 'static_logo', bbox: [10, 20, 30, 40], time_range: null }]
    })
  })
  it('applies events only for the current job', () => {
    const s = useRemover.getState()
    s.setJob(job('a', 'queued'))
    s.applyJobEvent({ type: 'job.updated', job: job('b', 'done', 1) })
    expect(useRemover.getState().job?.status).toBe('queued')
    s.applyJobEvent({ type: 'job.updated', job: job('a', 'running', 0.5) })
    expect(useRemover.getState().job).toMatchObject({ status: 'running', progress: 0.5 })
  })
})
