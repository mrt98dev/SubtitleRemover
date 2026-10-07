// Mở bản đóng gói ở chế độ SR_SMOKE (tự thoát 0 sau khi renderer tải xong, 1 nếu lỗi) để chắc app không crash khi khởi động.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dist = join(import.meta.dirname, '..', 'dist')
const candidates = {
  darwin: [join(dist, 'mac-arm64', 'SubtitleRemover.app', 'Contents', 'MacOS', 'SubtitleRemover'), join(dist, 'mac', 'SubtitleRemover.app', 'Contents', 'MacOS', 'SubtitleRemover')],
  win32: [join(dist, 'win-unpacked', 'SubtitleRemover.exe')]
}[process.platform] ?? []
const bin = process.argv[2] ?? candidates.find(existsSync)
if (!bin) {
  console.error('Không thấy bản đóng gói; chạy `pnpm dist:mac:dir` trước.')
  process.exit(1)
}
const userData = mkdtempSync(join(tmpdir(), 'sr-smoke-'))
console.log(`smoke: ${bin}\nuserData: ${userData}`)
const child = spawn(bin, [], { env: { ...process.env, SR_SMOKE: '1', SR_USER_DATA: userData }, stdio: 'inherit' })
const timer = setTimeout(() => {
  console.error('smoke: quá 60s không thoát')
  child.kill('SIGKILL')
  process.exit(1)
}, 60_000)
child.on('exit', (code) => {
  clearTimeout(timer)
  console.log(`smoke: exit code ${code}`)
  process.exit(code === 0 ? 0 : 1)
})
