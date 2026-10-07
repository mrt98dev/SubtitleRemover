// Repo chưa có remote: đổi GITHUB_OWNER khi publish lên GitHub (cũng sửa `publish` trong electron-builder.yml).
export const GITHUB_OWNER = 'subtitle-remover'
export const GITHUB_REPO = 'SubtitleRemover'

/** Manifest runtime/model mới nhất (do workflow runtime.yml đính kèm release). */
export const DEFAULT_MANIFEST_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest/download/runtime-manifest.json`
