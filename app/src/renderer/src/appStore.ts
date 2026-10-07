import { create } from 'zustand'
import type { AppSettings, EngineState, RuntimeStatus } from '@shared/types'
import i18n from './i18n'

interface AppState {
  settings: AppSettings | null
  engine: EngineState
  runtime: RuntimeStatus | null
  init: () => Promise<void>
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  refreshRuntime: () => Promise<RuntimeStatus>
  setEngine: (e: EngineState) => void
}

export const useApp = create<AppState>((set) => ({
  settings: null,
  engine: { status: 'stopped', port: null, token: null, error: null },
  runtime: null,
  init: async () => {
    const [settings, runtime, engine] = await Promise.all([window.api.getSettings(), window.api.runtimeStatus(), window.api.getEngine()])
    await i18n.changeLanguage(settings.language)
    set({ settings, runtime, engine })
  },
  updateSettings: async (patch) => {
    const settings = await window.api.updateSettings(patch)
    if (patch.language) await i18n.changeLanguage(settings.language)
    set({ settings })
  },
  refreshRuntime: async () => {
    const runtime = await window.api.runtimeStatus()
    set({ runtime })
    return runtime
  },
  setEngine: (engine) => set({ engine })
}))
