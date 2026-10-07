import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Bbox, Region, VideoInfo } from '@shared/types'
import type { ApiClient } from './apiClient'
import { fitSize, HANDLES, handlePos, moveBbox, normalizeRect, resizeBbox, type Handle, type Size } from './geometry'

interface Props {
  api: ApiClient
  video: VideoInfo
  time: number
  regions: Region[]
  selectedId: string | null
  labels: Record<string, string> // nhãn hiển thị theo region id
  readOnly?: boolean
  imageUrl?: string | null // ghi đè ảnh frame (vd. xem kết quả "Sau")
  videoUrl?: string | null // phát bằng <video> (proxy / clip preview) thay cho ảnh frame
  playing?: boolean
  loop?: boolean
  hideRegions?: boolean // ẩn khung vùng (vd. xem "Sau")
  onPlayTime?: (t: number) => void // thời gian đang phát (chỉ khi playing)
  onEnded?: () => void
  onSelect: (id: string | null) => void
  onChange: (id: string, bbox: Bbox) => void
  onCreate: (bbox: Bbox) => void
  brushMode?: 'add' | 'erase' | null
}

type Drag =
  | { mode: 'draw'; x0: number; y0: number; x1: number; y1: number }
  | { mode: 'move'; id: string; start: Bbox; px: number; py: number }
  | { mode: 'resize'; id: string; handle: Handle; start: Bbox; px: number; py: number }

/** Hiển thị frame tại `time` và cho phép vẽ / di chuyển / đổi kích thước bbox (toạ độ theo độ phân giải gốc). */
export default function Viewer(props: Props): React.JSX.Element {
  const { api, video, time, regions, selectedId, labels, readOnly, imageUrl, videoUrl, playing, loop, hideRegions, onPlayTime, onEnded, onSelect, onChange, onCreate } = props
  const videoRef = useRef<HTMLVideoElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [container, setContainer] = useState<Size>({ width: 0, height: 0 })
  const [frame, setFrame] = useState<string | null>(null)
  const [frameError, setFrameError] = useState<string | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setContainer({ width: e.contentRect.width, height: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Tải frame (debounce khi kéo thanh thời gian), huỷ request cũ và revoke object URL cũ.
  useEffect(() => {
    if (videoUrl) return
    const ac = new AbortController()
    let url: string | null = null
    const timer = setTimeout(() => {
      api
        .frameUrl(video.path, time, ac.signal)
        .then((u) => {
          url = u
          setFrame(u)
          setFrameError(null)
        })
        .catch((e: Error) => !ac.signal.aborted && setFrameError(e.message))
    }, 120)
    return () => {
      clearTimeout(timer)
      ac.abort()
      if (url) setTimeout(() => URL.revokeObjectURL(url!), 1000)
    }
  }, [api, video.path, time, videoUrl])

  // Đồng bộ <video> với thanh thời gian khi không phát; phát/dừng theo `playing`.
  useEffect(() => {
    const v = videoRef.current
    if (!v || !videoUrl) return
    if (playing) void v.play().catch(() => {})
    else {
      v.pause()
      if (Math.abs(v.currentTime - time) > 0.03) v.currentTime = time
    }
  }, [videoUrl, playing, time])

  const stage = fitSize(container, { width: video.width, height: video.height })
  const scale = stage.width ? video.width / stage.width : 1 // px video trên 1 px màn hình

  const local = (e: React.PointerEvent): [number, number] => {
    const r = stageRef.current!.getBoundingClientRect()
    return [(e.clientX - r.left) * scale, (e.clientY - r.top) * scale]
  }

  const onPointerDown = (e: React.PointerEvent): void => {
    if (readOnly || e.button !== 0) return
    const target = e.target as HTMLElement
    const [x, y] = local(e)
    const id = target.dataset.region
    const handle = target.dataset.handle as Handle | undefined
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    if (id && handle) {
      setDrag({ mode: 'resize', id, handle, start: regions.find((r) => r.id === id)!.bbox, px: x, py: y })
      onSelect(id)
    } else if (id) {
      setDrag({ mode: 'move', id, start: regions.find((r) => r.id === id)!.bbox, px: x, py: y })
      onSelect(id)
    } else {
      setDrag({ mode: 'draw', x0: x, y0: y, x1: x, y1: y })
    }
  }

  const onPointerMove = (e: React.PointerEvent): void => {
    if (!drag) return
    const [x, y] = local(e)
    const W = video.width
    const H = video.height
    if (drag.mode === 'draw') setDrag({ ...drag, x1: Math.max(0, Math.min(W, x)), y1: Math.max(0, Math.min(H, y)) })
    else if (drag.mode === 'move') onChange(drag.id, moveBbox(drag.start, x - drag.px, y - drag.py, W, H))
    else onChange(drag.id, resizeBbox(drag.start, drag.handle, x - drag.px, y - drag.py, W, H))
  }

  const onPointerUp = (): void => {
    if (drag?.mode === 'draw') {
      const b = normalizeRect(drag.x0, drag.y0, drag.x1, drag.y1)
      if (b[2] >= 8 && b[3] >= 8) onCreate(b)
      else onSelect(null)
    }
    setDrag(null)
  }

  const getBboxForTime = (r: Region, t: number): Bbox => {
    if (r.kind === 'moving_watermark' && r.track && r.track.length > 0) {
      let closest = r.track[0]
      let minDiff = Math.abs(r.track[0].t - t)
      for (const pt of r.track) {
        const diff = Math.abs(pt.t - t)
        if (diff < minDiff) {
          closest = pt
          minDiff = diff
        }
      }
      return closest.bbox as Bbox
    }
    return r.bbox
  }

  const box = (b: Bbox): React.CSSProperties => ({ left: b[0] / scale, top: b[1] / scale, width: b[2] / scale, height: b[3] / scale })
  const drawing = drag?.mode === 'draw' ? normalizeRect(drag.x0, drag.y0, drag.x1, drag.y1) : null

  return (
    <div className="viewer" ref={boxRef}>
      <div className="viewer-stage" ref={stageRef} style={{ width: stage.width, height: stage.height }}>
        {videoUrl ? (
          <video
            ref={videoRef}
            src={videoUrl}
            muted
            loop={loop}
            playsInline
            onTimeUpdate={(e) => playing && onPlayTime?.(e.currentTarget.currentTime)}
            onEnded={onEnded}
          />
        ) : (
          (imageUrl ?? frame) && <img src={imageUrl ?? frame!} alt="" draggable={false} />
        )}
        <div className="overlay" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
          {(hideRegions ? [] : regions).map((r) => {
            const b = getBboxForTime(r, time)
            return (
            <div key={r.id} data-region={r.id} className={`rbox ${r.kind}${r.id === selectedId ? ' selected' : ''}`} style={box(b)}>
              {r.mask && (
                <div
                  className="rmask"
                  style={{ WebkitMaskImage: `url(data:image/png;base64,${r.mask})`, maskImage: `url(data:image/png;base64,${r.mask})`, maskMode: 'luminance', WebkitMaskSize: '100% 100%', maskSize: '100% 100%' }}
                />
              )}
              <span className="label">{labels[r.id] ?? r.id}</span>
              {!readOnly &&
                r.id === selectedId &&
                HANDLES.map((h) => {
                  const [fx, fy] = handlePos(h)
                  return (
                    <div
                      key={h}
                      data-region={r.id}
                      data-handle={h}
                      className="handle"
                      style={{ left: `${fx * 100}%`, top: `${fy * 100}%`, cursor: `${h}-resize` }}
                    />
                  )
                })}
            </div>
          )})}
          {drawing && <div className="rbox selected" style={box(drawing)} />}
        </div>
      </div>
      {frameError && (
        <div className="error-box" style={{ position: 'absolute', bottom: 8, left: 8, right: 8 }}>
          {frameError}
        </div>
      )}
    </div>
  )
}
