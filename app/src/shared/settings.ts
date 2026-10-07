import type { AppSettings, DevicePref, Encoder, Language, PackId } from './types'

export const DEFAULT_SETTINGS: AppSettings = {
  outputDir: null,
  nameTemplate: '{name}_clean.{ext}',
  encoder: 'auto',
  device: 'auto',
  language: 'vi',
  runtimePack: null,
  autoUpdate: true
}

const ENCODERS: Encoder[] = ['auto', 'libx264', 'h264_videotoolbox', 'h264_nvenc']
const DEVICES: DevicePref[] = ['auto', 'gpu', 'cpu']
const LANGUAGES: Language[] = ['vi', 'en', 'zh']
const PACKS: PackId[] = ['mac-arm64-mps', 'win-x64-cuda', 'win-x64-directml', 'win-x64-cpu']

/** Lọc dữ liệu settings không tin cậy (file trên đĩa, IPC) về dạng hợp lệ; field sai → mặc định. */
export function sanitizeSettings(raw: unknown, base: AppSettings = DEFAULT_SETTINGS): AppSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const pick = <T>(v: unknown, allowed: T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback)
  return {
    outputDir: typeof r.outputDir === 'string' && r.outputDir ? r.outputDir : r.outputDir === null ? null : base.outputDir,
    nameTemplate:
      typeof r.nameTemplate === 'string' && r.nameTemplate.includes('{name}') ? r.nameTemplate : base.nameTemplate,
    encoder: pick(r.encoder, ENCODERS, base.encoder),
    device: pick(r.device, DEVICES, base.device),
    language: pick(r.language, LANGUAGES, base.language),
    runtimePack: r.runtimePack === null ? null : pick(r.runtimePack, PACKS, base.runtimePack),
    autoUpdate: typeof r.autoUpdate === 'boolean' ? r.autoUpdate : base.autoUpdate
  }
}
