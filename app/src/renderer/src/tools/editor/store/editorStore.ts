import { create } from 'zustand'

export interface Asset {
  id: string
  name: string
  type: 'video' | 'audio' | 'image'
  url: string // Local file path or blob URL
  duration: number // in seconds
}

export interface Clip {
  id: string
  assetId: string
  trackId: string
  start: number // Start time on the timeline (seconds)
  end: number   // End time on the timeline (seconds)
  sourceStart: number // Start time relative to the original asset (trim in)
  volume: number
  text: string
  effect: string
}

export interface Track {
  id: string
  type: 'video' | 'audio' | 'text'
  name: string
  clips: Clip[]
}

export interface EditorState {
  assets: Asset[]
  tracks: Track[]
  playhead: number // current time in seconds
  duration: number // total timeline duration in seconds
  isPlaying: boolean
  selectedClipId: string | null
  
  // Actions
  addAsset: (asset: Asset) => void
  addTrack: (type: Track['type'], name: string) => void
  addClipToTrack: (trackId: string, assetId: string, start: number) => void
  updateClip: (trackId: string, clipId: string, updates: Partial<Clip>) => void
  splitClip: () => void
  setPlayhead: (time: number) => void
  setIsPlaying: (playing: boolean) => void
  setSelectedClip: (id: string | null) => void
}

export const useEditorStore = create<EditorState>((set, get) => ({
  assets: [],
  tracks: [],
  playhead: 0,
  duration: 0,
  isPlaying: false,
  selectedClipId: null,

  addAsset: (asset) => set((state) => ({ assets: [...state.assets, asset] })),
  
  addTrack: (type, name) => set((state) => ({
    tracks: [...state.tracks, { id: crypto.randomUUID(), type, name, clips: [] }]
  })),

  addClipToTrack: (trackId, assetId, start) => {
    const { assets, tracks, duration } = get()
    
    let durationToAdd = 3 // default 3s for text
    if (assetId) {
      const asset = assets.find(a => a.id === assetId)
      if (!asset) return
      durationToAdd = asset.duration
    }

    const newClip: Clip = {
      id: crypto.randomUUID(),
      assetId,
      trackId,
      start,
      end: start + durationToAdd,
      sourceStart: 0,
      volume: 1.0,
      text: '',
      effect: 'none'
    }

    const newTracks = tracks.map(t => 
      t.id === trackId ? { ...t, clips: [...t.clips, newClip] } : t
    )

    const newDuration = Math.max(duration, newClip.end)

    set({ tracks: newTracks, duration: newDuration })
  },

  updateClip: (trackId, clipId, updates) => {
    const { tracks } = get()
    const newTracks = tracks.map(t => 
      t.id === trackId 
        ? { ...t, clips: t.clips.map(c => c.id === clipId ? { ...c, ...updates } : c) } 
        : t
    )
    
    // recalculate duration
    let newDuration = 0
    newTracks.forEach(t => t.clips.forEach(c => {
      if (c.end > newDuration) newDuration = c.end
    }))

    set({ tracks: newTracks, duration: newDuration })
  },

  splitClip: () => {
    const { tracks, playhead } = get()
    
    const newTracks = tracks.map(track => {
      const clipIndex = track.clips.findIndex(c => playhead > c.start && playhead < c.end)
      if (clipIndex === -1) return track
      
      const clip = track.clips[clipIndex]
      const splitPoint = playhead
      
      // Calculate relative split point in source
      const relativeSplit = splitPoint - clip.start
      
      const clip1 = { ...clip, end: splitPoint }
      const clip2 = { 
        ...clip, 
        id: crypto.randomUUID(), 
        start: splitPoint, 
        sourceStart: clip.sourceStart + relativeSplit 
      }
      
      const newClips = [...track.clips]
      newClips.splice(clipIndex, 1, clip1, clip2)
      
      return { ...track, clips: newClips }
    })
    
    set({ tracks: newTracks })
  },

  setPlayhead: (time) => set({ playhead: time }),
  setIsPlaying: (playing) => set({ isPlaying: playing }),
  setSelectedClip: (id) => set({ selectedClipId: id }),
}))
