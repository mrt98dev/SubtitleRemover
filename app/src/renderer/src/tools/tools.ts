import type { ComponentType } from 'react'
import RemoverTool from './remover/RemoverTool'
import SettingsTool from './settings/SettingsTool'
import EditorTool from './editor/EditorTool'

export interface ToolDef {
  id: string
  icon: string
  labelKey: string // khoá i18n
  component: ComponentType
  position: 'top' | 'bottom'
  needsEngine: boolean // true → chỉ hiển thị khi engine sẵn sàng
}

/** Danh sách tĩnh các công cụ trong sidebar. Thêm công cụ mới: tạo `tools/<tên>/` và thêm một dòng ở đây. */
export const TOOLS: ToolDef[] = [
  { id: 'editor', icon: '🎬', labelKey: 'Editor', component: EditorTool, position: 'top', needsEngine: false },
  { id: 'remover', icon: '🧹', labelKey: 'tools.remover', component: RemoverTool, position: 'top', needsEngine: true },
  { id: 'settings', icon: '⚙️', labelKey: 'tools.settings', component: SettingsTool, position: 'bottom', needsEngine: false }
]
