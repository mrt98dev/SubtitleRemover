import { beforeEach, describe, expect, it } from 'vitest'
import { selectedItem, useRemover } from '@renderer/tools/remover/store'
import { applyRegionsToAll, buildSpec, isPending, nextRegionId, uniqueOutputs } from '@renderer/tools/remover/model'
import type { Job, VideoInfo } from '@shared/types'

const info = (path: string, width = 1920, height = 1080): VideoInfo => ({
  path, width, height, fps: 30, duration: 10, frame_count: 300, codec: 'h264', bit_rate: null, has_audio: true, audio_codec: 'aac'
})
const job = (id: string, status: Job['status'], kind: Job['kind'] = 'remove', result: unknown = null): Job => ({
  id, kind, result, status, progress: status === 'done' ? 1 : 0, fps: null, eta_seconds: null, error: null, created_at: 0,
  spec: { source: '', output: '', quality: 'fast', encoder: 'auto', regions: [] }
})
const settings = { outputDir: '/out', nameTemplate: '{name}_clean.{ext}', encoder: 'libx264' as const }

beforeEach(() => useRemover.setState({ items: [], selectedItemId: null, selectedRegionId: null, preview: null }))

function setup() {
  const s = useRemover.getState()
  const [a, b] = s.addFiles(['/v/a.mp4', '/w/b.mov'])
  s.setItemInfo(a.id, info('/v/a.mp4'))
  s.setItemInfo(b.id, info('/w/b.mov', 1280, 720))
  return { a, b }
}

describe('remover queue store', () => {
  it('adds files without duplicates and selects the first', () => {
    const s = useRemover.getState()
    s.addFiles(['/v/a.mp4', '/v/b.mp4'])
    expect(s.addFiles(['/v/a.mp4', '/v/c.mp4']).map((i) => i.path)).toEqual(['/v/c.mp4'])
    const st = useRemover.getState()
    expect(st.items.map((i) => i.name)).toEqual(['a.mp4', 'b.mp4', 'c.mp4'])
    expect(st.selectedItemId).toBe(st.items[0].id)
  })

  it('edits regions of the selected item only', () => {
    const { a, b } = setup()
    const s = useRemover.getState()
    s.addRegion('subtitle')
    s.addRegion('static_logo', [10, 20, 30, 40])
    const st = useRemover.getState()
    expect(selectedItem(st)?.regions.map((r) => [r.id, r.kind, r.detect])).toEqual([['r1', 'subtitle', 'auto'], ['r2', 'static_logo', 'fixed']])
    expect(st.items.find((i) => i.id === b.id)?.regions).toEqual([])
    expect(st.selectedRegionId).toBe('r2')
    s.removeRegion('r2')
    expect(useRemover.getState().selectedRegionId).toBe('r1')
    expect(a.id).toBe(st.selectedItemId)
    expect(nextRegionId([{ id: 'r2', kind: 'subtitle', bbox: [0, 0, 5, 5] }])).toBe('r3')
  })

  it('applies regions to the whole queue with scaling', () => {
    const { b } = setup()
    const s = useRemover.getState()
    s.addRegion('static_logo', [960, 540, 192, 108])
    s.setAlgorithm('sttn')
    s.applyRegionsToAll()
    const other = useRemover.getState().items.find((i) => i.id === b.id)!
    expect(other.regions).toEqual([expect.objectContaining({ id: 'r1', bbox: [640, 360, 128, 72] })])
    expect(other.algorithm).toBe('sttn')
  })

  it('does not overwrite regions of running items', () => {
    const { a, b } = setup()
    const items = useRemover.getState().items.map((i) => (i.id === b.id ? { ...i, job: job('x', 'running') } : i))
    const out = applyRegionsToAll(items.map((i) => (i.id === a.id ? { ...i, regions: [{ id: 'r1', kind: 'subtitle' as const, bbox: [0, 0, 9, 9] as [number, number, number, number] }] } : i)), a.id)
    expect(out.find((i) => i.id === b.id)!.regions).toEqual([])
  })

  it('builds specs with unique outputs and pending filter', () => {
    const { a } = setup()
    useRemover.getState().addRegion('static_logo', [1, 2, 30, 40])
    const st = useRemover.getState()
    const ia = st.items.find((i) => i.id === a.id)!
    const spec = buildSpec(ia, settings)
    expect(spec).toMatchObject({ source: '/v/a.mp4', output: '/out/a_clean.mp4', encoder: 'libx264', algorithm: 'sttn' })
    expect(spec.regions[0]).toEqual({ id: 'r1', kind: 'static_logo', bbox: [1, 2, 30, 40], time_range: null, detect: 'fixed', mask: null, maskEdits: null, track: null })
    expect(st.items.filter(isPending).map((i) => i.id)).toEqual([a.id])
    const twice = uniqueOutputs([spec, { ...spec, source: '/z/a.mp4' }])
    expect(twice.map((s) => s.output)).toEqual(['/out/a_clean.mp4', '/out/a_clean_2.mp4'])
  })

  it('routes job events to the right item, proxy and preview', () => {
    const { a, b } = setup()
    const s = useRemover.getState()
    s.setItemJob(a.id, job('ja', 'queued'))
    s.setProxy(b.id, null, 'pb')
    s.applyJobEvent({ type: 'job.updated', job: job('ja', 'running') })
    s.applyJobEvent({ type: 'job.updated', job: job('pb', 'done', 'proxy', { path: '/cache/p.mp4' }) })
    const st = useRemover.getState()
    expect(st.items.find((i) => i.id === a.id)!.job?.status).toBe('running')
    expect(st.items.find((i) => i.id === b.id)).toMatchObject({ proxy: '/cache/p.mp4', proxyJobId: null })
    s.failActiveJobs('engine died')
    expect(useRemover.getState().items.find((i) => i.id === a.id)!.job).toMatchObject({ status: 'failed', error: 'engine died' })
  })
})
