import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Logger, rotateLogs } from '../src/main/log'
import { engineDeviceArg } from '@shared/device'

describe('logs', () => {
  it('rotates keeping newest', () => {
    const d = mkdtempSync(join(tmpdir(), 'log-'))
    for (const n of ['a', 'b', 'c', 'd']) writeFileSync(join(d, `session-2026-0${'abcd'.indexOf(n) + 1}.log`), n)
    writeFileSync(join(d, 'other.txt'), '')
    rotateLogs(d, 2)
    expect(readdirSync(d).sort()).toEqual(['other.txt', 'session-2026-03.log', 'session-2026-04.log'])
  })
  it('writes lines', () => {
    const l = new Logger(mkdtempSync(join(tmpdir(), 'log-')))
    l.info('hello')
    l.error('boom', new Error('x'))
    const text = readFileSync(l.file, 'utf8')
    expect(text).toMatch(/INFO hello/)
    expect(text).toMatch(/ERROR boom: Error: x/)
  })
})

describe('engineDeviceArg', () => {
  it('maps preferences', () => {
    expect(engineDeviceArg('auto', 'win-x64-cuda', 'win32')).toBe('auto')
    expect(engineDeviceArg('cpu', 'mac-arm64-mps', 'darwin')).toBe('cpu')
    expect(engineDeviceArg('gpu', 'mac-arm64-mps', 'darwin')).toBe('mps')
    expect(engineDeviceArg('gpu', 'win-x64-directml', 'win32')).toBe('dml')
    expect(engineDeviceArg('gpu', 'win-x64-cuda', 'win32')).toBe('cuda')
  })
})
