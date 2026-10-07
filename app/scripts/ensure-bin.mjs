// electron-builder lỗi nếu thư mục extraResources không tồn tại: tạo sẵn (rỗng = app dùng ffmpeg hệ thống).
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

for (const d of ['darwin-arm64', 'win32-x64']) mkdirSync(join(import.meta.dirname, '..', 'resources', 'bin', d), { recursive: true })
