import { useTranslation } from 'react-i18next'
import type { Bbox, RegionKind } from '@shared/types'
import { clampBbox } from '../../shared/geometry'
import { useRemover } from './store'

export const KINDS_V1: RegionKind[] = ['subtitle', 'static_logo']

export default function RegionsPanel({ disabled }: { disabled?: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const { video, regions, selectedId, addRegion, updateRegion, removeRegion, select } = useRemover()
  const selected = regions.find((r) => r.id === selectedId) ?? null

  const setBboxAt = (i: number, v: number): void => {
    if (!selected || !video || !Number.isFinite(v)) return
    const b = [...selected.bbox] as Bbox
    b[i] = v
    updateRegion(selected.id, { bbox: clampBbox(b, video.width, video.height) })
  }

  return (
    <>
      <div className="pane-section">
        <div className="row between">
          <h3>{t('regions.title')}</h3>
        </div>
        <div className="row">
          <button disabled={disabled} onClick={() => addRegion('subtitle')}>
            {t('regions.addSubtitle')}
          </button>
          <button disabled={disabled} onClick={() => addRegion('static_logo')}>
            {t('regions.addLogo')}
          </button>
        </div>
        <div className="stack" style={{ marginTop: 8, gap: 2 }}>
          {regions.length === 0 && <p className="muted small">{t('regions.empty')}</p>}
          {regions.map((r, i) => (
            <div key={r.id} className={`region-item${r.id === selectedId ? ' selected' : ''}`} onClick={() => select(r.id)}>
              <span className={`dot ${r.kind}`} />
              <span className="grow">
                {t(`regions.kinds.${r.kind}`)} {i + 1}
              </span>
              <button
                className="link danger"
                disabled={disabled}
                aria-label={t('common.delete')}
                onClick={(e) => {
                  e.stopPropagation()
                  removeRegion(r.id)
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      </div>
      {selected && (
        <div className="pane-section stack">
          <h3>{t('regions.properties')}</h3>
          <label>
            <span className="muted small">{t('regions.kind')}</span>
            <select
              value={selected.kind}
              disabled={disabled}
              onChange={(e) => updateRegion(selected.id, { kind: e.target.value as RegionKind })}
            >
              {KINDS_V1.map((k) => (
                <option key={k} value={k}>
                  {t(`regions.kinds.${k}`)}
                </option>
              ))}
            </select>
          </label>
          <div>
            <span className="muted small">{t('regions.position')}</span>
            <div className="bbox-inputs">
              {selected.bbox.map((v, i) => (
                <input key={i} type="number" value={v} disabled={disabled} onChange={(e) => setBboxAt(i, Number(e.target.value))} />
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
