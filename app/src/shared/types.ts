// Kiểu dữ liệu dùng chung giữa main, preload và renderer (khớp với API của vsr_engine).

export type RegionKind = 'subtitle' | 'static_logo' | 'moving_watermark'
export type Algorithm = 'sttn' | 'lama' | 'propainter' | 'opencv'
export type Encoder = 'auto' | 'libx264' | 'h264_videotoolbox' | 'h264_nvenc'
export type Bbox = [number, number, number, number] // x, y, w, h theo độ phân giải gốc

export interface VideoInfo {
  path: string
  width: number
  height: number
  fps: number
  duration: number
  frame_count: number
  codec: string
  bit_rate: number | null
  has_audio: boolean
  audio_codec: string | null
}

export interface Region {
  id: string
  kind: RegionKind
  bbox: Bbox
  time_range?: [number, number] | null
  detect?: 'auto' | 'fixed' // subtitle: auto = OCR dò chữ trong bbox theo frame
  mask?: string | null // PNG base64 (logo đã "Tinh chỉnh"), engine resize theo bbox
  track?: any[] | null
  maskEdits?: any[] | null
}

export interface RemoveSpec {
  source: string
  output: string
  algorithm: Algorithm
  encoder: Encoder
  regions: Region[]
}

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export type JobKind = 'remove' | 'proxy' | 'preview' | 'detect' | 'track'

export interface Job<R = unknown> {
  id: string
  kind: JobKind
  status: JobStatus
  progress: number
  fps: number | null
  eta_seconds: number | null
  error: string | null
  created_at: number
  spec: RemoveSpec
  result: R | null
}

export interface ProxyResult {
  path: string
}

export interface PreviewResult {
  before: string
  after: string
  start: number
  end: number
}

export interface DetectResult {
  samples: { t: number; boxes: Bbox[] }[]
  suggested: Bbox | null
}

export interface RefineResult {
  mask: string | null
  coverage: number
}

export interface JobEvent {
  type: 'job.updated'
  job: Job
}

export interface EngineSystemInfo {
  version: string
  device: { kind: string; name: string }
  ffmpeg: string
  models_dir: string
  models: Record<string, boolean>
  hardware: { platform: string; machine: string; total_ram: number; available_ram: number; cpu_count: number; os_version: string }
}

// ---- App ----

export type PackId = 'mac-arm64-mps' | 'win-x64-cuda' | 'win-x64-directml' | 'win-x64-cpu'
export type Language = 'vi' | 'en' | 'zh'
export type DevicePref = 'auto' | 'gpu' | 'cpu'

export interface AppSettings {
  outputDir: string | null // null = cùng thư mục với video nguồn
  nameTemplate: string
  encoder: Encoder
  device: DevicePref
  language: Language
  runtimePack: PackId | null // null = tự chọn theo phần cứng
  autoUpdate: boolean // tự kiểm tra/tải cập nhật app (chỉ bản đóng gói)
}

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'available'; version: string }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string }

export type EngineStatus = 'stopped' | 'starting' | 'ready' | 'crashed' | 'failed'

export interface EngineState {
  status: EngineStatus
  port: number | null
  token: string | null
  error: string | null
}

export interface RuntimeStatus {
  runtime: 'dev' | 'installed' | 'missing'
  pack: PackId | null
  recommendedPack: PackId | null
  availablePacks: PackId[]
  models: Record<string, boolean>
  requiredModels: string[]
  downloadSize: number // byte còn phải tải cho pack đề xuất + model bắt buộc thiếu
  ready: boolean
}

export interface SetupProgress {
  phase: 'download' | 'extract' | 'done' | 'error' | 'cancelled'
  file: string
  received: number
  total: number
  overallReceived: number
  overallTotal: number
  bytesPerSecond: number
  error?: string
}

export interface AppInfo {
  version: string
  platform: NodeJS.Platform
  arch: string
  gpus: string[]
  logsDir: string
}
