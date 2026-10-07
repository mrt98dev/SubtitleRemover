import { useState } from 'react'
import { TOOLS } from '../tools/tools'
import EngineGate from './EngineGate'
import Sidebar from './Sidebar'
import UpdateBanner from './UpdateBanner'

export default function Shell(): React.JSX.Element {
  const [active, setActive] = useState(TOOLS[0].id)
  return (
    <div className="shell">
      <Sidebar tools={TOOLS} active={active} onSelect={setActive} />
      <main className="tool-area">
        <UpdateBanner />
        {TOOLS.map((tool) => {
          // Giữ trạng thái công cụ khi chuyển tab: chỉ ẩn, không unmount.
          const C = tool.component
          return (
            <section key={tool.id} className="tool" hidden={tool.id !== active}>
              {tool.needsEngine ? (
                <EngineGate>
                  <C />
                </EngineGate>
              ) : (
                <C />
              )}
            </section>
          )
        })}
      </main>
    </div>
  )
}
