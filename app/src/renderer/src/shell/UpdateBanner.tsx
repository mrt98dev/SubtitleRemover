import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { UpdateStatus } from '@shared/types'

/** Banner "Khởi động lại để cập nhật" khi bản mới đã tải xong. */
export default function UpdateBanner(): React.JSX.Element | null {
  const { t } = useTranslation()
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' })
  const [dismissed, setDismissed] = useState(false)
  useEffect(() => {
    void window.api.getUpdateStatus().then(setStatus)
    return window.api.onUpdateStatus(setStatus)
  }, [])
  if (dismissed || (status.state !== 'downloaded' && status.state !== 'available')) return null
  return (
    <div className="update-banner">
      <span className="grow">{status.state === 'downloaded' ? t('update.ready', { version: status.version }) : t('update.downloading', { version: status.version })}</span>
      {status.state === 'downloaded' && (
        <button className="primary" onClick={() => void window.api.installUpdate()}>
          {t('update.restart')}
        </button>
      )}
      <button className="link" onClick={() => setDismissed(true)} aria-label={t('common.close')}>
        ✕
      </button>
    </div>
  )
}
