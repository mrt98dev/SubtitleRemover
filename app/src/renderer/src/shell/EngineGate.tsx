import { useTranslation } from 'react-i18next'
import { useApp } from '../appStore'

/** Chỉ render children khi engine sẵn sàng; nếu không, hiển thị trạng thái khởi động/lỗi. */
export default function EngineGate({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { t } = useTranslation()
  const engine = useApp((s) => s.engine)
  if (engine.status === 'ready') return <>{children}</>
  const failed = engine.status === 'failed' || (engine.status === 'stopped' && engine.error)
  return (
    <div className="center-screen">
      {failed ? (
        <div className="card narrow">
          <h2>{t('engine.failed')}</h2>
          {engine.error && <pre className="error-box">{engine.error}</pre>}
          <div className="row">
            <button className="primary" onClick={() => void window.api.restartEngine()}>
              {t('common.retry')}
            </button>
            <button onClick={async () => void window.api.openPath((await window.api.appInfo()).logsDir)}>{t('engine.openLogs')}</button>
            <button onClick={() => void window.api.exportReport()}>{t('settings.exportReport')}</button>
          </div>
        </div>
      ) : (
        <div className="card narrow center">
          <div className="spinner" aria-hidden />
          <h3>{t(engine.status === 'crashed' ? 'engine.crashed' : engine.status === 'stopped' ? 'engine.stopped' : 'engine.starting')}</h3>
          <p className="muted">{t('engine.startingHint')}</p>
        </div>
      )}
    </div>
  )
}
