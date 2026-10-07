import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { buildReport, reportFileName } from '../src/main/report'

let dir = ''
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('buildReport', () => {
  it('zips system.json and only the newest logs', () => {
    dir = mkdtempSync(join(tmpdir(), 'sr-report-'))
    mkdirSync(dir, { recursive: true })
    for (let i = 1; i <= 7; i++) writeFileSync(join(dir, `session-2026-10-0${i}.log`), `log ${i}`)
    writeFileSync(join(dir, 'other.txt'), 'ignored')
    const out = unzipSync(buildReport({ logsDir: dir, system: { app: '0.2.0', os: 'darwin' }, maxLogs: 5 }))
    expect(Object.keys(out).sort()).toEqual(['logs/session-2026-10-03.log', 'logs/session-2026-10-04.log', 'logs/session-2026-10-05.log', 'logs/session-2026-10-06.log', 'logs/session-2026-10-07.log', 'system.json'])
    expect(JSON.parse(strFromU8(out['system.json']))).toEqual({ app: '0.2.0', os: 'darwin' })
    expect(strFromU8(out['logs/session-2026-10-07.log'])).toBe('log 7')
  })
  it('works without a logs dir and names the file with a timestamp', () => {
    dir = mkdtempSync(join(tmpdir(), 'sr-report-'))
    const out = unzipSync(buildReport({ logsDir: join(dir, 'missing'), system: {} }))
    expect(Object.keys(out)).toEqual(['system.json'])
    expect(reportFileName(new Date('2026-10-07T01:02:03.004Z'))).toBe('SubtitleRemover-report-2026-10-07T01-02-03-004Z.zip')
  })
})
