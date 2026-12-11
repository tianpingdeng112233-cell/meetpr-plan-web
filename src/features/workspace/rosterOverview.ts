import type {
  ExerciseStatsOverview,
  PlanWithChildren,
  StudentOnboardingProfile,
} from '../../api/types'
import type { StudentPlanCursor } from '../plan-editor/mapping'


export interface FailedRosterDatum { kind: 'failed' }
export const FAILED_ROSTER_DATUM: FailedRosterDatum = Object.freeze({ kind: 'failed' })
export const isFailedRosterDatum = (value: unknown): value is FailedRosterDatum => (
  typeof value === 'object' && value !== null && Reflect.get(value, 'kind') === 'failed'
)

export interface RosterDataEntry {
  /** undefined = loading/not fetched; failed = request failed; null = authoritative empty. */
  overview?: ExerciseStatsOverview | null | FailedRosterDatum
  profile?: StudentOnboardingProfile | null
  profileError?: boolean
  /** undefined = loading/not fetched; failed = plan request failed; null = outside a published plan. */
  weekTonnageKg?: number | null | FailedRosterDatum
  currentPlan?: PlanWithChildren | null
  plansError?: boolean
  /** undefined = not fetched; null = no trustworthy published-plan cursor. */
  planCursor?: StudentPlanCursor | null
}

export type RosterDataByStudent = Record<string, RosterDataEntry>

function isoDate(reference: Date): string {
  const year = reference.getFullYear()
  const month = String(reference.getMonth() + 1).padStart(2, '0')
  const day = String(reference.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function dateOnlyDiff(from: string, to: string): number | null {
  const fromParts = from.split('-').map(Number)
  const toParts = to.split('-').map(Number)
  if (fromParts.length !== 3 || toParts.length !== 3 || [...fromParts, ...toParts].some((part) => !Number.isFinite(part))) return null
  return Math.round((
    Date.UTC(toParts[0], toParts[1] - 1, toParts[2])
    - Date.UTC(fromParts[0], fromParts[1] - 1, fromParts[2])
  ) / 86_400_000)
}

/** Planned kg tonnage for the calendar week containing `reference`. */
export function currentPublishedWeekTonnage(plan: PlanWithChildren, reference = new Date()): number | null {
  const today = isoDate(reference)
  const offset = dateOnlyDiff(plan.start_date, today)
  if (offset == null || offset < 0) return null
  const weekNumber = Math.floor(offset / 7) + 1
  if (weekNumber > plan.plan_weeks) return null

  return plan.days
    .filter((day) => day.week_number === weekNumber)
    .flatMap((day) => day.exercises)
    .flatMap((exercise) => exercise.sets)
    .reduce((total, set) => {
      if (set.intensity_mode !== 'weight') return total
      const weight = Number(set.target_value)
      return Number.isFinite(weight) ? total + weight * set.target_reps : total
    }, 0)
}
