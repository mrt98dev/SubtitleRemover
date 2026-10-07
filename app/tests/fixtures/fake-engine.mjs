// Engine giả cho test Sidecar: in dòng ready như `vsr_engine serve`, kiểm token ở /system/health.
import { existsSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

const token = process.env.VSR_TOKEN
if (process.env.FAKE_NO_READY) setInterval(() => {}, 1000)
else {
  const server = createServer((req, res) => {
    const ok = req.headers.authorization === `Bearer ${token}`
    res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' })
    res.end(JSON.stringify(ok ? { status: 'ok', version: 'fake' } : { detail: 'invalid token' }))
  })
  server.listen(0, '127.0.0.1', () => {
    console.log('booting…')
    console.log(JSON.stringify({ event: 'ready', port: server.address().port }))
  })
  const once = process.env.FAKE_CRASH_ONCE_FILE
  if (once && !existsSync(once)) {
    writeFileSync(once, '1')
    setTimeout(() => process.exit(3), 150)
  }
  if (process.env.FAKE_CRASH_AFTER_MS) setTimeout(() => process.exit(2), Number(process.env.FAKE_CRASH_AFTER_MS))
}
