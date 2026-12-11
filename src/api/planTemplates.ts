import { api } from './client'
import type { PlanTemplate, PlanTemplateSummary } from './types'

const path = '/coach/plan-templates'
type TemplateBody = Pick<PlanTemplate, 'name' | 'content'>

export const planTemplates = {
  list: () => api.get<PlanTemplateSummary[]>(path),
  get: (id: string) => api.get<PlanTemplate>(`${path}/${id}`),
  create: ({ name, content }: TemplateBody) => api.post<PlanTemplate>(path, { name, content }),
  update: (id: string, { name, content }: TemplateBody, version: string) =>
    api.put<PlanTemplate>(`${path}/${id}`, { name, content, expected_updated_at: version }),
  remove: (id: string) => api.del<void>(`${path}/${id}`),
}
