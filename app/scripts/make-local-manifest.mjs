// Gộp các entry pack do engine/scripts/build_runtime_pack.py sinh ra (engine/dist/runtime/*.json, url file://)
// với manifest đóng gói sẵn, rồi ghi vào userData của app để test màn setup với pack build local.
//   node scripts/make-local-manifest.mjs [out.json]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const root = join(import.meta.dirname, '..')
const runtimeDir = join(root, '..', 'engine', 'dist', 'runtime')
const manifest = JSON.parse(readFileSync(join(root, 'resources', 'runtime-manifest.json'), 'utf8'))
for (const f of readdirSync(runtimeDir).filter((f) => f.endsWith('.json'))) {
  Object.assign(manifest.packs, JSON.parse(readFileSync(join(runtimeDir, f), 'utf8')))
}
const defaultOut =
  process.platform === 'darwin'
    ? join(homedir(), 'Library', 'Application Support', 'SubtitleRemover', 'runtime-manifest.json')
    : join(process.env.APPDATA ?? homedir(), 'SubtitleRemover', 'runtime-manifest.json')
const out = process.argv[2] ?? defaultOut
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify(manifest, null, 2))
console.log(`Đã ghi ${out} với pack: ${Object.keys(manifest.packs).join(', ') || '(không có)'}`)
