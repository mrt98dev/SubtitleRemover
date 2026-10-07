import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isVideoPath } from '../../shared/MediaDropzone'
import MediaDropzone from '../../shared/MediaDropzone'
import { isActive, isPending, type QueueItem } from './model'
import { useRemover } from './store'

function StatusBadge({ item }: { item: QueueItem }): React.JSX.Element {
  const { t } = useTranslation()
  if (item.error) return <span className="badge warn">{t('common.error')}</span>
  if (!item.info) return <span className="badge">…</span>
  const j = item.job
  if (!j) return <span className="badge">{t('queue.regions', { count: item.regions.length })}</span>
  if (j.status === 'running') return <span className="badge">{Math.round(j.progress * 100)}%</span>
  return <span className={`badge ${j.status === 'done' ? 'ok' : j.status === 'failed' ? 'warn' : ''}`}>{t(`queue.status.${j.status}`)}</span>
}

export default function QueuePanel({ onAdd, onProcessAll }: { onAdd: (paths: string[]) => void; onProcessAll: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { items, selectedItemId, selectItem, removeItem, applyRegionsToAll } = useRemover()
  const [over, setOver] = useState(false)
  const selected = items.find((i) => i.id === selectedItemId)
  const pending = items.filter(isPending).length

  return (
    <aside
      className={`pane left${over ? ' over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        onAdd(Array.from(e.dataTransfer.files).map((f) => window.api.getPathForFile(f)).filter(isVideoPath))
      }}
    >
      <div className="pane-section row between">
        <h3 style={{ margin: 0 }}>{t('queue.title')}</h3>
        <MediaDropzone compact label={t('queue.add')} onFiles={onAdd} />
      </div>
      <div className="pane-section grow" style={{ overflow: 'auto' }}>
        {items.map((it) => (
          <div key={it.id} className={`queue-item${it.id === selectedItemId ? ' selected' : ''}`} onClick={() => selectItem(it.id)} title={it.path}>
            <span className="grow name">{it.name}</span>
            <StatusBadge item={it} />
            {!isActive(it.job) && (
              <button
                className="link danger"
                aria-label={t('common.delete')}
                onClick={(e) => {
                  e.stopPropagation()
                  removeItem(it.id)
                }}
              >
                ✕
              </button>
            )}
          </div>
        ))}
        {items.length > 0 && items.some((i) => i.job?.status === 'running') && (
          <div className="progress" style={{ marginTop: 8 }}>
            <div style={{ width: `${Math.round((items.reduce((s, i) => s + (i.job ? i.job.progress : 0), 0) / items.filter((i) => i.job).length) * 100)}%` }} />
          </div>
        )}
      </div>
      <div className="pane-section stack">
        <button disabled={!selected?.regions.length || items.length < 2} onClick={applyRegionsToAll} title={t('queue.applyHint')}>
          {t('queue.applyAll')}
        </button>
        <button className="primary" disabled={!pending} onClick={onProcessAll}>
          {t('queue.processAll', { count: pending })}
        </button>
      </div>
    </aside>
  )
}
