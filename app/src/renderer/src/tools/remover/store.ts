import { create } from 'zustand'
import type { Bbox, Job, JobEvent, PreviewResult, Algorithm, Region, RegionKind, VideoInfo } from '@shared/types'
import { addPaths, applyRegionsToAll, newRegion, type QueueItem } from './model'

export interface PreviewState {
  itemId: string
  job: Job<PreviewResult>
  layout: 'split' | 'side-by-side'
}

interface RemoverState {
  items: QueueItem[]
  selectedItemId: string | null
  selectedRegionId: string | null
  currentTime: number
  preview: PreviewState | null
  jobCache: Record<string, Job>
  addFiles: (paths: string[]) => QueueItem[]
  setItemInfo: (id: string, info: VideoInfo | null, error?: string | null) => void
  removeItem: (id: string) => void
  selectItem: (id: string) => void
  addRegion: (kind: RegionKind, bbox?: Bbox) => void
  updateRegion: (id: string, patch: Partial<Region>) => void
  removeRegion: (id: string) => void
  selectRegion: (id: string | null) => void
  setAlgorithm: (q: Algorithm) => void
  setTime: (t: number) => void
  setItemJob: (itemId: string, job: Job | null) => void
  setProxy: (itemId: string, path: string | null, jobId?: string | null) => void
  applyRegionsToAll: () => void
  setPreview: (p: PreviewState | null) => void
  applyJobEvent: (e: JobEvent) => void
  failActiveJobs: (message: string) => void
}

const patchItem = (items: QueueItem[], id: string, f: (it: QueueItem) => QueueItem): QueueItem[] =>
  items.map((it) => (it.id === id ? f(it) : it))

export const selectedItem = (s: Pick<RemoverState, 'items' | 'selectedItemId'>): QueueItem | null =>
  s.items.find((i) => i.id === s.selectedItemId) ?? null

export const useRemover = create<RemoverState>((set, get) => {
  /** Sửa item đang chọn. */
  const editSelected = (f: (it: QueueItem) => QueueItem): void => {
    const id = get().selectedItemId
    if (id) set({ items: patchItem(get().items, id, f) })
  }

  return {
    items: [],
    selectedItemId: null,
    selectedRegionId: null,
    currentTime: 0,
    preview: null,
    jobCache: {},
    addFiles: (paths) => {
      const { items, added } = addPaths(get().items, paths)
      set({ items, ...(added.length && !get().selectedItemId ? { selectedItemId: added[0].id, currentTime: 0 } : {}) })
      return added
    },
    setItemInfo: (id, info, error = null) => set({ items: patchItem(get().items, id, (it) => ({ ...it, info, error })) }),
    removeItem: (id) => {
      const items = get().items.filter((i) => i.id !== id)
      const sel = get().selectedItemId === id ? (items[0]?.id ?? null) : get().selectedItemId
      set({ items, selectedItemId: sel, selectedRegionId: null, preview: get().preview?.itemId === id ? null : get().preview })
    },
    selectItem: (id) => set({ selectedItemId: id, selectedRegionId: null, currentTime: 0, preview: null }),
    addRegion: (kind, bbox) => {
      const it = selectedItem(get())
      if (!it?.info) return
      const r = newRegion(kind, it.info, it.regions)
      if (bbox) r.bbox = bbox
      editSelected((x) => ({ ...x, regions: [...x.regions, r] }))
      set({ selectedRegionId: r.id })
    },
    updateRegion: (id, patch) => editSelected((x) => ({ ...x, regions: x.regions.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
    removeRegion: (id) => {
      editSelected((x) => ({ ...x, regions: x.regions.filter((r) => r.id !== id) }))
      if (get().selectedRegionId === id) set({ selectedRegionId: selectedItem(get())?.regions.at(-1)?.id ?? null })
    },
    selectRegion: (selectedRegionId) => set({ selectedRegionId }),
    setAlgorithm: (algorithm) => editSelected((x) => ({ ...x, algorithm })),
    setTime: (currentTime) => set({ currentTime }),
    setItemJob: (itemId, job) => set({ items: patchItem(get().items, itemId, (it) => ({ ...it, job })) }),
    setProxy: (itemId, proxy, proxyJobId = null) => set({ items: patchItem(get().items, itemId, (it) => ({ ...it, proxy, proxyJobId })) }),
    applyRegionsToAll: () => {
      const id = get().selectedItemId
      if (id) set({ items: applyRegionsToAll(get().items, id) })
    },
    setPreview: (preview) => {
      const cache = get().jobCache
      if (preview && cache[preview.job.id] && (cache[preview.job.id].status === 'done' || cache[preview.job.id].status === 'failed')) {
        preview.job = cache[preview.job.id] as Job<PreviewResult>
      }
      set({ preview })
    },
    applyJobEvent: (e) => {
      const j = e.job
      const { items, preview, jobCache } = get()
      set({ jobCache: { ...jobCache, [j.id]: j } })
      if (preview && preview.job.id === j.id) set({ preview: { ...preview, job: j as Job<PreviewResult> } })
      if (j.kind === 'proxy') {
        const it = items.find((i) => i.proxyJobId === j.id)
        if (it && j.status === 'done') set({ items: patchItem(items, it.id, (x) => ({ ...x, proxy: (j.result as { path: string }).path, proxyJobId: null })) })
        else if (it && (j.status === 'failed' || j.status === 'cancelled')) set({ items: patchItem(items, it.id, (x) => ({ ...x, proxyJobId: null })) })
        return
      }
      const it = items.find((i) => i.job?.id === j.id)
      if (it) set({ items: patchItem(items, it.id, (x) => ({ ...x, job: j })) })
    },
    failActiveJobs: (message) =>
      set({
        items: get().items.map((it) =>
          it.job && (it.job.status === 'queued' || it.job.status === 'running') ? { ...it, job: { ...it.job, status: 'failed', error: message } } : it
        ),
        preview: get().preview && ['queued', 'running'].includes(get().preview!.job.status) ? null : get().preview
      })
  }
})
