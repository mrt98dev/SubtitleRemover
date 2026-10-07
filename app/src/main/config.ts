// Repo chưa có remote: đổi GITHUB_OWNER khi publish lên GitHub (cũng sửa `publish` trong electron-builder.yml).
export const GITHUB_OWNER = 'subtitle-remover'
export const GITHUB_REPO = 'SubtitleRemover'

/** Phiên bản runtime pack app này dùng (tag release `runtime-v<version>` do workflow runtime.yml tạo). */
export const RUNTIME_VERSION = '0.2.0'

/** Ghim theo tag runtime thay vì "latest" vì release app và release runtime chung một repo. */
export const DEFAULT_MANIFEST_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/runtime-v${RUNTIME_VERSION}/runtime-manifest.json`
