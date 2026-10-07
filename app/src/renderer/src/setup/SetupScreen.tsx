import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatBytes, formatDuration, formatSpeed } from '@shared/format'
import type { AppInfo, PackId, SetupProgress } from '@shared/types'
import { useApp } from '../appStore'

export default function SetupScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const runtime = useApp((s) => s.runtime)!
  const refreshRuntime = useApp((s) => s.refreshRuntime)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [pack, setPack] = useState<PackId | null>(runtime.pack)
  const [progress, setProgress] = useState<SetupProgress | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.api.appInfo().then(setInfo)
    return window.api.onSetupProgress(setProgress)
  }, [])

  const start = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.api.installRuntime({ pack, models: runtime.requiredModels })
      await refreshRuntime()
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      await refreshRuntime()
    } finally {
      setBusy(false)
    }
  }

  const noPack = runtime.runtime === 'missing' && runtime.availablePacks.length === 0
  const pct = progress && progress.overallTotal ? Math.round((progress.overallReceived / progress.overallTotal) * 100) : 0
  const eta =
    progress && progress.bytesPerSecond > 0 ? (progress.overallTotal - progress.overallReceived) / progress.bytesPerSecond : null

  return (
    <div className="center-screen">
      <div className="card setup stack">
        <h2>{t('setup.title')}</h2>
        <p className="muted">{t('setup.intro')}</p>

        <div>
          <h3>{t('setup.hardware')}</h3>
          <table>
            <tbody>
              <tr>
                <td className="muted">OS</td>
                <td>{info ? `${info.platform} ${info.arch}` : '…'}</td>
              </tr>
              <tr>
                <td className="muted">{t('setup.gpu')}</td>
                <td>{info?.gpus.join(', ') || '–'}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div>
          <h3>{t('setup.pack')}</h3>
          {runtime.runtime === 'dev' ? (
            <p className="muted">{t('setup.devRuntime')}</p>
          ) : noPack ? (
            <p className="error-box">{t('setup.noPack')}</p>
          ) : (
            runtime.availablePacks.map((p) => (
              <label key={p} className="pack-option">
                <input type="radio" name="pack" checked={pack === p} disabled={busy} onChange={() => setPack(p)} />
                <span>
                  {t(`setup.packs.${p}`)}
                  {p === runtime.recommendedPack && <span className="badge ok"> {t('setup.recommended')}</span>}
                </span>
              </label>
            ))
          )}
        </div>

        <div>
          <h3>{t('setup.models')}</h3>
          {runtime.requiredModels.map((m) => (
            <div key={m} className="row between">
              <span className="mono">{m}</span>
              <span className={`badge ${runtime.models[m] ? 'ok' : 'warn'}`}>{t(runtime.models[m] ? 'setup.present' : 'setup.missing')}</span>
            </div>
          ))}
        </div>

        {busy && progress && (
          <div className="stack">
            <div className="row between small">
              <span>
                {progress.phase === 'extract' ? t('setup.extracting', { file: progress.file }) : t('setup.downloading', { file: progress.file })}
              </span>
              <span>
                {formatBytes(progress.overallReceived)} / {formatBytes(progress.overallTotal)} ({pct}%)
              </span>
            </div>
            <div className="progress">
              <div style={{ width: `${pct}%` }} />
            </div>
            {progress.phase === 'download' && (
              <span className="muted small">{t('setup.speed', { speed: formatSpeed(progress.bytesPerSecond), eta: formatDuration(eta) })}</span>
            )}
          </div>
        )}

        {error && (
          <div className="stack">
            <strong>{error === 'Đã huỷ' ? t('setup.cancelled') : t('setup.failed')}</strong>
            {error !== 'Đã huỷ' && <pre className="error-box">{error}</pre>}
            <span className="muted small">{t('setup.resumeHint')}</span>
          </div>
        )}

        <div className="row between">
          <span className="muted">{t('setup.downloadSize', { size: formatBytes(runtime.downloadSize) })}</span>
          <div className="row">
            {busy ? (
              <button onClick={() => void window.api.cancelInstall()}>{t('common.cancel')}</button>
            ) : (
              <button className="primary" disabled={noPack} onClick={() => void start()}>
                {error ? t('common.retry') : t('setup.download')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
