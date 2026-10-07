import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SettingsStore } from '../src/main/settingsStore'
import { DEFAULT_SETTINGS } from '@shared/settings'

const tmp = () => join(mkdtempSync(join(tmpdir(), 'sr-')), 'settings.json')

describe('SettingsStore', () => {
  it('returns defaults when file missing or corrupt', () => {
    const f = tmp()
    expect(new SettingsStore(f).get()).toEqual(DEFAULT_SETTINGS)
    writeFileSync(f, '{not json')
    expect(new SettingsStore(f).get()).toEqual(DEFAULT_SETTINGS)
  })
  it('persists updates and drops invalid fields', () => {
    const f = tmp()
    const st = new SettingsStore(f)
    st.update({ language: 'en', encoder: 'libx264', outputDir: '/out' })
    st.update({ device: 'nope' as never, nameTemplate: 'no-placeholder' })
    const again = new SettingsStore(f).get()
    expect(again).toMatchObject({ language: 'en', encoder: 'libx264', outputDir: '/out', device: 'auto' })
    expect(again.nameTemplate).toBe(DEFAULT_SETTINGS.nameTemplate)
    expect(JSON.parse(readFileSync(f, 'utf8')).bogus).toBeUndefined()
  })
  it('can reset outputDir to null', () => {
    const st = new SettingsStore(tmp())
    st.update({ outputDir: '/x' })
    expect(st.update({ outputDir: null }).outputDir).toBeNull()
  })
})
