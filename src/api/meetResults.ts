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
}

export type TrainingOneRm = Record<`${LiftFamily}_1rm_kg`, string | null>

export const getCoachMeetResults = (studentId: string) =>
  api.get<CoachMeetResults>(`/coach/students/${studentId}/meet-results`)
