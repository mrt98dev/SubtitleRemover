import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadManifest, parseManifest } from '../src/main/manifest'
import { availablePacksFor, choosePack } from '../src/main/hardware'
import bundled from '../resources/runtime-manifest.json'

describe('manifest', () => {
  it('bundled manifest is valid and has required models', () => {
    const m = parseManifest(bundled)
    expect(Object.entries(m.models).filter(([, x]) => x.required).map(([k]) => k).sort()).toEqual(['lama', 'ppocr-det', 'propainter', 'sttn'])
  })
  it('rejects invalid manifests', () => {
    expect(() => parseManifest({ schema: 2 })).toThrow()
    expect(() => parseManifest({ schema: 1, runtimeVersion: '1', packs: { x: { size: 1 } }, models: {} })).toThrow()
  })
  it('falls back to next source', async () => {
    const d = mkdtempSync(join(tmpdir(), 'mf-'))
    writeFileSync(join(d, 'm.json'), JSON.stringify(bundled))
    const r = await loadManifest([join(d, 'missing.json'), join(d, 'm.json')])
    expect(r.source).toBe(join(d, 'm.json'))
  })
})

describe('pack selection', () => {
  it('mac arm64 → mps', () => expect(choosePack('darwin', 'arm64', [])).toBe('mac-arm64-mps'))
  it('mac intel unsupported', () => expect(choosePack('darwin', 'x64', [])).toBeNull())
  it('windows nvidia → cuda', () => expect(choosePack('win32', 'x64', ['NVIDIA GeForce RTX 3060'])).toBe('win-x64-cuda'))
  it('windows amd → directml', () => expect(choosePack('win32', 'x64', ['AMD Radeon RX 6600'])).toBe('win-x64-directml'))
  it('windows basic display → cpu', () => expect(choosePack('win32', 'x64', ['Microsoft Basic Display Adapter'])).toBe('win-x64-cpu'))
  it('lists packs per platform', () => {
    expect(availablePacksFor('win32', 'x64')).toHaveLength(3)
    expect(availablePacksFor('linux', 'x64')).toEqual([])
  })
})
