import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDuration } from '@shared/format'
import type { PreviewResult } from '@shared/types'
import { useApp } from '../../appStore'
import MediaDropzone from '../../shared/MediaDropzone'
import { useEngine } from '../../shared/useEngine'
import Viewer from '../../shared/Viewer'
import JobPanel from './JobPanel'
import { buildSpec, isActive, isPending, uniqueOutputs } from './model'
import PreviewBar from './PreviewBar'
import QueuePanel from './QueuePanel'
import RegionsPanel from './RegionsPanel'
import { selectedItem, useRemover } from './store'
import Timeline from '../../shared/Timeline'

export default function RemoverTool(): React.JSX.Element | null {
  const { t } = useTranslation()
  const api = useEngine()
  const engineStatus = useApp((s) => s.engine.status)
  const settings = useApp((s) => s.settings)
  const s = useRemover()
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [brushMode, setBrushMode] = useState<'add' | 'erase' | null>(null)
  const item = selectedItem(s)
  const jobActive = isActive(item?.job ?? null)

  useEffect(() => {
    if (!api) return
    return api.subscribeJobs((e) => useRemover.getState().applyJobEvent(e))
  }, [api])

  // Engine chết giữa chừng → job đang chạy coi như lỗi (spec mục 5), người dùng bấm Thử lại.
  useEffect(() => {
    if (engineStatus !== 'ready') useRemover.getState().failActiveJobs(t('engine.crashed'))
  }, [engineStatus, t])

  // Đổi video / preview thì dừng phát.
  useEffect(() => setPlaying(false), [s.selectedItemId, s.preview?.itemId])

  const addVideos = async (paths: string[]): Promise<void> => {
    if (!api || !paths.length) return
    setError(null)
    const added = useRemover.getState().addFiles(paths)
    for (const it of added) {
      try {
        useRemover.getState().setItemInfo(it.id, await api.probe(it.path))
      } catch (e) {
        useRemover.getState().setItemInfo(it.id, null, (e as Error).message)
        continue
      }
      try {
        const p = await api.proxy(it.path)
        if (p.result) useRemover.getState().setProxy(it.id, p.result.path)
        else if (p.job) useRemover.getState().setProxy(it.id, null, p.job.id)
      } catch {
        // proxy lỗi → vẫn dùng ảnh frame
      }
    }
  }

  const processAll = async (): Promise<void> => {
    if (!api || !settings) return
    setError(null)
    const pending = useRemover.getState().items.filter(isPending)
    const specs = uniqueOutputs(pending.map((it) => buildSpec(it, settings)))
    for (const [i, it] of pending.entries()) {
      try {
        useRemover.getState().setItemJob(it.id, await api.submitRemove(specs[i]))
      } catch (e) {
        setError((e as Error).message)
      }
    }
  }

  const labels = useMemo(
    () => Object.fromEntries((item?.regions ?? []).map((r, i) => [r.id, `${t(`regions.kinds.${r.kind}`)} ${i + 1}`])),
    [item?.regions, t]
  )

  if (!api) return null
  if (!s.items.length) {
    return (
      <div className="center-pane" style={{ height: '100%' }}>
        <MediaDropzone onFiles={(p) => void addVideos(p)} error={error} />
      </div>
    )
  }

  const v = item?.info ?? null
  const step = 1 / (v?.fps || 25)
  const pv = s.preview && item && s.preview.itemId === item.id && s.preview.job.status === 'done' ? s.preview : null
  const pvResult = pv ? (pv.job.result as PreviewResult) : null
  const videoUrl = pvResult ? api.fileUrl(pvResult.before) : item?.proxy ? api.fileUrl(item.proxy) : null
  const compareVideoUrl = pvResult ? api.fileUrl(pvResult.after) : null
  const compareLayout = pv ? pv.layout : null

  return (
    <div className="remover">
      <QueuePanel onAdd={(p) => void addVideos(p)} onProcessAll={() => void processAll()} />
      <div className="center-pane">
        {item?.error && <div className="error-box">{item.error}</div>}
        {!v && !item?.error && <div className="center-screen muted">{t('remover.probing')}</div>}
        {v && item && (
          <>
            <div className="row between">
              <div className="grow" style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                <strong title={v.path}>{item.name}</strong>{' '}
                <span className="muted small">
                  {t('remover.videoInfo', { w: v.width, h: v.height, fps: v.fps.toFixed(2), duration: formatDuration(v.duration), codec: v.codec })}
                </span>
              </div>
            </div>
            <Viewer
              api={api}
              video={v}
              time={s.currentTime}
              regions={item.regions}
              selectedId={s.selectedRegionId}
              labels={labels}
              readOnly={jobActive || !!pv}
              videoUrl={videoUrl}
              compareVideoUrl={compareVideoUrl}
              compareLayout={compareLayout}
              playing={!!pv || playing}
              loop={!!pv}
              hideRegions={pv?.mode === 'after'}
              onPlayTime={pv ? undefined : s.setTime}
              onEnded={() => setPlaying(false)}
              onSelect={s.selectRegion}
              onChange={(id, bbox) => s.updateRegion(id, { bbox, mask: null })}
              onCreate={(bbox) => s.addRegion(item.regions.find((r) => r.id === s.selectedRegionId)?.kind ?? 'subtitle', bbox)}
              onDelete={(id) => s.removeRegion(id)}
              brushMode={brushMode}
            />
            {!pv && (
              <div className="row between">
                <div className="row">
                  <button className={brushMode === 'add' ? 'primary' : ''} onClick={() => setBrushMode(m => m === 'add' ? null : 'add')}>
                    🖌 Thêm Mask
                  </button>
                  <button className={brushMode === 'erase' ? 'primary' : ''} onClick={() => setBrushMode(m => m === 'erase' ? null : 'erase')}>
                    🧽 Xoá Mask
                  </button>
                </div>
              </div>
            )}
            {!pv && (
              <Timeline 
                api={api}
                video={v}
                time={s.currentTime}
                regions={item.regions}
                selectedId={s.selectedRegionId}
                onPlayTime={(t) => { setPlaying(false); s.setTime(t); }}
                onChangeRegionTimeRange={(id, range) => s.updateRegion(id, { time_range: range })}
              />
            )}
            <PreviewBar api={api} playing={playing} onTogglePlay={() => setPlaying((p) => !p)} />
            <p className="muted small">{t('remover.drawHint')}</p>
            {error && <div className="error-box">{error}</div>}
          </>
        )}
      </div>
      <aside className="pane right">
        <RegionsPanel api={api} disabled={jobActive || !!pv} />
        <JobPanel api={api} />
      </aside>
    </div>
  )
}
