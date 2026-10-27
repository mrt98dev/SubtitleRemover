import { useEditorStore } from '../store/editorStore'

export default function Inspector(): React.JSX.Element | null {
  const { tracks, selectedClipId, updateClip } = useEditorStore()

  if (!selectedClipId) return null

  let selectedClip: any = null
  let selectedTrack: any = null

  for (const track of tracks) {
    const clip = track.clips.find(c => c.id === selectedClipId)
    if (clip) {
      selectedClip = clip
      selectedTrack = track
      break
    }
  }

  if (!selectedClip) return null

  return (
    <div style={{ width: '250px', background: 'var(--bg-3)', borderLeft: '1px solid var(--border)', padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h4>Properties</h4>
      
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <label style={{ fontSize: '12px', color: 'var(--muted)' }}>Volume: {selectedClip.volume}</label>
        <input 
          type="range" 
          min="0" max="2" step="0.1" 
          value={selectedClip.volume}
          onChange={(e) => updateClip(selectedTrack.id, selectedClip.id, { volume: parseFloat(e.target.value) })}
        />
      </div>

      {selectedTrack.type === 'text' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label style={{ fontSize: '12px', color: 'var(--muted)' }}>Text Content</label>
          <textarea 
            rows={3}
            value={selectedClip.text}
            onChange={(e) => updateClip(selectedTrack.id, selectedClip.id, { text: e.target.value })}
            style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '4px', padding: '4px' }}
          />
        </div>
      )}

      {selectedTrack.type === 'video' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label style={{ fontSize: '12px', color: 'var(--muted)' }}>AI Effect</label>
          <select 
            value={selectedClip.effect}
            onChange={(e) => updateClip(selectedTrack.id, selectedClip.id, { effect: e.target.value })}
            style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '4px', padding: '4px' }}
          >
            <option value="none">None</option>
            <option value="remove_bg">Remove Background</option>
            <option value="remove_subtitles">Remove Subtitles</option>
          </select>
        </div>
      )}
    </div>
  )
}
