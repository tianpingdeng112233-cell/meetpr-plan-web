import { api } from './client'
import type { MeetEvent } from './types'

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

export const getCoachMeetResults = (studentId: string) =>
  api.get<CoachMeetResults>(`/coach/students/${studentId}/meet-results`)
