import { api } from './client'
import type { LiftFamily, MeetEvent } from './types'

export interface CoachMeetResults {
  items: {
    id: string
    name: string
    meet_date: string
    place: number | null
    event?: MeetEvent
    result_kg?: string | null
    result_gl?: string | null
    total_kg: string | null
    gl_points: string | null
  }[]
  one_rm_prompt: {
    meet_result_id: string
    meet_date: string
    name: string
    lifts: { lift: LiftFamily; meet_kg: string; current_one_rm_kg: string | null; meet_date?: string }[]
  } | null
}

export type TrainingOneRm = Record<`${LiftFamily}_1rm_kg`, string | null>
export type PromptAction = { action: 'adopt'; one_rm: Partial<TrainingOneRm> } | { action: 'dismiss' }
type PromptResponse = { one_rm: TrainingOneRm | null }

const pendingDecisions = new Map<string, Promise<PromptResponse>>()

export async function getCoachMeetResults(studentId: string) {
  // A coach can reopen this rail while the previous instance is still saving.
  // Read the server after the decision settles, including after a failed write.
  const pending = pendingDecisions.get(studentId)
  if (pending) await pending.catch(() => undefined)
  return api.get<CoachMeetResults>(`/coach/students/${studentId}/meet-results`)
}

export async function resolveOneRmPrompt(studentId: string, meetId: string, action: PromptAction) {
  const request = api.post<PromptResponse>(`/coach/students/${studentId}/meet-results/${meetId}/one-rm-prompt`, action)
  pendingDecisions.set(studentId, request)
  try {
    return await request
  } finally {
    if (pendingDecisions.get(studentId) === request) pendingDecisions.delete(studentId)
  }
}
