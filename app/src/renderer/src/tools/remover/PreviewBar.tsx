import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../../appStore'
import type { ApiClient } from '../../shared/apiClient'
import { buildSpec, isActive } from './model'
import { selectedItem, useRemover } from './store'

export default function PreviewBar({ api, playing, onTogglePlay }: { api: ApiClient; playing: boolean; onTogglePlay: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const settings = useApp((s) => s.settings)!
  const store = useRemover()
  const item = selectedItem(store)
  const { preview, setPreview } = store
  const [error, setError] = useState<string | null>(null)
  const mine = preview && item && preview.itemId === item.id ? preview : null
  const running = !!mine && (mine.job.status === 'queued' || mine.job.status === 'running')

  const start = async (): Promise<void> => {
    if (!item?.info) return
    setError(null)
    try {
      const job = await api.preview(buildSpec(item, settings), store.currentTime)
      setPreview({ itemId: item.id, job, layout: 'split' })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const failed = mine && (mine.job.status === 'failed' || mine.job.status === 'cancelled')
  return (
    <div className="preview-bar">
      {item?.proxy && !mine && <button onClick={onTogglePlay}>{playing ? '⏸' : '▶'}</button>}
      <button disabled={!item?.regions.length || running || isActive(item?.job ?? null)} onClick={() => void start()}>
        {running ? `${t('preview.running')} ${Math.round((mine.job.progress || 0) * 100)}%` : t('preview.button')}
      </button>
      {mine?.job.status === 'done' && (
        <>
          <span className="seg">
            {(['split', 'side-by-side'] as const).map((l) => (
              <button key={l} className={mine.layout === l ? 'active' : ''} onClick={() => setPreview({ ...mine, layout: l })}>
                {t(`preview.${l}`)}
              </button>
            ))}
          </span>
          <button onClick={() => setPreview(null)}>{t('preview.close')}</button>
        </>
      )}
      {failed && <span className="muted small">{t('preview.failed')}{mine.job.error ? `: ${mine.job.error}` : ''}</span>}
      {error && <span className="muted small">{error}</span>}
    </div>
  )
}
