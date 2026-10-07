import { useMemo } from 'react'
import { useApp } from '../appStore'
import { createApiClient, type ApiClient } from './apiClient'

/** ApiClient cho engine hiện tại; null khi engine chưa sẵn sàng. Đổi port/token (restart) → client mới. */
export function useEngine(): ApiClient | null {
  const port = useApp((s) => s.engine.port)
  const token = useApp((s) => s.engine.token)
  const ready = useApp((s) => s.engine.status === 'ready')
  return useMemo(() => (ready && port && token ? createApiClient({ port, token }) : null), [ready, port, token])
}
