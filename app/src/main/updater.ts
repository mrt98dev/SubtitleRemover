import type { UpdateStatus } from '@shared/types'

/** Phần của `electron-updater`.autoUpdater mà ta dùng (để test bằng bản giả). */
export interface UpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  on(event: string, cb: (...args: never[]) => void): unknown
  checkForUpdates(): Promise<unknown>
  quitAndInstall(): void
}

export interface UpdaterEnv {
  packaged: boolean
  smoke: boolean
  enabled: boolean // settings.autoUpdate
  env?: Record<string, string | undefined>
}

/** Chỉ tự cập nhật bản đóng gói, không phải smoke test, người dùng chưa tắt, và không bị SR_NO_UPDATE. */
export function shouldCheckForUpdates({ packaged, smoke, enabled, env = {} }: UpdaterEnv): boolean {
  return packaged && !smoke && enabled && env.SR_NO_UPDATE !== '1'
}

export interface Updater {
  status(): UpdateStatus
  /** Kiểm tra thủ công (bỏ qua `enabled` nhưng vẫn cần bản đóng gói). */
  check(): Promise<UpdateStatus>
  install(): void
}

/**
 * Gắn sự kiện của autoUpdater → `onStatus`. Tải ngầm; khi tải xong renderer hiện banner "Khởi động lại để cập nhật".
 * Lưu ý macOS: bản chưa ký không cài được cập nhật (Squirrel.Mac) — cần ký ở bản phát hành thật.
 */
export function initUpdater(u: UpdaterLike, opts: UpdaterEnv, onStatus: (s: UpdateStatus) => void, log?: (m: string) => void): Updater {
  let current: UpdateStatus = { state: 'idle' }
  const set = (s: UpdateStatus): void => {
    current = s
    onStatus(s)
  }
  const version = (info: unknown): string => (info as { version?: string } | undefined)?.version ?? ''

  u.autoDownload = true
  u.autoInstallOnAppQuit = true
  u.on('checking-for-update', () => set({ state: 'checking' }))
  u.on('update-available', ((info: unknown) => set({ state: 'available', version: version(info) })) as never)
  u.on('update-not-available', () => set({ state: 'idle' }))
  u.on('update-downloaded', ((info: unknown) => set({ state: 'downloaded', version: version(info) })) as never)
  u.on('error', ((e: unknown) => {
    log?.(`updater: ${(e as Error)?.message ?? String(e)}`)
    set({ state: 'error', message: (e as Error)?.message ?? String(e) })
  }) as never)

  const check = async (): Promise<UpdateStatus> => {
    if (!opts.packaged || opts.smoke) return current
    try {
      await u.checkForUpdates()
    } catch (e) {
      set({ state: 'error', message: (e as Error).message })
    }
    return current
  }
  if (shouldCheckForUpdates(opts)) void check()

  return { status: () => current, check, install: () => u.quitAndInstall() }
}
