import type { DevicePref, PackId } from './types'

/** Giá trị `--device` cho `vsr_engine serve` theo lựa chọn người dùng và gói runtime. */
export function engineDeviceArg(pref: DevicePref, pack: PackId | null, platform: string): string {
  if (pref === 'cpu') return 'cpu'
  if (pref === 'auto') return 'auto'
  if (platform === 'darwin') return 'mps'
  if (pack === 'win-x64-cuda') return 'cuda'
  if (pack === 'win-x64-directml') return 'dml'
  return 'auto'
}
