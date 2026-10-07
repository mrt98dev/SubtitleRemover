// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { TOOLS } from '@renderer/tools/tools'
import vi from '../../src/renderer/src/i18n/vi.json'

const get = (path: string): unknown => path.split('.').reduce<unknown>((a, k) => (a as Record<string, unknown>)?.[k], vi)

describe('tool registry', () => {
  it('has unique ids and translated labels', () => {
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length)
    for (const t of TOOLS) expect(typeof get(t.labelKey), t.labelKey).toBe('string')
  })
  it('v1 has remover on top and settings at bottom', () => {
    expect(TOOLS.map((t) => [t.id, t.position])).toEqual([
      ['remover', 'top'],
      ['settings', 'bottom']
    ])
  })
})
