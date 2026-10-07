import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDuration } from '@shared/format'
import { useApp } from '../../appStore'
import MediaDropzone from '../../shared/MediaDropzone'
import { useEngine } from '../../shared/useEngine'
import Viewer from '../../shared/Viewer'
import JobPanel from './JobPanel'
import { isActive } from './model'
import RegionsPanel from './RegionsPanel'
import { useRemover } from './store'

export default function RemoverTool(): React.JSX.Element | null {
  const { t } = useTranslation()
  const api = useEngine()
  const engineStatus = useApp((s) => s.engine.status)
  const s = useRemover()
  const [probing, setProbing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const jobActive = isActive(s.job)

  useEffect(() => {
    if (!api) return
    return api.subscribeJobs((e) => useRemover.getState().applyJobEvent(e))
  }, [api])

  // Engine chết giữa chừng → job đang chạy coi như lỗi (spec mục 5), người dùng bấm Thử lại.
  useEffect(() => {
    const job = useRemover.getState().job
    if (engineStatus !== 'ready' && isActive(job)) useRemover.getState().setJob({ ...job!, status: 'failed', error: t('engine.crashed') })
  }, [engineStatus, t])

  const openVideo = async (paths: string[]): Promise<void> => {
    if (!api || !paths.length) return
    setProbing(true)
    setError(null)
    try {
      s.setVideo(await api.probe(paths[0]))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setProbing(false)
    }
  }

  const labels = useMemo(
    () => Object.fromEntries(s.regions.map((r, i) => [r.id, `${t(`regions.kinds.${r.kind}`)} ${i + 1}`])),
    [s.regions, t]
  )

  if (!api) return null
  if (!s.video) {
    return (
      <div className="center-pane" style={{ height: '100%' }}>
        {probing ? <div className="center-screen muted">{t('remover.probing')}</div> : <MediaDropzone onFiles={(p) => void openVideo(p)} multiple={false} error={error} />}
      </div>
    )
  }

  const v = s.video
  const step = 1 / (v.fps || 25)
  return (
    <div className="remover single">
      <div className="center-pane">
        <div className="row between">
          <div className="grow" style={{ overflow: 'hidden' }}>
            <strong title={v.path}>{v.path.split(/[\\/]/).pop()}</strong>{' '}
            <span className="muted small">
              {t('remover.videoInfo', { w: v.width, h: v.height, fps: v.fps.toFixed(2), duration: formatDuration(v.duration), codec: v.codec })}
            </span>
          </div>
          {!jobActive && <MediaDropzone compact onFiles={(p) => void openVideo(p)} multiple={false} />}
        </div>
        <Viewer
          api={api}
          video={v}
          time={s.currentTime}
          regions={s.regions}
          selectedId={s.selectedId}
          labels={labels}
          readOnly={jobActive}
          onSelect={s.select}
          onChange={(id, bbox) => s.updateRegion(id, { bbox })}
          onCreate={(bbox) => s.addRegion(s.regions.find((r) => r.id === s.selectedId)?.kind ?? 'subtitle', bbox)}
        />
        <div className="viewer-controls">
          <span className="muted small mono">{formatDuration(s.currentTime)}</span>
          <input
            type="range"
            aria-label={t('remover.time')}
            min={0}
            max={Math.max(0, v.duration - step)}
            step={step}
            value={s.currentTime}
            onChange={(e) => s.setTime(Number(e.target.value))}
          />
          <span className="muted small mono">{formatDuration(v.duration)}</span>
        </div>
        <p className="muted small">{t('remover.drawHint')}</p>
      </div>
      <aside className="pane right">
        <RegionsPanel disabled={jobActive} />
        <JobPanel api={api} />
      </aside>
    </div>
  )
}
