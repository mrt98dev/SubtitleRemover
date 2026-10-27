import { useEffect, useRef } from 'react'
import { useEditorStore } from '../store/editorStore'

export default function Player(): React.JSX.Element {
  const { tracks, assets, playhead, isPlaying, setPlayhead, setIsPlaying } = useEditorStore()
  const videoRef = useRef<HTMLVideoElement>(null)
  const rafRef = useRef<number | null>(null)

  // Lấy video clip hiện tại dựa trên playhead
  // Đơn giản hoá: Lấy clip đầu tiên thuộc track video mà playhead đang nằm trong khoảng
  const videoTrack = tracks.find(t => t.type === 'video')
  const currentClip = videoTrack?.clips.find(c => playhead >= c.start && playhead <= c.end)
  const currentAsset = currentClip ? assets.find(a => a.id === currentClip.assetId) : null

  // Play/Pause logic
  useEffect(() => {
    if (!videoRef.current) return
    if (isPlaying) {
      videoRef.current.play().catch(e => {
        console.error('Cannot play video', e)
        setIsPlaying(false)
      })
    } else {
      videoRef.current.pause()
    }
  }, [isPlaying, setIsPlaying])

  // Cập nhật playhead từ thẻ video khi đang play
  useEffect(() => {
    const updatePlayhead = () => {
      if (isPlaying && videoRef.current && currentClip) {
        const currentTime = videoRef.current.currentTime
        // Tính toán lại vị trí trên timeline
        setPlayhead(currentClip.start + (currentTime - currentClip.sourceStart))
        rafRef.current = requestAnimationFrame(updatePlayhead)
      }
    }
    if (isPlaying) {
      rafRef.current = requestAnimationFrame(updatePlayhead)
    }
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
  }, [isPlaying, currentClip, setPlayhead])

  // Sync thẻ video với playhead nếu bị lệch khi pause hoặc jump
  useEffect(() => {
    if (!videoRef.current || !currentClip || isPlaying) return
    const expectedVideoTime = currentClip.sourceStart + (playhead - currentClip.start)
    if (Math.abs(videoRef.current.currentTime - expectedVideoTime) > 0.1) {
      videoRef.current.currentTime = expectedVideoTime
    }
  }, [playhead, currentClip, isPlaying])

  return (
    <div className="editor-player" style={{ background: '#000', display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {currentAsset ? (
          <video
            ref={videoRef}
            src={currentAsset.url}
            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
            muted
          />
        ) : (
          <div style={{ color: '#555' }}>No media</div>
        )}
      </div>
      
      {/* Basic Controls */}
      <div style={{ padding: '8px', background: 'var(--bg-3)', display: 'flex', gap: '8px', alignItems: 'center' }}>
        <button onClick={() => setIsPlaying(!isPlaying)} style={{ padding: '4px 12px', background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <span style={{ fontFamily: 'monospace' }}>{playhead.toFixed(2)}s</span>
      </div>
    </div>
  )
}
