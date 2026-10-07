import { describe, expect, it, vi } from 'vitest'
import { ApiError, createApiClient, errorDetail } from '@renderer/shared/apiClient'

const conn = { port: 1234, token: 'tok' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('apiClient', () => {
  it('sends bearer token and json body', async () => {
    const f = vi.fn(async () => json(200, { width: 10 }))
    const api = createApiClient(conn, f as unknown as typeof fetch)
    await api.probe('/a.mp4')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://127.0.0.1:1234/media/probe')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
    expect(JSON.parse(init.body as string)).toEqual({ path: '/a.mp4' })
  })

  it('maps errors to ApiError with FastAPI detail', async () => {
    const api = createApiClient(conn, (async () => json(400, { detail: 'Không đọc được' })) as unknown as typeof fetch)
    await expect(api.probe('/x')).rejects.toMatchObject({ status: 400, message: 'Không đọc được' })
    await expect(api.probe('/x')).rejects.toBeInstanceOf(ApiError)
  })

  it('formats 422 validation errors', () => {
    const d = { detail: [{ loc: ['body', 'regions'], msg: 'too short' }, { loc: ['body'], msg: 'Value error' }] }
    expect(errorDetail(d, 422)).toBe('regions: too short\nValue error')
    expect(errorDetail(null, 500)).toBe('HTTP 500')
  })

  it('subscribes to job events and reconnects', async () => {
    const sockets: FakeWs[] = []
    class FakeWs {
      onmessage: ((m: MessageEvent) => void) | null = null
      onclose: (() => void) | null = null
      constructor(readonly url: string) {
        sockets.push(this)
      }
      close(): void {
        this.onclose?.()
      }
    }
    const api = createApiClient(conn, fetch, FakeWs as unknown as new (u: string) => WebSocket)
    const got: string[] = []
    const stop = api.subscribeJobs((e) => got.push(e.job.id), 10)
    expect(sockets[0].url).toBe('ws://127.0.0.1:1234/jobs/events?token=tok')
    sockets[0].onmessage?.({ data: JSON.stringify({ type: 'job.updated', job: { id: 'a' } }) } as MessageEvent)
    sockets[0].onclose?.()
    await new Promise((r) => setTimeout(r, 30))
    expect(sockets).toHaveLength(2)
    sockets[1].onmessage?.({ data: JSON.stringify({ type: 'job.updated', job: { id: 'b' } }) } as MessageEvent)
    stop()
    await new Promise((r) => setTimeout(r, 30))
    expect(sockets).toHaveLength(2)
    expect(got).toEqual(['a', 'b'])
  })
})

describe('apiClient GĐ2', () => {
  it('builds media file url with token in query', () => {
    const api = createApiClient(conn, fetch)
    expect(api.fileUrl('/c/p.mp4')).toBe('http://127.0.0.1:1234/media/file?path=%2Fc%2Fp.mp4&token=tok')
  })
  it('posts preview and detect bodies', async () => {
    const f = vi.fn(async () => json(201, { id: 'j' }))
    const api = createApiClient(conn, f as unknown as typeof fetch)
    const spec = { source: '/a', output: '/b', quality: 'fast' as const, encoder: 'auto' as const, regions: [] }
    await api.preview(spec, 3)
    await api.detectSubtitles('/a')
    const bodies = f.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string))
    expect(bodies[0]).toEqual({ spec, t: 3, duration: 5 })
    expect(bodies[1]).toEqual({ path: '/a', bbox: null, time_range: null })
  })
})
