import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from './appStore'
import SetupScreen from './setup/SetupScreen'
import Shell from './shell/Shell'

import { LogViewer } from './tools/remover/LogViewer'

export default function App(): React.JSX.Element {
  const { t } = useTranslation()
  const { settings, runtime, init, setEngine } = useApp()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    init().catch((e: Error) => setError(e.message))
    return window.api.onEngineStatus(setEngine)
  }, [init, setEngine])

  if (error) return <div className="center-screen"><pre className="error-box">{error}</pre></div>
  if (!settings || !runtime) return <div className="center-screen muted">{t('common.loading')}</div>
  if (!runtime.ready) return <SetupScreen />
  return (
    <>
      <Shell />
      <LogViewer />
    </>
  )
}
