import type {
  Bbox, DetectResult, EngineSystemInfo, Job, JobEvent, PreviewResult, ProxyResult, RefineResult, RemoveSpec, VideoInfo
} from '@shared/types'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

export interface EngineConn {
  port: number
  token: string
}

type WsCtor = new (url: string) => WebSocket

/** Thông điệp lỗi từ FastAPI: `detail` là chuỗi, hoặc mảng lỗi validate (422). */
export function errorDetail(body: unknown, status: number): string {
  const d = (body as { detail?: unknown })?.detail
  if (typeof d === 'string') return d
  if (Array.isArray(d)) {
    return d
      .map((e: { loc?: unknown[]; msg?: string }) => `${(e.loc ?? []).filter((x) => x !== 'body').join('.')}: ${e.msg ?? ''}`.replace(/^: /, ''))
      .join('\n')
  }
  return `HTTP ${status}`
}

export function createApiClient(conn: EngineConn, fetchImpl: typeof fetch = fetch.bind(globalThis), WS: WsCtor = WebSocket) {
  const base = `http://127.0.0.1:${conn.port}`
  const headers = { Authorization: `Bearer ${conn.token}` }

  async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal
    })
    if (!res.ok) {
      let parsed: unknown = null
      try {
        parsed = await res.json()
      } catch {
        // body không phải JSON
      }
      throw new ApiError(res.status, errorDetail(parsed, res.status))
    }
    return (await res.json()) as T
  }

  async function blobUrl(path: string, signal?: AbortSignal): Promise<string> {
    const res = await fetchImpl(`${base}${path}`, { headers, signal })
    if (!res.ok) {
      let parsed: unknown = null
      try {
        parsed = await res.json()
      } catch {
        // ignore
      }
      throw new ApiError(res.status, errorDetail(parsed, res.status))
    }
    return URL.createObjectURL(await res.blob())
  }

  return {
    conn,
    base,
    health: () => request<{ status: string; version: string }>('GET', '/system/health'),
    info: () => request<EngineSystemInfo>('GET', '/system/info'),
    probe: (path: string) => request<VideoInfo>('POST', '/media/probe', { path }),
    /** Frame JPEG tại thời điểm t (giây) → object URL (nhớ revoke). */
    frameUrl: (path: string, t: number, signal?: AbortSignal) =>
      blobUrl(`/media/frame?${new URLSearchParams({ path, t: t.toFixed(3) })}`, signal),
    submitRemove: (spec: RemoveSpec) => request<Job>('POST', '/remover/jobs', spec),
    /** Proxy H.264 nhẹ để tua: có sẵn → result, chưa có → job `proxy`. */
    proxy: (path: string) => request<{ job: Job<ProxyResult> | null; result: ProxyResult | null }>('POST', '/media/proxy', { path }),
    /** URL cho <video> phát file trong cache engine (token qua query vì thẻ media không gửi header). */
    fileUrl: (path: string) => `${base}/media/file?${new URLSearchParams({ path, token: conn.token })}`,
    preview: (spec: RemoveSpec, t: number, duration = 5) => request<Job<PreviewResult>>('POST', '/remover/preview', { spec, t, duration }),
    detectSubtitles: (path: string, bbox?: Bbox | null, time_range?: [number, number] | null) =>
      request<Job<DetectResult>>('POST', '/remover/detect-subtitles', { path, bbox: bbox ?? null, time_range: time_range ?? null }),
    trackWatermark: (path: string, bbox: Bbox, t: number) =>
      request<Job<{ track: any[] }>>('POST', '/remover/track-watermark', { path, bbox, t }),
    refineLogo: (path: string, bbox: Bbox, time_range?: [number, number] | null) =>
      request<RefineResult>('POST', '/remover/refine-logo', { path, bbox, time_range: time_range ?? null }),
    renderEditor: (project: any) => request<any>('POST', '/editor/render', project),
    listJobs: () => request<Job[]>('GET', '/jobs'),
    getJob: (id: string) => request<Job>('GET', `/jobs/${encodeURIComponent(id)}`),
    cancelJob: (id: string) => request<{ cancelled: boolean }>('POST', `/jobs/${encodeURIComponent(id)}/cancel`),
    /** Nghe sự kiện job qua WebSocket; tự nối lại khi đứt. Trả về hàm huỷ. */
    subscribeJobs(cb: (e: JobEvent) => void, reconnectMs = 1000): () => void {
      let closed = false
      let ws: WebSocket | null = null
      let timer: ReturnType<typeof setTimeout> | null = null
      const connect = (): void => {
        ws = new WS(`ws://127.0.0.1:${conn.port}/jobs/events?token=${encodeURIComponent(conn.token)}`)
        ws.onmessage = (m: MessageEvent) => {
          try {
            cb(JSON.parse(String(m.data)) as JobEvent)
          } catch {
            // bỏ qua message hỏng
          }
        }
        ws.onclose = () => {
          if (!closed) timer = setTimeout(connect, reconnectMs)
        }
      }
      connect()
      return () => {
        closed = true
        if (timer) clearTimeout(timer)
        ws?.close()
      }
    }
  }
}

export type ApiClient = ReturnType<typeof createApiClient>
