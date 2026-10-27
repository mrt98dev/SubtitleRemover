import { useState, useRef, MouseEvent } from 'react'
import { useEditorStore } from '../store/editorStore'

export default function Timeline(): React.JSX.Element {
  const { tracks, playhead, duration, setPlayhead, updateClip } = useEditorStore()
  
  const [dragging, setDragging] = useState<{ trackId: string, clipId: string, startX: number, startClipTime: number } | null>(null)
  const timelineRef = useRef<HTMLDivElement>(null)

  const PIXELS_PER_SECOND = 50 // Zoom level

  const handleTimelineClick = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - rect.left
    setPlayhead(Math.max(0, x / PIXELS_PER_SECOND))
  }

  const handleClipMouseDown = (e: MouseEvent<HTMLDivElement>, trackId: string, clipId: string, clipStart: number) => {
    e.stopPropagation()
    setDragging({ trackId, clipId, startX: e.clientX, startClipTime: clipStart })
  }

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!dragging) return
    const deltaX = e.clientX - dragging.startX
    const deltaT = deltaX / PIXELS_PER_SECOND
    
    // Tìm clip hiện tại để tính lại start/end
    const track = tracks.find(t => t.id === dragging.trackId)
    const clip = track?.clips.find(c => c.id === dragging.clipId)
    if (!clip) return

    const newStart = Math.max(0, dragging.startClipTime + deltaT)
    const newEnd = newStart + (clip.end - clip.start)

    updateClip(dragging.trackId, dragging.clipId, { start: newStart, end: newEnd })
  }

  const handleMouseUp = () => {
    setDragging(null)
  }

  const handleSplit = () => {
    useEditorStore.getState().splitClip()
  }

  const handleAddText = () => {
    const store = useEditorStore.getState()
    const textTrack = store.tracks.find(t => t.type === 'text')
    if (textTrack) {
      store.addClipToTrack(textTrack.id, '', store.playhead)
      // Cập nhật lại clip vừa tạo thành text clip
      const newStore = useEditorStore.getState()
      const newTextTrack = newStore.tracks.find(t => t.type === 'text')
      const latestClip = newTextTrack?.clips[newTextTrack.clips.length - 1]
      if (latestClip) {
        newStore.updateClip(textTrack.id, latestClip.id, { text: 'New Text', end: store.playhead + 3 })
      }
    }
  }

  return (
    <div 
      className="editor-timeline" 
      style={{ height: '300px', background: 'var(--bg-2)', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Toolbar */}
      <div style={{ height: '32px', background: 'var(--bg-3)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', padding: '0 8px', gap: '8px' }}>
        <button onClick={handleSplit} style={{ padding: '4px 8px', background: 'var(--bg-2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '4px', cursor: 'pointer', fontSize: '11px' }}>
          ✂️ Split
        </button>
        <button onClick={handleAddText} style={{ padding: '4px 8px', background: 'var(--bg-2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '4px', cursor: 'pointer', fontSize: '11px' }}>
          T Add Text
        </button>
      </div>

      {/* Ruler */}
      <div 
        className="timeline-ruler" 
        style={{ height: '24px', background: 'var(--bg-3)', borderBottom: '1px solid var(--border)', position: 'relative', cursor: 'text' }}
        onClick={handleTimelineClick}
      >
        {/* Playhead marker */}
        <div style={{
          position: 'absolute',
          top: 0,
          left: `${playhead * PIXELS_PER_SECOND}px`,
          width: '2px',
          height: '1000px', // kéo dài xuống các track
          background: 'var(--accent)',
          zIndex: 10,
          pointerEvents: 'none'
        }}>
          <div style={{
            position: 'absolute',
            top: 0,
            left: '-4px',
            width: '10px',
            height: '10px',
            background: 'var(--accent)',
            clipPath: 'polygon(0 0, 100% 0, 50% 100%)'
          }} />
        </div>
      </div>

      {/* Tracks */}
      <div ref={timelineRef} style={{ flex: 1, overflowY: 'auto', overflowX: 'auto', position: 'relative' }}>
        <div style={{ width: `${Math.max(duration + 10, 60) * PIXELS_PER_SECOND}px`, minHeight: '100%' }}>
          {tracks.map(track => (
            <div key={track.id} style={{ height: '60px', borderBottom: '1px solid var(--border)', display: 'flex', position: 'relative' }}>
              {/* Track Header */}
              <div style={{ width: '100px', background: 'var(--bg-3)', borderRight: '1px solid var(--border)', padding: '8px', flexShrink: 0, position: 'sticky', left: 0, zIndex: 5 }}>
                <div style={{ fontSize: '12px', fontWeight: 'bold' }}>{track.name}</div>
                <div style={{ fontSize: '10px', color: 'var(--muted)' }}>{track.type}</div>
              </div>
              
              {/* Track Content */}
              <div style={{ flex: 1, position: 'relative' }}>
                {track.clips.map(clip => (
                  <div 
                    key={clip.id} 
                    onMouseDown={(e) => {
                      useEditorStore.getState().setSelectedClip(clip.id)
                      handleClipMouseDown(e, track.id, clip.id, clip.start)
                    }}
                    style={{
                      position: 'absolute',
                      left: `${clip.start * PIXELS_PER_SECOND}px`,
                      width: `${(clip.end - clip.start) * PIXELS_PER_SECOND}px`,
                      height: '40px',
                      top: '10px',
                      background: track.type === 'video' ? '#3b82f6' : (track.type === 'audio' ? '#10b981' : '#8b5cf6'),
                      borderRadius: '4px',
                      padding: '4px',
                      fontSize: '11px',
                      color: '#fff',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      cursor: 'grab',
                      boxShadow: useEditorStore.getState().selectedClipId === clip.id ? '0 0 0 2px #facc15' : (dragging?.clipId === clip.id ? '0 0 0 2px #fff' : 'none'),
                      userSelect: 'none'
                    }}
                  >
                    {clip.text || `Clip (${clip.id.slice(0, 4)})`}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
