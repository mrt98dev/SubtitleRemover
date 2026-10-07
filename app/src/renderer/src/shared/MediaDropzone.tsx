import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { VIDEO_EXTENSIONS } from '@shared/api'

interface Props {
  onFiles: (paths: string[]) => void
  multiple?: boolean
  compact?: boolean
  label?: string
  error?: string | null
}

export const isVideoPath = (p: string): boolean => VIDEO_EXTENSIONS.includes(p.split('.').pop()?.toLowerCase() ?? '')

/** Vùng kéo-thả video + nút chọn file (hộp thoại hệ thống qua main process). */
export default function MediaDropzone({ onFiles, multiple = true, compact = false, label, error }: Props): React.JSX.Element {
  const { t } = useTranslation()
  const [over, setOver] = useState(false)
  const [rejected, setRejected] = useState<string | null>(null)

  const accept = (paths: string[]): void => {
    const ok = paths.filter(isVideoPath)
    const bad = paths.find((p) => !isVideoPath(p))
    setRejected(bad ? t('remover.unsupported', { name: bad.split(/[\\/]/).pop() }) : null)
    if (ok.length) onFiles(multiple ? ok : ok.slice(0, 1))
  }

  const browse = async (): Promise<void> => accept(await window.api.openVideos())

  if (compact) return <button onClick={() => void browse()}>{label ?? t('remover.chooseVideo')}</button>

  return (
    <div
      className={`dropzone${over ? ' over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        accept(Array.from(e.dataTransfer.files).map((f) => window.api.getPathForFile(f)).filter(Boolean))
      }}
    >
      <div style={{ fontSize: 40 }} aria-hidden>
        🎬
      </div>
      <h3>{t('remover.dropTitle')}</h3>
      <span>{t('remover.dropHint')}</span>
      <button className="primary" onClick={() => void browse()}>
        {t('remover.chooseVideo')}
      </button>
      {(rejected || error) && <div className="error-box">{error ?? rejected}</div>}
    </div>
  )
}
