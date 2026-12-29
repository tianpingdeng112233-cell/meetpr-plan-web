import { api } from './client'
import type { ImportStatus, ImportOutline } from './planImports'
import type { BatchPlanDayBody, PlanResponse } from './types'
import type { DraftMirrorContent } from '../features/plan-editor/draftMirror'
import type { ImportSheet } from '../features/plan-editor/import/sheets'

export interface ImportItem {
  id: string
  client_key: string
  student_label: string
  trainee_id: string | null
  plan_id: string | null
  name: string
  start_date: string
  plan_weeks: number
  date_estimated: boolean
  content_hash: string
  ended: boolean
  created_at: string
  assigned_at: string | null
}
interface Content {
  upsert_days: BatchPlanDayBody[]
}
interface Review {
  version: number
  content_hash: string
  content: DraftMirrorContent
}
export type ImportBody = Omit<ImportItem, 'id' | 'plan_id' | 'created_at' | 'assigned_at' | 'ended'> & {
  content: Content
  review: Review | null
}
const path = '/coach/plan-imports'
export const batchStatus = () => api.get<ImportStatus>(path + '/status', { retryRateLimit: false })
export const batchOutline = (sheets: ImportSheet[], trainee_id: string | null) =>
  api.post<ImportOutline>(
    path,
    {
      mode: 'batch',
      source: 'file',
      ...(trainee_id && { trainee_id }),
      sheets: sheets.map(({ name, cells }) => ({ name, cells })),
    },
    { retryRateLimit: false },
  )
export const listItems = async () => (await api.get<{ items: ImportItem[] }>(path + '/items')).items
export const postItem = (body: ImportBody) => api.post<ImportItem>(path + '/items', body)
const itemPath = (id: string) => path + '/items/' + encodeURIComponent(id)
export const getItem = (id: string) =>
  api.get<ImportItem & { content: Content | null; review: Review | null }>(itemPath(id))
export const deleteItem = (id: string) => api.del<void>(itemPath(id))
export const assignItems = (student_label: string, trainee_id: string) =>
  api.post<{ items: ImportItem[]; plans: PlanResponse[] }>(path + '/assign', { student_label, trainee_id })
