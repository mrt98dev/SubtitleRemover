import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'

export interface ReportOptions {
  logsDir: string
  system: unknown // app/OS/GPU, settings, runtime, engine info — không kèm video/đường dẫn người dùng
  maxLogs?: number
}

/** Zip gồm `system.json` + `logs/<file>` của các log phiên mới nhất. */
export function buildReport({ logsDir, system, maxLogs = 5 }: ReportOptions): Uint8Array {
  let logs: string[] = []
  try {
    logs = readdirSync(logsDir)
      .filter((f) => /^session-.*\.log$/.test(f))
      .sort()
      .slice(-maxLogs)
  } catch {
    // chưa có thư mục log
  }
  const files: Record<string, Uint8Array> = { 'system.json': strToU8(JSON.stringify(system, null, 2)) }
  for (const f of logs) files[`logs/${f}`] = new Uint8Array(readFileSync(join(logsDir, f)))
  return zipSync(files)
}

export const reportFileName = (now = new Date()): string => `SubtitleRemover-report-${now.toISOString().replace(/[:.]/g, '-')}.zip`
