import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'

const EXTRA_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']

/** ffmpeg/ffprobe: bản đóng gói (resources/bin) → PATH → thư mục Homebrew (app mở từ Finder có PATH tối giản). */
export function findTool(name: 'ffmpeg' | 'ffprobe', bundledDir: string | null, platform = process.platform, pathEnv = process.env.PATH ?? ''): string | null {
  const exe = platform === 'win32' ? `${name}.exe` : name
  const dirs = [...(bundledDir ? [bundledDir] : []), ...pathEnv.split(delimiter).filter(Boolean), ...(platform === 'win32' ? [] : EXTRA_DIRS)]
  for (const d of dirs) {
    const p = join(d, exe)
    if (existsSync(p)) return p
  }
  return null
}
