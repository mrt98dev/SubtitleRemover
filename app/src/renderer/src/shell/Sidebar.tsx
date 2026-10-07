import { useTranslation } from 'react-i18next'
import type { ToolDef } from '../tools/tools'

interface Props {
  tools: ToolDef[]
  active: string
  onSelect: (id: string) => void
}

export default function Sidebar({ tools, active, onSelect }: Props): React.JSX.Element {
  const { t } = useTranslation()
  const button = (tool: ToolDef): React.JSX.Element => (
    <button
      key={tool.id}
      className={`sidebar-btn${tool.id === active ? ' active' : ''}`}
      title={t(tool.labelKey)}
      aria-label={t(tool.labelKey)}
      aria-current={tool.id === active ? 'page' : undefined}
      onClick={() => onSelect(tool.id)}
    >
      <span aria-hidden>{tool.icon}</span>
    </button>
  )
  return (
    <nav className="sidebar">
      <div className="sidebar-group">{tools.filter((x) => x.position === 'top').map(button)}</div>
      <div className="sidebar-group">{tools.filter((x) => x.position === 'bottom').map(button)}</div>
    </nav>
  )
}
