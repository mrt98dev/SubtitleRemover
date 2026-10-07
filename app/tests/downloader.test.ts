import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { downloadFile, DownloadError } from '../src/main/downloader'

const DATA = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251))
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
let server: Server
let base = ''
const hits: Record<string, string[]> = {}
let flakyFirst = true

function serveRange(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, body: Buffer): void {
  const m = /bytes=(\d+)-/.exec(req.headers.range ?? '')
  if (m) {
    const start = Number(m[1])
    res.writeHead(206, { 'content-length': body.length - start, 'content-range': `bytes ${start}-${body.length - 1}/${body.length}` })
    res.end(body.subarray(start))
  } else {
    res.writeHead(200, { 'content-length': body.length })
    res.end(body)
  }
}

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? ''
    ;(hits[url] ??= []).push(req.headers.range ?? '')
    if (url === '/full') return serveRange(req, res, DATA)
    if (url === '/p1') return serveRange(req, res, DATA.subarray(0, 100_000))
    if (url === '/p2') return serveRange(req, res, DATA.subarray(100_000))
    if (url === '/bad') return serveRange(req, res, Buffer.from('nope'))
    if (url === '/flaky') {
      if (flakyFirst) {
        flakyFirst = false
        res.writeHead(200, { 'content-length': DATA.length })
        res.write(DATA.subarray(0, 120_000), () => setTimeout(() => res.destroy(), 20))
        return
      }
      return serveRange(req, res, DATA)
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => server.close())

const dir = (): string => mkdtempSync(join(tmpdir(), 'dl-'))
const entry = (urls: string[]) => ({ size: DATA.length, sha256: sha(DATA), urls })

describe('downloadFile', () => {
  it('downloads and verifies', async () => {
    const dest = join(dir(), 'a/b.bin')
    const seen: number[] = []
    await downloadFile(entry([`${base}/full`]), dest, { onProgress: (n) => seen.push(n) })
    expect(readFileSync(dest).equals(DATA)).toBe(true)
    expect(seen.at(-1)).toBe(DATA.length)
    expect(existsSync(`${dest}.part`)).toBe(false)
  })

  it('resumes with Range after a dropped connection', async () => {
    const dest = join(dir(), 'f.bin')
    await downloadFile(entry([`${base}/flaky`]), dest)
    expect(readFileSync(dest).equals(DATA)).toBe(true)
    expect(hits['/flaky'].at(-1)).toMatch(/^bytes=\d+-$/)
  })

  it('resumes from an existing .part file', async () => {
    const dest = join(dir(), 'r.bin')
    writeFileSync(`${dest}.part`, DATA.subarray(0, 50_000))
    const before = hits['/full']?.length ?? 0
    await downloadFile(entry([`${base}/full`]), dest)
    expect(readFileSync(dest).equals(DATA)).toBe(true)
    expect(hits['/full'][before]).toBe('bytes=50000-')
  })

  it('falls back to the next mirror', async () => {
    const dest = join(dir(), 'm.bin')
    await downloadFile(entry([`${base}/missing`, `${base}/full`]), dest)
    expect(readFileSync(dest).equals(DATA)).toBe(true)
  })

  it('rejects wrong sha256 and leaves no file', async () => {
    const dest = join(dir(), 'x.bin')
    await expect(downloadFile(entry([`${base}/bad`]), dest)).rejects.toBeInstanceOf(DownloadError)
    expect(existsSync(dest)).toBe(false)
    expect(existsSync(`${dest}.part`)).toBe(false)
  })

  it('joins split parts', async () => {
    const dest = join(dir(), 'parts.bin')
    await downloadFile({ ...entry([]), parts: [{ urls: [`${base}/p1`] }, { urls: [`${base}/missing`, `${base}/p2`] }] }, dest)
    expect(readFileSync(dest).equals(DATA)).toBe(true)
  })

  it('supports file:// urls', async () => {
    const d = dir()
    writeFileSync(join(d, 'src.bin'), DATA)
    const dest = join(d, 'out.bin')
    await downloadFile(entry([pathToFileURL(join(d, 'src.bin')).href]), dest)
    expect(readFileSync(dest).equals(DATA)).toBe(true)
  })

  it('aborts', async () => {
    const ac = new AbortController()
    ac.abort()
    await expect(downloadFile(entry([`${base}/full`]), join(dir(), 'z.bin'), { signal: ac.signal })).rejects.toThrow()
  })
})
