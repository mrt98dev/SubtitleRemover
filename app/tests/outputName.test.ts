import { describe, expect, it } from 'vitest'
import { outputPath } from '@shared/outputName'

const s = { outputDir: null, nameTemplate: '{name}_clean.{ext}' }

describe('outputPath', () => {
  it('uses source dir by default', () => {
    expect(outputPath('/v/a b.mov', s)).toBe('/v/a b_clean.mov')
  })
  it('uses output dir', () => {
    expect(outputPath('/v/a.mp4', { ...s, outputDir: '/out' })).toBe('/out/a_clean.mp4')
  })
  it('handles windows paths', () => {
    expect(outputPath('C:\\v\\a.mkv', s)).toBe('C:\\v\\a_clean.mkv')
  })
  it('never overwrites the source', () => {
    expect(outputPath('/v/a.mp4', { ...s, nameTemplate: '{name}.{ext}' })).toBe('/v/a_1.mp4')
  })
  it('adds ext when template lacks one and strips unsafe chars', () => {
    expect(outputPath('/v/a.mp4', { ...s, nameTemplate: '{name}:clean' })).toBe('/v/a_clean.mp4')
  })
})
