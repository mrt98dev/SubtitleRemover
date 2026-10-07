import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppInfo, DevicePref, EngineSystemInfo, Encoder, Language } from '@shared/types'
import { useApp } from '../../appStore'
import { useEngine } from '../../shared/useEngine'

const ENCODERS: Encoder[] = ['auto', 'libx264', 'h264_videotoolbox', 'h264_nvenc']
const DEVICES: DevicePref[] = ['auto', 'gpu', 'cpu']
const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'vi', label: 'Tiếng Việt' },
  { id: 'en', label: 'English' },
  { id: 'zh', label: '中文' }
]

export default function SettingsTool(): React.JSX.Element {
  const { t } = useTranslation()
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.updateSettings)
  const engine = useApp((s) => s.engine)
  const api = useEngine()
  const [info, setInfo] = useState<EngineSystemInfo | null>(null)
  const [app, setApp] = useState<AppInfo | null>(null)
  const [template, setTemplate] = useState(settings.nameTemplate)

  useEffect(() => {
    void window.api.appInfo().then(setApp)
  }, [])
  useEffect(() => {
    if (!api) return setInfo(null)
    api.info().then(setInfo, () => setInfo(null))
  }, [api])

  const encoders = ENCODERS.filter((e) => (app?.platform === 'darwin' ? e !== 'h264_nvenc' : e !== 'h264_videotoolbox'))

  return (
    <div className="settings">
      <h2>{t('settings.title')}</h2>
      <div className="card">
        <label>
          <span>{t('settings.outputDir')}</span>
          <div className="row">
            <input type="text" className="grow" readOnly value={settings.outputDir ?? t('settings.sameAsSource')} />
            <button
              onClick={async () => {
                const dir = await window.api.chooseDir()
                if (dir) await update({ outputDir: dir })
              }}
            >
              {t('common.browse')}
            </button>
            {settings.outputDir && <button onClick={() => void update({ outputDir: null })}>{t('common.reset')}</button>}
          </div>
        </label>
        <label>
          <span>{t('settings.nameTemplate')}</span>
          <input
            type="text"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            onBlur={() => void update({ nameTemplate: template }).then(() => setTemplate(useApp.getState().settings!.nameTemplate))}
          />
          <span className="muted small">{t('settings.nameTemplateHint')}</span>
        </label>
        <label>
          <span>{t('settings.encoder')}</span>
          <select value={settings.encoder} onChange={(e) => void update({ encoder: e.target.value as Encoder })}>
            {encoders.map((e) => (
              <option key={e} value={e}>
                {t(`settings.encoders.${e}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('settings.device')}</span>
          <select value={settings.device} onChange={(e) => void update({ device: e.target.value as DevicePref })}>
            {DEVICES.map((d) => (
              <option key={d} value={d}>
                {t(`settings.devices.${d}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('settings.language')}</span>
          <select value={settings.language} onChange={(e) => void update({ language: e.target.value as Language })}>
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <input type="checkbox" checked={settings.autoUpdate} onChange={(e) => void update({ autoUpdate: e.target.checked })} />
          <span>{t('settings.autoUpdate')}</span>
          <button type="button" onClick={() => void window.api.checkForUpdates()}>
            {t('settings.checkUpdate')}
          </button>
        </label>
      </div>

      <div className="card">
        <h3>Mô hình nâng cao</h3>
        <div className="row between">
          <span>ProPainter (Chất lượng cao)</span>
          <button onClick={() => void window.api.installRuntime({ pack: null, models: ['propainter'] })}>
            Tải xuống
          </button>
        </div>
      </div>

      <div className="card">
        <h3>{t('settings.engine')}</h3>
        <div className="kv">
          <span>Status</span>
          <span>{engine.status}</span>
          <span>{t('settings.engineVersion')}</span>
          <span>{info?.version ?? '–'}</span>
          <span>{t('settings.engineDevice')}</span>
          <span>{info ? `${info.device.name} (${info.device.kind})` : '–'}</span>
          <span>{t('settings.ffmpeg')}</span>
          <span className="mono small" style={{ wordBreak: 'break-all' }}>
            {info?.ffmpeg ?? '–'}
          </span>
          <span>App</span>
          <span>{app ? `${app.version} · ${app.platform}-${app.arch}` : '–'}</span>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button onClick={() => void window.api.restartEngine()}>{t('settings.restartEngine')}</button>
          {app && <button onClick={() => void window.api.openPath(app.logsDir)}>{t('settings.logs')}</button>}
          <button onClick={() => void window.api.exportReport()}>{t('settings.exportReport')}</button>
        </div>
      </div>
    </div>
  )
}
