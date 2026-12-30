import { api, getAccessToken } from './client'

export type TrainingAlert =
  | {
      type: 'rpe_over'
      date: string
      plan_day_id: string
      plan_exercise_id: string
      exercise_id: string
      set_index: number
      target_rpe: string
      actual_rpe: string
    }
  | {
      type: 'incomplete'
      date: string
      plan_day_id: string
      plan_exercise_id: string
      exercise_id: string
      set_index: number
      reason: 'missing' | 'failed'
    }
  | { type: 'behind'; recommended_date: string; plan_day_id: string; week_number: number }
export interface MeetPrompt {
  student_id: string
  meet_result_id: string
  meet_date: string
  name: string
}
export interface SkipRequest {
  request_id: string
  message_id: string | null
  student_id: string
  plan_id: string
  plan_day_id: string
  week_number: number
  day_number: number
  date: string
  reason: string
  requested_at: string
  first_exercise_id: string | null
  exercise_count: number
}
export interface OverviewAlerts {
  skip_requests?: SkipRequest[]
  meet_prompts?: MeetPrompt[]
  generated_at: string
  plan_ending: { student_id: string; plan_id: string; plan_name: string; end_date: string; days_left: number }[]
  training: { student_id: string; latest_at: string; items: TrainingAlert[] }[]
}
// The wall and workspace can refresh together. Share only a live request from the same session.
let pending: { token: string | null; request: Promise<OverviewAlerts> } | undefined
export function getOverviewAlerts(fresh = false) {
  const token = getAccessToken()
  if (!fresh && pending && pending.token === token) return pending.request
  const request = api.get<OverviewAlerts>('/coach/overview-alerts').finally(() => {
    if (pending?.request === request) pending = undefined
  })
  pending = { token, request }
  return request
}
export const markPlanViewed = (studentId: string) => api.post<void>(`/coach/students/${studentId}/plan-viewed`, {})

export interface AlertState {
  key: string
  shown_at: string | null
  dismissed_at: string | null
}

export const getAlertStates = () => api.get<{ states: AlertState[] }>('/coach/alert-states', { retryRateLimit: false })

export async function postAlertStates(action: 'shown' | 'dismissed', keys: string[]) {
  // Backend 087 accepts at most 200 keys per idempotent upsert.
  for (let start = 0; start < keys.length; start += 200) {
    await api.post<void>('/coach/alert-states', { action, keys: keys.slice(start, start + 200) }, { retryRateLimit: false })
  }
}
