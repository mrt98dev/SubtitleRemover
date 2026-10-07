import { describe, expect, it } from 'vitest'
import type { UpdateStatus } from '@shared/types'
import { initUpdater, shouldCheckForUpdates, type UpdaterLike } from '../src/main/updater'

function fake(): UpdaterLike & { handlers: Record<string, (...a: unknown[]) => void>; checks: number; installed: number } {
  const f = {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    handlers: {} as Record<string, (...a: unknown[]) => void>,
    checks: 0,
    installed: 0,
    on(ev: string, cb: (...a: never[]) => void) {
      f.handlers[ev] = cb as never
    },
    async checkForUpdates() {
      f.checks++
    },
    quitAndInstall() {
      f.installed++
    }
  }
  return f
}

describe('shouldCheckForUpdates', () => {
  it('only when packaged, not smoke, enabled and not opted out', () => {
    expect(shouldCheckForUpdates({ packaged: true, smoke: false, enabled: true })).toBe(true)
    expect(shouldCheckForUpdates({ packaged: false, smoke: false, enabled: true })).toBe(false)
    expect(shouldCheckForUpdates({ packaged: true, smoke: true, enabled: true })).toBe(false)
    expect(shouldCheckForUpdates({ packaged: true, smoke: false, enabled: false })).toBe(false)
    expect(shouldCheckForUpdates({ packaged: true, smoke: false, enabled: true, env: { SR_NO_UPDATE: '1' } })).toBe(false)
  })
})

describe('initUpdater', () => {
  it('checks on start, maps events to status and installs', async () => {
    const u = fake()
    const seen: UpdateStatus[] = []
    const up = initUpdater(u, { packaged: true, smoke: false, enabled: true }, (s) => seen.push(s))
    expect(u.autoDownload).toBe(true)
    expect(u.checks).toBe(1)
    u.handlers['update-available']({ version: '0.3.0' })
    u.handlers['update-downloaded']({ version: '0.3.0' })
    expect(up.status()).toEqual({ state: 'downloaded', version: '0.3.0' })
    u.handlers.error(new Error('boom'))
    expect(seen.at(-1)).toEqual({ state: 'error', message: 'boom' })
    up.install()
    expect(u.installed).toBe(1)
  })
  it('does not check when disabled or unpackaged, and manual check ignores the setting', async () => {
    const u = fake()
    const up = initUpdater(u, { packaged: true, smoke: false, enabled: false }, () => {})
    expect(u.checks).toBe(0)
    await up.check()
    expect(u.checks).toBe(1)
    const u2 = fake()
    await initUpdater(u2, { packaged: false, smoke: false, enabled: true }, () => {}).check()
    expect(u2.checks).toBe(0)
  })
})
