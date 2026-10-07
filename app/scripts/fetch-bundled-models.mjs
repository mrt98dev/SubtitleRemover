import { join } from 'node:path'
import { readFileSync, mkdirSync } from 'node:fs'
import { downloadFile } from '../dist/main/downloader.js'

const root = join(import.meta.dirname, '..')
const manifest = JSON.parse(readFileSync(join(root, 'resources', 'runtime-manifest.json'), 'utf8'))
const destDir = join(root, 'resources', 'models')
mkdirSync(destDir, { recursive: true })

async function run() {
  for (const [id, model] of Object.entries(manifest.models)) {
    console.log(`Downloading ${id}...`)
    for (const file of model.files) {
      const dest = join(destDir, file.path)
      let lastPct = -1
      await downloadFile(file, dest, {
        onProgress: (rx, total) => {
          const pct = Math.round((rx / total) * 100)
          if (pct > lastPct && pct % 10 === 0) {
            console.log(`  ${file.path}: ${pct}%`)
            lastPct = pct
          }
        }
      })
    }
  }
  console.log('All models downloaded to resources/models!')
}
run().catch(console.error)
