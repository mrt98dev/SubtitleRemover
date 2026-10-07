import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Bbox, RegionKind } from '@shared/types'
import type { ApiClient } from '../../shared/apiClient'
import { clampBbox } from '../../shared/geometry'
import { selectedItem, useRemover } from './store'

export const KINDS_V1: RegionKind[] = ['subtitle', 'static_logo', 'moving_watermark']

export default function RegionsPanel({ api, disabled }: { api: ApiClient; disabled?: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const store = useRemover()
  const { addRegion, updateRegion, removeRegion } = store
  const item = selectedItem(store)
  const video = item?.info ?? null
  const regions = item?.regions ?? []
  const selectedId = store.selectedRegionId
  const select = store.selectRegion
  const selected = regions.find((r) => r.id === selectedId) ?? null
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  /** Chạy job detect toàn khung → đặt bbox = vùng phụ đề gợi ý. */
  const findSubtitle = async (): Promise<void> => {
    if (!selected || !video) return
    setBusy(true)
    setNote(null)
    try {
      const job = await api.detectSubtitles(video.path)
      const done = await waitJob(api, job.id)
      const sug = (done.result as { suggested: Bbox | null } | null)?.suggested ?? null
      if (sug) updateRegion(selected.id, { bbox: clampBbox(sug, video.width, video.height), mask: null })
      else setNote(t('regions.notFound'))
    } catch (e) {
      setNote((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const refine = async (): Promise<void> => {
    if (!selected || !video) return
    setBusy(true)
    setNote(null)
    try {
      const r = await api.refineLogo(video.path, selected.bbox, selected.time_range ?? null)
      if (r.mask) {
        updateRegion(selected.id, { mask: r.mask })
        setNote(t('regions.refined'))
      } else setNote(t('regions.refineFailed'))
    } catch (e) {
      setNote((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const track = async (): Promise<void> => {
    if (!selected || !video) return
    setBusy(true)
    setNote(null)
    try {
      const tStart = store.currentTime
      const job = await api.trackWatermark(video.path, selected.bbox, tStart)
      const done = await waitJob(api, job.id)
      const trackData = (done.result as any[]) ?? null
      if (trackData && trackData.length > 0) {
        updateRegion(selected.id, { track: trackData as any })
        setNote('Đã dò xong watermark')
      } else {
        setNote('Không dò được watermark')
      }
    } catch (e) {
      setNote((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const setBboxAt = (i: number, v: number): void => {
    if (!selected || !video || !Number.isFinite(v)) return
    const b = [...selected.bbox] as Bbox
    b[i] = v
    updateRegion(selected.id, { bbox: clampBbox(b, video.width, video.height), mask: null }) // đổi bbox → bỏ mask tinh chỉnh
  }

  return (
    <>
      <div className="pane-section">
        <div className="row between">
          <h3>{t('regions.title')}</h3>
        </div>
        <div className="row">
          <button disabled={disabled || !video} onClick={() => addRegion('subtitle')}>
            {t('regions.addSubtitle')}
          </button>
          <button disabled={disabled || !video} onClick={() => addRegion('static_logo')}>
            {t('regions.addLogo')}
          </button>
          <button disabled={disabled || !video} onClick={() => addRegion('moving_watermark')}>
            Watermark động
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
              onChange={(e) => {
                const kind = e.target.value as RegionKind
                updateRegion(selected.id, { kind, detect: kind === 'subtitle' ? 'auto' : 'fixed', mask: null })
              }}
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
          {selected.kind === 'subtitle' && (
            <>
              <label className="row">
                <input
                  type="checkbox"
                  checked={(selected.detect ?? 'fixed') === 'auto'}
                  disabled={disabled}
                  onChange={(e) => updateRegion(selected.id, { detect: e.target.checked ? 'auto' : 'fixed' })}
                />
                <span>{t('regions.autoDetect')}</span>
              </label>
              <button disabled={disabled || busy} onClick={() => void findSubtitle()}>
                {busy ? t('regions.finding') : t('regions.findSubtitle')}
              </button>
            </>
          )}
          {selected.kind === 'static_logo' && (
            <div className="row">
              <button disabled={disabled || busy} onClick={() => void refine()}>
                {busy ? t('regions.finding') : t('regions.refine')}
              </button>
              {selected.mask && (
                <button disabled={disabled} onClick={() => updateRegion(selected.id, { mask: null })}>
                  {t('regions.unrefine')}
                </button>
              )}
            </div>
          )}
          {selected.kind === 'moving_watermark' && (
            <div className="row">
              <button disabled={disabled || busy} onClick={() => void track()}>
                {busy ? 'Đang dò...' : 'Dò Watermark'}
              </button>
            </div>
          )}
          {note && <span className="muted small">{note}</span>}
        </div>
      )}
    </>
  )
}

/** Chờ một job tới trạng thái kết thúc (poll nhẹ; dùng cho detect — job ngắn). */
async function waitJob(api: ApiClient, id: string): Promise<import('@shared/types').Job> {
  for (;;) {
    const j = await api.getJob(id)
    if (j.status === 'done') return j
    if (j.status === 'failed' || j.status === 'cancelled') throw new Error(j.error ?? j.status)
    await new Promise((r) => setTimeout(r, 500))
  }
}
