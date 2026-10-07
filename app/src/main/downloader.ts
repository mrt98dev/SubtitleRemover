import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

export interface FilePart {
  urls: string[]
  size?: number
}

export interface FileEntry {
  size: number
  sha256: string
  urls: string[] // url chính + mirror theo thứ tự ưu tiên
  parts?: FilePart[] // file bị chia nhỏ (vd. LAMA của VSR): tải từng phần rồi ghép
}

export interface DownloadOptions {
  onProgress?: (received: number, total: number) => void
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

export class DownloadError extends Error {}

async function fileSize(p: string): Promise<number> {
  try {
    return (await stat(p)).size
  } catch {
    return 0
  }
}

export async function sha256File(p: string): Promise<string> {
  const h = createHash('sha256')
  await pipeline(createReadStream(p), h)
  return h.digest('hex')
}

/** Tải một url vào `part` (append nếu server hỗ trợ Range); onBytes nhận tổng số byte đang có trong `part`. */
async function fetchInto(url: string, part: string, opts: DownloadOptions, onBytes: (n: number) => void): Promise<void> {
  const have = await fileSize(part)
  if (url.startsWith('file:')) {
    const src = fileURLToPath(url)
    const size = await fileSize(src)
    const start = have <= size ? have : 0
    if (start === 0 && have) await rm(part, { force: true })
    onBytes(start)
    await pipeline(createReadStream(src, { start }), counter(start, onBytes), createWriteStream(part, { flags: 'a' }), {
      signal: opts.signal
    })
    return
  }
  const f = opts.fetchImpl ?? fetch
  const res = await f(url, { headers: have ? { Range: `bytes=${have}-` } : {}, signal: opts.signal, redirect: 'follow' })
  if (res.status === 416 && have) return // đã đủ byte
  if (!res.ok || !res.body) throw new DownloadError(`${url}: HTTP ${res.status}`)
  const append = res.status === 206
  if (!append && have) await rm(part, { force: true })
  const start = append ? have : 0
  onBytes(start)
  await pipeline(
    Readable.fromWeb(res.body as import('node:stream/web').ReadableStream),
    counter(start, onBytes),
    createWriteStream(part, { flags: append ? 'a' : 'w' }),
    { signal: opts.signal }
  )
}

function counter(start: number, onBytes: (n: number) => void): Transform {
  let n = start
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      n += chunk.length
      onBytes(n)
      cb(null, chunk)
    }
  })
}

/** Thử lần lượt từng mirror; mỗi mirror thử resume tối đa `retries` lần khi kết nối đứt. */
async function fetchWithMirrors(urls: string[], part: string, opts: DownloadOptions, onBytes: (n: number) => void, retries = 3): Promise<void> {
  const errors: string[] = []
  for (const url of urls) {
    for (let attempt = 0; attempt < retries; attempt++) {
      if (opts.signal?.aborted) throw opts.signal.reason ?? new DownloadError('aborted')
      try {
        await fetchInto(url, part, opts, onBytes)
        return
      } catch (e) {
        if (opts.signal?.aborted) throw e
        errors.push(`${url}: ${(e as Error).message}`)
        if (e instanceof DownloadError) break // HTTP lỗi → sang mirror khác, không retry
      }
    }
  }
  throw new DownloadError(`Không tải được:\n${errors.join('\n')}`)
}

export async function downloadFile(entry: FileEntry, dest: string, opts: DownloadOptions = {}): Promise<void> {
  await mkdir(dirname(dest), { recursive: true })
  const total = entry.size
  const report = (n: number): void => opts.onProgress?.(Math.min(n, total), total)

  if (entry.parts?.length) {
    let doneBytes = 0
    const files: string[] = []
    for (const [i, p] of entry.parts.entries()) {
      const file = `${dest}.p${i}`
      files.push(file)
      if (await fileSize(file)) {
        doneBytes += await fileSize(file)
        report(doneBytes)
        continue
      }
      const base = doneBytes
      await fetchWithMirrors(p.urls, `${file}.part`, opts, (n) => report(base + n))
      await rename(`${file}.part`, file)
      doneBytes += await fileSize(file)
    }
    const joined = `${dest}.part`
    await rm(joined, { force: true })
    for (const f of files) await pipeline(createReadStream(f), createWriteStream(joined, { flags: 'a' }))
    if ((await sha256File(joined)) !== entry.sha256) {
      await Promise.all([joined, ...files].map((f) => rm(f, { force: true })))
      throw new DownloadError(`Sai SHA256 khi ghép ${dest}`)
    }
    await rename(joined, dest)
    await Promise.all(files.map((f) => rm(f, { force: true })))
    return
  }

  const part = `${dest}.part`
  const errors: string[] = []
  for (const url of entry.urls) {
    try {
      await fetchWithMirrors([url], part, opts, report)
    } catch (e) {
      if (opts.signal?.aborted) throw e
      errors.push((e as Error).message)
      continue
    }
    if ((await sha256File(part)) === entry.sha256) {
      await rename(part, dest)
      return
    }
    errors.push(`${url}: sai SHA256`)
    await rm(part, { force: true })
  }
  throw new DownloadError(errors.join('\n'))
}
