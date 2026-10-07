import { create } from 'zustand'
import type { Bbox, Job, JobEvent, Quality, Region, RegionKind, VideoInfo } from '@shared/types'
import { newRegion } from './model'

interface RemoverState {
  video: VideoInfo | null
  regions: Region[]
  selectedId: string | null
  quality: Quality
  currentTime: number
  job: Job | null
  setVideo: (v: VideoInfo | null) => void
  addRegion: (kind: RegionKind, bbox?: Bbox) => void
  updateRegion: (id: string, patch: Partial<Region>) => void
  removeRegion: (id: string) => void
  select: (id: string | null) => void
  setQuality: (q: Quality) => void
  setTime: (t: number) => void
  setJob: (j: Job | null) => void
  applyJobEvent: (e: JobEvent) => void
}

export const useRemover = create<RemoverState>((set, get) => ({
  video: null,
  regions: [],
  selectedId: null,
  quality: 'balanced',
  currentTime: 0,
  job: null,
  setVideo: (video) => set({ video, regions: [], selectedId: null, currentTime: 0, job: null }),
  addRegion: (kind, bbox) => {
    const { video, regions } = get()
    if (!video) return
    const r = newRegion(kind, video, regions)
    if (bbox) r.bbox = bbox
    set({ regions: [...regions, r], selectedId: r.id })
  },
  updateRegion: (id, patch) => set({ regions: get().regions.map((r) => (r.id === id ? { ...r, ...patch } : r)) }),
  removeRegion: (id) => {
    const regions = get().regions.filter((r) => r.id !== id)
    set({ regions, selectedId: get().selectedId === id ? (regions.at(-1)?.id ?? null) : get().selectedId })
  },
  select: (selectedId) => set({ selectedId }),
  setQuality: (quality) => set({ quality }),
  setTime: (currentTime) => set({ currentTime }),
  setJob: (job) => set({ job }),
  applyJobEvent: (e) => {
    const job = get().job
    if (job && e.job.id === job.id) set({ job: e.job })
  }
}))
