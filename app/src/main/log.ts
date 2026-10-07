import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/** Giữ lại `keep` file log phiên mới nhất (tên chứa timestamp nên sort theo tên = theo thời gian). */
export function rotateLogs(dir: string, keep: number): void {
  let files: string[]
  try {
    files = readdirSync(dir).filter((f) => /^session-.*\.log$/.test(f)).sort()
  } catch {
    return
  }
  for (const f of files.slice(0, Math.max(0, files.length - keep))) rmSync(join(dir, f), { force: true })
}

export class Logger {
  readonly file: string

  constructor(readonly dir: string, keep = 10) {
    mkdirSync(dir, { recursive: true })
    rotateLogs(dir, keep - 1)
    this.file = join(dir, `session-${new Date().toISOString().replace(/[:.]/g, '-')}.log`)
  }

  line(msg: string): void {
    try {
      appendFileSync(this.file, `${new Date().toISOString()} ${msg}\n`)
    } catch {
      // không để lỗi ghi log làm hỏng app
    }
  }

  info(msg: string): void {
    this.line(`INFO ${msg}`)
  }

  error(msg: string, err?: unknown): void {
    this.line(`ERROR ${msg}${err ? `: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}` : ''}`)
  }
}
