// Tải ffmpeg + ffprobe bản static vào resources/bin/<platform>-<arch>/ để đóng gói (CI).
//   node scripts/fetch-ffmpeg.mjs [darwin-arm64|win32-x64]   (mặc định: nền tảng hiện tại)
// Bản build GPL (có libx264) — xem NOTICE.
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'

const SOURCES = {
  'darwin-arm64': [
    { url: 'https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffmpeg.zip', pick: /(^|\/)ffmpeg$/, out: 'ffmpeg' },
    { url: 'https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffprobe.zip', pick: /(^|\/)ffprobe$/, out: 'ffprobe' }
  ],
  'win32-x64': [
    {
      url: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
      pick: /bin\/(ffmpeg|ffprobe)\.exe$/,
      out: null
    }
  ]
}

const target = process.argv[2] ?? `${process.platform}-${process.arch}`
const sources = SOURCES[target]
if (!sources) {
  console.error(`Không hỗ trợ ${target}. Chọn: ${Object.keys(SOURCES).join(', ')}`)
  process.exit(1)
}
const dir = join(import.meta.dirname, '..', 'resources', 'bin', target)
mkdirSync(dir, { recursive: true })

for (const s of sources) {
  console.log(`↓ ${s.url}`)
  const res = await fetch(s.url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`${s.url}: HTTP ${res.status}`)
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()), { filter: (f) => s.pick.test(f.name) })
  const names = Object.keys(files)
  if (!names.length) throw new Error(`Không thấy file cần trong ${s.url}`)
  for (const name of names) {
    const out = join(dir, s.out ?? name.split('/').pop())
    writeFileSync(out, files[name])
    chmodSync(out, 0o755)
    console.log(`  → ${out} (${(files[name].length / 1e6).toFixed(1)} MB)`)
  }
}
