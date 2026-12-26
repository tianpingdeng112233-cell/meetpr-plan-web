import { api } from './client'
import type { WarmupFamily, WarmupItem, WarmupTemplate } from './types'

const path = '/warmup-templates'
type Body = { name: string; families: WarmupFamily[]; content: { items: WarmupItem[] } }

export const warmupTemplates = {
  list: () => api.get<WarmupTemplate[]>(path),
  create: (id: string, body: Body) => api.post<WarmupTemplate>(path, { id, ...body }),
  update: (id: string, body: Body, version: string) =>
    api.put<WarmupTemplate>(`${path}/${id}`, { ...body, expected_updated_at: version }),
  remove: (id: string) => api.del<void>(`${path}/${id}`),
  restore: (id: string) => api.post<WarmupTemplate>(`${path}/${id}/restore`, {}),
  usage: (id: string) => api.get<{days: number}>(`${path}/${id}/usage`),
}
