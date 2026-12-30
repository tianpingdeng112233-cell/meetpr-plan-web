import { api } from './client'
import type {
  DaySkip, CoachStudent, StudentOnboardingProfile, PlanResponse, PlanWithChildren, PlanStatus,
  CreatePlanBody, CreatePlanExerciseBody, CreatePlanSetBody,
  BatchPlanDaysBody, PlanExerciseResponse, PlanSetResponse,
  ShiftPlanResponse, PlanHandoffResponse,
} from './types'

export const getCoachStudents = () =>
  api.get<{ students: CoachStudent[] }>('/coach/students').then((r) => r.students)

export const getStudentOnboarding = (studentId: string) =>
  api.get<StudentOnboardingProfile>(`/students/${studentId}/onboarding`)

export const getStudentPlans = (studentId: string, status?: PlanStatus[]) => {
  const q = status?.length ? `?status=${status.join(',')}` : ''
  return api.get<{ plans: PlanResponse[] }>(`/students/${studentId}/plans${q}`).then((r) => r.plans)
}

export const getStudentPlanHandoff = (studentId: string) =>
  api.get<PlanHandoffResponse>(`/students/${studentId}/plan-handoff`)

export const getPlan = (planId: string) => api.get<PlanWithChildren>(`/plans/${planId}?include_rest_days=true`)

export const decideDaySkip = (dayId: string, requestId: string, decision: 'approve' | 'decline') =>
  api.post<{ skip: DaySkip }>(`/plans/days/${dayId}/skip-decision`, { request_id: requestId, decision }, { retryRateLimit: false })

export interface GroupBlock { name: string; start_date: string; end_date: string; plan_weeks: number; anchor_weekday: number }
export const createPlanGroup = (body: { trainee_id: string; name: string; plans: GroupBlock[] }) =>
  api.post<{ group: { id: string; name: string }; plans: PlanResponse[] }>('/plan-groups', body)

export const createPlan = (body: CreatePlanBody) => api.post<PlanResponse>('/plans', body)
export const patchPlan = (
  planId: string,
  body: {
    name?: string
    start_date?: string
    end_date?: string
    plan_weeks?: number
    anchor_weekday?: number | null
    status?: 'completed'
  },
) => api.patch<PlanResponse>(`/plans/${planId}`, body)
export const deletePlan = (planId: string) => api.del<void>(`/plans/${planId}`)
export const publishPlan = (planId: string) => api.post<PlanResponse>(`/plans/${planId}/publish?allow_empty_training_days=true`)
export const shiftPlan = (planId: string, body: { anchor_date: string; offset_days: number }) =>
  api.post<ShiftPlanResponse>(`/plans/${planId}/shift`, body)
export const undoPlanShift = (planId: string) => api.del<void>(`/plans/${planId}/shift`)
/**
 * Persist an imported plan's past sessions as *assumed* completions. Assumed
 * records stay distinguishable from live logs (`assumed`/「导」tag) and DO count
 * toward rep-PR and e1RM baselines — only completion-rate stats exclude them
 * (spec 053 semantics).
 */
export const markImportedHistory = (planId: string) =>
  api.post<{
    plan_id: string
    created_set_logs: number
    existing_set_logs: number
    assumed: true
  }>(`/plans/${planId}/imported-history`, { confirm: true })

// nested tree mutations
export const deleteDay = (dayId: string) => api.del<void>(`/plans/days/${dayId}`)
export const batchDays = (planId: string, body: BatchPlanDaysBody) =>
  api.post<PlanWithChildren>(`/plans/${planId}/days/batch?include_rest_days=true&allow_empty_training_days=true`, body)

export const createExercise = (dayId: string, body: CreatePlanExerciseBody) =>
  api.post<PlanExerciseResponse>(`/plans/days/${dayId}/exercises`, body)
export const deleteExercise = (exerciseId: string) => api.del<void>(`/plans/exercises/${exerciseId}`)

export const createSet = (exerciseId: string, body: CreatePlanSetBody) =>
  api.post<PlanSetResponse>(`/plans/exercises/${exerciseId}/sets`, body)
export const deleteSet = (setId: string) => api.del<void>(`/plans/sets/${setId}`)
