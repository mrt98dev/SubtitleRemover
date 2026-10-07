import { describe, expect, it } from 'vitest'
import en from '../src/renderer/src/i18n/en.json'
import vi from '../src/renderer/src/i18n/vi.json'
import zh from '../src/renderer/src/i18n/zh.json'

function keys(o: unknown, prefix = ''): string[] {
  if (typeof o !== 'object' || o === null) return [prefix]
  return Object.entries(o).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k))
}
const placeholders = (s: string): string[] => (s.match(/\{\{\w+\}\}/g) ?? []).sort()
function get(o: unknown, path: string): string {
  return path.split('.').reduce<unknown>((a, k) => (a as Record<string, unknown>)[k], o) as string
}

describe('i18n', () => {
  it('all languages have identical keys', () => {
    expect(keys(en).sort()).toEqual(keys(vi).sort())
    expect(keys(zh).sort()).toEqual(keys(vi).sort())
  })
  it('placeholders match across languages', () => {
    for (const k of keys(vi)) {
      expect(placeholders(get(en, k)), k).toEqual(placeholders(get(vi, k)))
      expect(placeholders(get(zh, k)), k).toEqual(placeholders(get(vi, k)))
    }
  })
  it('no empty strings', () => {
    for (const lang of [vi, en, zh]) for (const k of keys(lang)) expect(get(lang, k), k).not.toBe('')
  })
})
