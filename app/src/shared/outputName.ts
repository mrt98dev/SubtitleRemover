import type { AppSettings } from './types'

function splitPath(p: string): { dir: string; name: string; ext: string; sep: string } {
  const sep = p.includes('\\') && !p.includes('/') ? '\\' : '/'
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  const dir = i >= 0 ? p.slice(0, i) : ''
  const base = i >= 0 ? p.slice(i + 1) : p
  const dot = base.lastIndexOf('.')
  return dot > 0 ? { dir, name: base.slice(0, dot), ext: base.slice(dot + 1), sep } : { dir, name: base, ext: 'mp4', sep }
}

const UNSAFE = /[<>:"/\\|?*]/g

/** Đường dẫn output theo mẫu tên (`{name}`, `{ext}`); không bao giờ trùng file nguồn. */
export function outputPath(source: string, settings: Pick<AppSettings, 'outputDir' | 'nameTemplate'>): string {
  const { dir, name, ext, sep } = splitPath(source)
  const outDir = settings.outputDir ?? dir
  let file = settings.nameTemplate.replaceAll('{name}', name).replaceAll('{ext}', ext).replace(UNSAFE, '_')
  if (!/\.[A-Za-z0-9]+$/.test(file)) file += `.${ext}`
  let out = outDir ? `${outDir}${sep}${file}` : file
  if (out === source) {
    const s = splitPath(out)
    out = `${outDir ? outDir + sep : ''}${s.name}_1.${s.ext}`
  }
  return out
}
