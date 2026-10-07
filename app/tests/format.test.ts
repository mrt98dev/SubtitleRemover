import { describe, expect, it } from 'vitest'
import { formatBytes, formatDuration, formatSpeed } from '@shared/format'

describe('format', () => {
  it('bytes', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(210_108_701)).toBe('200 MB')
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GB')
    expect(formatBytes(-1)).toBe('–')
  })
  it('speed', () => expect(formatSpeed(2 * 1024 * 1024)).toBe('2.0 MB/s'))
  it('duration', () => {
    expect(formatDuration(75)).toBe('1:15')
    expect(formatDuration(3725)).toBe('1:02:05')
    expect(formatDuration(null)).toBe('–')
  })
})
