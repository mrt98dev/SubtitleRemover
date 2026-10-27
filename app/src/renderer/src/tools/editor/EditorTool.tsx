import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Player from './components/Player'
import Timeline from './components/Timeline'
import Library from './components/Library'
import Inspector from './components/Inspector'
import { useEditorStore } from './store/editorStore'
import { useEngine } from '../../shared/useEngine'

export default function EditorTool(): React.JSX.Element {
  const { tracks, addTrack } = useEditorStore()
  const api = useEngine()
  const [exporting, setExporting] = useState(false)

  // Khởi tạo track mặc định nếu trống
  useEffect(() => {
    if (tracks.length === 0) {
      addTrack('video', 'Video 1')
      addTrack('audio', 'Audio 1')
      addTrack('text', 'Text 1')
    }
  }, [tracks.length, addTrack])

  const handleExport = async () => {
    if (!api) return alert('Engine is not ready!')
    const state = useEditorStore.getState()
    const projectJson = {
      assets: state.assets,
      tracks: state.tracks,
      duration: state.duration
    }
    console.log('Exporting Project JSON:', projectJson)
    try {
      setExporting(true)
      const res = await api.renderEditor(projectJson)
      alert(`Export successful! Saved to: ${res.output}`)
    } catch (e: any) {
      alert(`Export failed: ${e.message}`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Top Header */}
      <div style={{ height: '48px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px' }}>
        <h3 style={{ margin: 0 }}>Video Editor</h3>
        <button 
          onClick={handleExport}
          disabled={exporting}
          style={{ padding: '6px 16px', background: exporting ? 'var(--muted)' : 'var(--ok)', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
        >
          {exporting ? 'Exporting...' : 'Export'}
        </button>
      </div>

      {/* Main Workspace */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Left: Library */}
        <Library />

        {/* Center: Player */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative' }}>
          <Player />
        </div>

        {/* Right: Inspector */}
        <Inspector />
      </div>

      {/* Bottom: Timeline */}
      <Timeline />
    </div>
  )
}
