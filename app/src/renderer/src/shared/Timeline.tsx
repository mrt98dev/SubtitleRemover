import { useEffect, useRef, useState, useMemo } from 'react'
import type { VideoInfo } from '@shared/types'
import type { ApiClient } from './apiClient'
import { formatDuration } from '@shared/format'

interface TimelineProps {
  api: ApiClient
  video: VideoInfo
  time: number
  regions: Array<{
    id: string
    kind: string
    time_range?: [number, number] | null
    track?: Array<{ t: number, confidence: number }> | null
  }>
  selectedId: string | null
  onPlayTime: (time: number) => void
  onChangeRegionTimeRange: (id: string, timeRange: [number, number] | null) => void
}

export default function Timeline({
  api,
  video,
  time,
  regions,
  selectedId,
  onPlayTime,
  onChangeRegionTimeRange
}: TimelineProps) {
  const [thumbnails, setThumbnails] = useState<string[]>([])
  const trackRef = useRef<HTMLDivElement>(null)
  const THUMB_W = 60
  
  useEffect(() => {
    let active = true
    let urls: string[] = []
    async function load() {
      if (!trackRef.current) return
      const w = trackRef.current.clientWidth
      const count = Math.max(1, Math.floor(w / THUMB_W))
      
      const newUrls: string[] = []
      for (let i = 0; i < count; i++) {
        const t = (i / count) * video.duration
        try {
          const url = await api.frameUrl(video.path, t)
          if (!active) return
          newUrls.push(url)
        } catch {
          newUrls.push('')
        }
      }
      setThumbnails(newUrls)
      urls = newUrls
    }
    const timer = setTimeout(load, 100)
    return () => {
      active = false
      clearTimeout(timer)
      urls.forEach(u => u && URL.revokeObjectURL(u))
    }
  }, [api, video.path, video.duration])

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!trackRef.current) return
    const rect = trackRef.current.getBoundingClientRect()
    const frac = (e.clientX - rect.left) / rect.width
    onPlayTime(Math.max(0, Math.min(video.duration, frac * video.duration)))
  }
  
  const handleDrag = (e: React.MouseEvent, id: string, type: 'start' | 'end', currentRange: [number, number]) => {
    e.stopPropagation()
    const track = trackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    
    const onMove = (me: MouseEvent) => {
      const frac = (me.clientX - rect.left) / rect.width
      const t = Math.max(0, Math.min(video.duration, frac * video.duration))
      if (type === 'start') {
        onChangeRegionTimeRange(id, [Math.min(t, currentRange[1] - 0.1), currentRange[1]])
      } else {
        onChangeRegionTimeRange(id, [currentRange[0], Math.max(t, currentRange[0] + 0.1)])
      }
    }
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  return (
    <div className="timeline-container" style={{ display: 'flex', flexDirection: 'column', gap: '4px', userSelect: 'none', overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#888', fontFamily: 'monospace' }}>
        <span>{formatDuration(time)}</span>
        <span>{formatDuration(video.duration)}</span>
      </div>
      <div 
        ref={trackRef} 
        style={{ height: '40px', background: '#1a1a1a', display: 'flex', position: 'relative', cursor: 'pointer', borderRadius: '4px', overflow: 'hidden' }}
        onClick={handleTrackClick}
      >
        {thumbnails.map((url, i) => (
          url ? <img key={i} src={url} style={{ flex: 1, objectFit: 'cover', minWidth: 0, height: '100%', pointerEvents: 'none' }} /> : <div key={i} style={{ flex: 1, minWidth: 0, height: '100%', borderRight: '1px solid #333' }} />
        ))}
        <div style={{ position: 'absolute', left: `${(time / video.duration) * 100}%`, top: 0, bottom: 0, width: '2px', background: '#ff2a2a', pointerEvents: 'none' }} />
      </div>
      
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {regions.map(r => {
          const isSelected = r.id === selectedId
          const range = r.time_range ?? [0, video.duration]
          const leftPct = (range[0] / video.duration) * 100
          const widthPct = ((range[1] - range[0]) / video.duration) * 100
          
          return (
            <div key={r.id} style={{ height: '16px', background: '#222', position: 'relative', borderRadius: '2px', border: isSelected ? '1px solid #666' : '1px solid transparent' }}>
              <div style={{ position: 'absolute', left: `${leftPct}%`, width: `${widthPct}%`, height: '100%', background: r.kind === 'subtitle' ? '#007acc' : (r.kind === 'static_logo' ? '#cc7a00' : '#cc007a'), opacity: 0.8, borderRadius: '2px', overflow: 'hidden' }}>
                
                {/* Track confidence band */}
                {r.kind === 'moving_watermark' && r.track && r.track.map((pt, i) => (
                  <div key={i} style={{
                    position: 'absolute',
                    left: `${((pt.t - range[0]) / (range[1] - range[0])) * 100}%`,
                    width: '2px',
                    height: '100%',
                    background: pt.confidence > 0.5 ? 'rgba(0,255,0,0.5)' : 'rgba(255,0,0,0.8)'
                  }} />
                ))}

                <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '8px', cursor: 'ew-resize', background: 'rgba(255,255,255,0.2)' }} onMouseDown={(e) => handleDrag(e, r.id, 'start', range)} />
                <div style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '8px', cursor: 'ew-resize', background: 'rgba(255,255,255,0.2)' }} onMouseDown={(e) => handleDrag(e, r.id, 'end', range)} />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
