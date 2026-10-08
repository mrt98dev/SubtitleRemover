import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDuration } from '@shared/format'
import type { Algorithm } from '@shared/types'
import { useApp } from '../../appStore'
import type { ApiClient } from '../../shared/apiClient'
import { buildSpec, isActive } from './model'
import { selectedItem, useRemover } from './store'

const ALGORITHMS: { id: Algorithm; enabled: boolean }[] = [
  { id: 'sttn', enabled: true },
  { id: 'lama', enabled: true },
  { id: 'propainter', enabled: true },
  { id: 'opencv', enabled: true }
]

export default function JobPanel({ api }: { api: ApiClient }): React.JSX.Element {
  const { t } = useTranslation()
  const settings = useApp((s) => s.settings)!
  const store = useRemover()
  const item = selectedItem(store)
  const { setAlgorithm, setItemJob } = store
  const regions = item?.regions ?? []
  const algorithm = item?.algorithm ?? 'sttn'
  const job = item?.job ?? null
  const [error, setError] = useState<string | null>(null)
  const active = isActive(job)

  const submit = async (): Promise<void> => {
    if (!item?.info) return
    setError(null)
    try {
      setItemJob(item.id, await api.submitRemove(buildSpec(item, settings)))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const pct = job ? Math.round(job.progress * 100) : 0
  return (
    <>
      <div className="pane-section">
        <h3>{t('algorithm.title')}</h3>
        {ALGORITHMS.map((q) => (
          <label key={q.id} className={`quality-option${q.enabled ? '' : ' disabled'}`}>
            <input type="radio" name="algorithm" checked={algorithm === q.id} disabled={!q.enabled || active} onChange={() => setAlgorithm(q.id)} />
            <span>
              {t(`algorithm.${q.id}`)}
              <br />
              <span className="muted small">{t(`algorithm.${q.id}Hint`)}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="pane-section stack">
        {job && (
          <div className="stack">
            {job.status === 'running' || job.status === 'queued' ? (
              <>
                <div className="row between small">
                  <span>{job.status === 'queued' ? t('job.queued') : t('job.running', { percent: pct })}</span>
                  {job.fps != null && <span className="muted">{t('job.stats', { fps: job.fps.toFixed(1), eta: formatDuration(job.eta_seconds) })}</span>}
                </div>
                <div className="progress">
                  <div style={{ width: `${pct}%` }} />
                </div>
                <button onClick={() => void api.cancelJob(job.id).catch(() => {})}>{t('common.cancel')}</button>
              </>
            ) : job.status === 'done' ? (
              <>
                <strong style={{ color: 'var(--ok)' }}>{t('job.done')}</strong>
                <span className="muted small" style={{ wordBreak: 'break-all' }}>
                  {t('job.output', { path: job.spec.output })}
                </span>
                <button onClick={() => void window.api.showItem(job.spec.output)}>{t('job.showResult')}</button>
              </>
            ) : job.status === 'cancelled' ? (
              <span className="muted">{t('job.cancelled')}</span>
            ) : (
              <>
                <strong style={{ color: 'var(--danger)' }}>{t('job.failed')}</strong>
                {job.error && <pre className="error-box">{job.error}</pre>}
                <button onClick={() => void window.api.exportReport()}>{t('settings.exportReport')}</button>
              </>
            )}
          </div>
        )}
        {error && <pre className="error-box">{error}</pre>}
        {!active && (
          <button className="primary" disabled={!regions.length} title={regions.length ? '' : t('job.needRegion')} onClick={() => void submit()}>
            {job && job.status !== 'done' ? t('common.retry') : t('job.process')}
          </button>
        )}
      </div>
    </>
  )
}
