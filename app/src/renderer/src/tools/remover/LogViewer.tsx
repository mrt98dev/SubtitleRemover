import { useEffect, useRef, useState } from 'react'
import { useLogs } from '../../logStore'

export function LogViewer() {
  const logs = useLogs((s) => s.logs)
  const bottomRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (open && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [logs, open])

  if (!open) {
    return (
      <button 
        style={{ position: 'fixed', bottom: '1rem', right: '1rem', zIndex: 9999, opacity: 0.7 }}
        onClick={() => setOpen(true)}
      >
        📝 Terminal Log
      </button>
    )
  }

  return (
    <div style={{
      position: 'fixed', bottom: 0, right: 0, width: '40%', height: '40%',
      backgroundColor: '#1e1e1e', color: '#0f0', fontFamily: 'monospace',
      zIndex: 9999, display: 'flex', flexDirection: 'column',
      borderTopLeftRadius: '8px', borderLeft: '1px solid #444', borderTop: '1px solid #444'
    }}>
      <div style={{ padding: '4px 8px', backgroundColor: '#333', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ color: '#fff' }}>Engine Terminal</strong>
        <button style={{ padding: '2px 8px', background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }} onClick={() => setOpen(false)}>✕</button>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px', fontSize: '11px', lineHeight: '1.4' }}>
        {logs.map((l, i) => (
          <div key={i} style={{ wordBreak: 'break-all' }}>{l}</div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
