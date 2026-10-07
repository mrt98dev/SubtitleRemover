import { describe, expect, it } from 'vitest'
import {
  clampBbox, defaultLogoBox, fitSize, moveBbox, normalizeRect, resizeBbox, scaleBbox, suggestSubtitleBox
} from '@renderer/shared/geometry'

describe('geometry', () => {
  it('fits preserving aspect', () => {
    expect(fitSize({ width: 800, height: 800 }, { width: 1920, height: 1080 })).toEqual({ width: 800, height: 450 })
    expect(fitSize({ width: 800, height: 300 }, { width: 1920, height: 1080 })).toEqual({ width: 533, height: 300 })
  })
  it('normalizes reversed drags', () => expect(normalizeRect(50, 40, 10, 20)).toEqual([10, 20, 40, 20]))
  it('clamps into frame with min size', () => {
    expect(clampBbox([-10, 1050, 2, 50], 1920, 1080)).toEqual([0, 1030, 4, 50])
    expect(clampBbox([1900, 0, 100, 10], 1920, 1080)).toEqual([1820, 0, 100, 10])
  })
  it('moves within bounds', () => expect(moveBbox([10, 10, 100, 50], -50, 2000, 1920, 1080)).toEqual([0, 1030, 100, 50]))
  it('resizes from handles', () => {
    expect(resizeBbox([100, 100, 200, 100], 'se', 50, 20, 1920, 1080)).toEqual([100, 100, 250, 120])
    expect(resizeBbox([100, 100, 200, 100], 'nw', -50, -150, 1920, 1080)).toEqual([50, 0, 250, 200])
    expect(resizeBbox([100, 100, 200, 100], 'e', -500, 0, 1920, 1080)).toEqual([100, 100, 4, 100])
  })
  it('suggests subtitle box in bottom quarter', () => {
    const [x, y, w, h] = suggestSubtitleBox(1920, 1080)
    expect(y).toBeGreaterThanOrEqual(810)
    expect(y + h).toBeLessThanOrEqual(1080)
    expect(x).toBe(96)
    expect(w).toBe(1728)
  })
  it('logo default is top-right', () => {
    const [x, y] = defaultLogoBox(1280, 720)
    expect(x).toBeGreaterThan(640)
    expect(y).toBeLessThan(100)
  })
  it('scales between resolutions', () => {
    expect(scaleBbox([100, 900, 1720, 120], { width: 1920, height: 1080 }, { width: 1280, height: 720 })).toEqual([67, 600, 1147, 80])
  })
})
