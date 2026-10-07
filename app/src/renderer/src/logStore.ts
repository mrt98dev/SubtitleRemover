import { create } from 'zustand'

export const useLogs = create<{ logs: string[]; addLog: (l: string) => void }>((set) => ({
  logs: [],
  addLog: (l) => set((s) => ({ logs: [...s.logs, l].slice(-200) }))
}))

window.api.onEngineLog?.((line) => useLogs.getState().addLog(line))
