import { api } from './client'
import type { CoachBindRequest, CoachFeedbackPayload, CoachFeedbackResponse, CoachStudent, ExerciseStatsDetail, ExerciseStatsOverview, LiftFamily, InviteCode, StudentSetLog, StudentVideo } from './types'

export type TrainingOneRm = Record<`${LiftFamily}_1rm_kg`, string | null>
export const setStudentOneRm = (studentId: string, lift: LiftFamily, kg: string) =>
  api.put<TrainingOneRm>(`/coach/students/${studentId}/one-rm`, { [`${lift}_1rm_kg`]: kg })

export const getExerciseStatsOverview = (studentId: string) =>
  api.get<ExerciseStatsOverview>(`/coach/students/${studentId}/exercise-stats`)
export const getStudentSetLogs = (studentId: string, from: string, to: string) =>
  api.get<{ logs: StudentSetLog[] }>(`/students/${studentId}/sets?from=${from}&to=${to}&scope=all`).then((r) => r.logs)
export interface ExerciseHistoryFilter { sets?: number; reps?: number }
export const getExerciseStats = (studentId: string, exerciseId: string, filter: ExerciseHistoryFilter = {}) => {
  let query = `exercise_id=${encodeURIComponent(exerciseId)}`
  if (Number.isInteger(filter.sets) && filter.sets! > 0) {
    query += `&sets=${filter.sets}`
    if (Number.isInteger(filter.reps) && filter.reps! > 0) query += `&reps=${filter.reps}`
  }
  return api.get<ExerciseStatsDetail>(`/coach/students/${studentId}/exercise-stats?${query}`)
}
export const getBindRequests = () =>
  api.get<{ bind_requests: CoachBindRequest[] }>('/coach/bind-requests').then((r) => r.bind_requests)
export const acceptBindRequest = (id: string, serviceUntil?: string | null, student?: string) =>
  api.post(`/coach/bind-requests/${id}/accept`, { skip_evaluation: true,
    ...(serviceUntil === undefined ? {} : { service_until: serviceUntil }),
  }, { vipStudent:student })
export const setStudentServiceTerm = (id: string, serviceUntil: string | null) =>
  api.put<{ service_until: string | null }>(`/coach/students/${id}/service-term`, { service_until: serviceUntil })
export const rejectBindRequest = (id: string) =>
  api.post(`/coach/bind-requests/${id}/reject`, {})
export const getStudentVideos = (studentId: string) =>
  api.get<{ videos: StudentVideo[] }>(`/students/${studentId}/videos`).then((r) => r.videos)
export const getUploadUrl = (id: string) => api.get<{ url: string; expires_in: number }>(`/uploads/${id}/url`)
export const getStudentFeedback = (studentId: string) =>
  api.get<{ items: CoachFeedbackResponse[] }>(`/students/${studentId}/feedback`).then(r => r.items)
export const postCoachFeedback = (payload: CoachFeedbackPayload) => api.post<CoachFeedbackResponse>('/coach/feedback', payload)
export const patchCoachRpe = (setLogId: string, coachRpe: number | null) =>
  api.patch<{ set_log_id: string; coach_rpe: string | null }>(`/coach/set-logs/${setLogId}/coach-rpe`, {
    coach_rpe: coachRpe,
  })
export const getInviteCodes = () => api.get<{ invite_codes: InviteCode[] }>('/coach/invite-codes').then((r) => r.invite_codes)
export const refreshCoachStudents = (options: { include_ended?: boolean } = {}) =>
  api.get<{ students: CoachStudent[] }>(`/coach/students${options.include_ended ? '?include_ended=1' : ''}`).then((r) => r.students)
export const unbindCoachStudent = (id: string) => api.post(`/coach/students/${id}/unbind`)
export const setCoachStudentAlias = (id: string, alias: string | null) =>
  api.patch(`/coach/students/${id}`, { alias })

export interface RosterMonth { month: string; active_at_end: number; added: number; ended: number }
export const getRosterStats = (months = 6) =>
  api.get<{ months: RosterMonth[] }>(`/coach/roster-stats?months=${months}`)
