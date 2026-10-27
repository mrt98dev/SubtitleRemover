import { useEditorStore } from '../store/editorStore'

export default function Library(): React.JSX.Element {
  const { assets, tracks, addAsset, addTrack, addClipToTrack } = useEditorStore()

  const handleAddDemoAsset = () => {
    const id = crypto.randomUUID()
    // For MVP, we can just use a generic local file or ask the user to pick one.
    // Assuming a test video is provided or they can just pick.
    const fileInput = document.createElement('input')
    fileInput.type = 'file'
    fileInput.accept = 'video/*'
    fileInput.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]
      if (!file) return
      
      const url = URL.createObjectURL(file)
      // Create a temporary video element to get duration
      const v = document.createElement('video')
      v.src = url
      v.onloadedmetadata = () => {
        addAsset({
          id,
          name: file.name,
          type: 'video',
          url,
          duration: v.duration
        })
      }
    }
    fileInput.click()
  }

  const handleAddToTimeline = (assetId: string) => {
    let videoTrack = tracks.find(t => t.type === 'video')
    if (!videoTrack) {
      addTrack('video', 'V1')
      // Hack: wait for state to update
      setTimeout(() => {
        const { tracks: newTracks } = useEditorStore.getState()
        const vt = newTracks.find(t => t.type === 'video')
        if (vt) addClipToTrack(vt.id, assetId, 0) // simplify: just add at 0
      }, 50)
    } else {
      // add at end of track
      const lastClip = videoTrack.clips[videoTrack.clips.length - 1]
      const start = lastClip ? lastClip.end : 0
      addClipToTrack(videoTrack.id, assetId, start)
    }
  }

  return (
    <div style={{ width: '250px', background: 'var(--bg-3)', borderRight: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '12px', borderBottom: '1px solid var(--border)' }}>
        <h4>Media Library</h4>
        <button 
          onClick={handleAddDemoAsset}
          style={{ marginTop: '8px', padding: '6px 12px', background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', width: '100%' }}
        >
          Import Video
        </button>
      </div>
      
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {assets.map(asset => (
          <div key={asset.id} style={{ background: 'var(--bg)', padding: '8px', borderRadius: '4px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '12px', wordBreak: 'break-all' }}>{asset.name}</div>
            <div style={{ fontSize: '10px', color: 'var(--muted)' }}>{asset.duration.toFixed(1)}s</div>
            <button 
              onClick={() => handleAddToTimeline(asset.id)}
              style={{ padding: '4px 8px', background: 'var(--bg-2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '4px', cursor: 'pointer', fontSize: '11px' }}
            >
              + Add to Timeline
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
