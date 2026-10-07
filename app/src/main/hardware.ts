import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { PackId } from '@shared/types'

const run = promisify(execFile)

export function availablePacksFor(platform: string, arch: string): PackId[] {
  if (platform === 'darwin' && arch === 'arm64') return ['mac-arm64-mps']
  if (platform === 'win32' && arch === 'x64') return ['win-x64-cuda', 'win-x64-directml', 'win-x64-cpu']
  return []
}

export function choosePack(platform: string, arch: string, gpus: string[]): PackId | null {
  const packs = availablePacksFor(platform, arch)
  if (platform === 'darwin') return packs[0] ?? null
  if (!packs.length) return null
  if (gpus.some((g) => /nvidia/i.test(g))) return 'win-x64-cuda'
  if (gpus.some((g) => /(amd|radeon|intel|arc|iris|uhd)/i.test(g) && !/basic display|microsoft/i.test(g))) {
    return 'win-x64-directml'
  }
  return 'win-x64-cpu'
}

export async function detectGpus(platform: string = process.platform): Promise<string[]> {
  if (platform === 'darwin') return ['Apple GPU']
  if (platform !== 'win32') return []
  const names: string[] = []
  try {
    const { stdout } = await run('nvidia-smi', ['-L'], { timeout: 5000, windowsHide: true })
    names.push(...stdout.split(/\r?\n/).filter((l) => l.startsWith('GPU')).map((l) => `NVIDIA ${l}`))
  } catch {
    // không có driver NVIDIA
  }
  try {
    const { stdout } = await run(
      'powershell.exe',
      ['-NoProfile', '-Command', 'Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name'],
      { timeout: 8000, windowsHide: true }
    )
    names.push(...stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))
  } catch {
    // bỏ qua
  }
  return [...new Set(names)]
}
