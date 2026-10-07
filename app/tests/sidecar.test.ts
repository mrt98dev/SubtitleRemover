import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Sidecar } from '../src/main/sidecar'
import { findTool } from '../src/main/ffmpeg'
import type { EngineState } from '@shared/types'

const FAKE = join(__dirname, 'fixtures', 'fake-engine.mjs')
const running: Sidecar[] = []
function make(env: Record<string, string> = {}, extra = {}): Sidecar {
  const s = new Sidecar({ command: process.execPath, args: [FAKE], env, readyTimeoutMs: 5000, healthIntervalMs: 200, ...extra })
  running.push(s)
  return s
}
afterEach(async () => {
  await Promise.all(running.splice(0).map((s) => s.stop()))
})
const waitFor = (s: Sidecar, pred: (st: EngineState) => boolean, ms = 8000) =>
  new Promise<EngineState>((resolve, reject) => {
    if (pred(s.state)) return resolve(s.state)
    const t = setTimeout(() => reject(new Error(`timeout, state=${JSON.stringify(s.state)}`)), ms)
    s.on('status', (st: EngineState) => {
      if (pred(st)) {
        clearTimeout(t)
        resolve(st)
      }
    })
  })

describe('Sidecar', () => {
  it('starts, reports ready with port and token', async () => {
    const s = make()
    await s.start()
    expect(s.state.status).toBe('ready')
    expect(s.state.port).toBeGreaterThan(0)
    const r = await fetch(`http://127.0.0.1:${s.state.port}/system/health`, { headers: { Authorization: `Bearer ${s.state.token}` } })
    expect(r.status).toBe(200)
  })

  it('restarts after a crash', async () => {
    const marker = join(mkdtempSync(join(tmpdir(), 'sc-')), 'crashed')
    const s = make({ FAKE_CRASH_ONCE_FILE: marker })
    await s.start()
    const firstPort = s.state.port
    await waitFor(s, (st) => st.status === 'crashed')
    const st = await waitFor(s, (x) => x.status === 'ready')
    expect(st.port).not.toBe(firstPort)
  })

  it('gives up after maxRestarts', async () => {
    const s = make({ FAKE_CRASH_AFTER_MS: '100' }, { maxRestarts: 2 })
    await s.start()
    const st = await waitFor(s, (x) => x.status === 'failed', 15000)
    expect(st.error).toMatch(/code 2/)
  })

  it('stop does not restart', async () => {
    const s = make()
    await s.start()
    await s.stop()
    expect(s.state.status).toBe('stopped')
    await new Promise((r) => setTimeout(r, 800))
    expect(s.state.status).toBe('stopped')
  })

  it('times out when engine never becomes ready', async () => {
    const s = make({ FAKE_NO_READY: '1' }, { readyTimeoutMs: 500 })
    await expect(s.start()).rejects.toThrow(/quá thời gian/)
  })
})

describe('findTool', () => {
  it('prefers bundled dir, then PATH', () => {
    const d = mkdtempSync(join(tmpdir(), 'ff-'))
    mkdirSync(join(d, 'bin'))
    mkdirSync(join(d, 'path'))
    writeFileSync(join(d, 'path', 'ffmpeg'), '')
    expect(findTool('ffmpeg', join(d, 'bin'), 'linux', join(d, 'path'))).toBe(join(d, 'path', 'ffmpeg'))
    writeFileSync(join(d, 'bin', 'ffmpeg'), '')
    expect(findTool('ffmpeg', join(d, 'bin'), 'linux', join(d, 'path'))).toBe(join(d, 'bin', 'ffmpeg'))
    expect(findTool('ffmpeg', null, 'win32', join(d, 'path'))).toBeNull()
  })
})
