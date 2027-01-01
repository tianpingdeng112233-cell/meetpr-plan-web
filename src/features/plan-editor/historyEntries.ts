import type { ExerciseHistoryBrick, ExerciseHistorySession, ExerciseHistorySet, ExerciseStatsDetail, PlanSetResponse } from '../../api/types'
import { S } from '../../i18n/strings'
import { failedAttemptLabel, formatActualReps } from './actualReps'
import { actualBodyweight, actualToFailure } from './actualShorthand'
import { actualWeightTone, filledSetPrescription, splitActualSets, type ActualSet } from './actuals'
import { mapExercise } from './mapping'
import type { ExerciseRow } from './types'
import type { ExerciseHistoryFilter } from '../../api/coach'

/** Spec 042 §4: one plan exercise on one training day, shown as plan and actual rows. */
export interface HistoryEntry {
  date: string
  title: string
  /** False only for the old-backend fallback, which has no plan row at all (§4.6). */
  hasPlanRow: boolean
  columns: HistoryColumn[]
  sets: ExerciseHistorySet[]
}

export interface HistoryColumn {
  /** Planned load text; '' leaves the cell blank (student-added rows, fallback). */
  plan: string
  /** `+1`, `+2`… for sets the student logged beyond the plan (spec 041). */
  extra: string | null
  actual: ExerciseHistorySet | null
  weight: string
  /** Always show reps for sets to failure, even when the recorded value matches the placeholder. */
  reps: string | null
  effort: string | null
  state: 'done' | 'missed' | 'failed' | 'filled'
  off: boolean
}

export const HISTORY_SEGMENT = 4

const num = (value: string | null | undefined) => value == null || value.trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value)

const actualSet = (set: ExerciseHistorySet): ActualSet => ({
  set_index: set.set_index, weight_kg: set.weight_kg, reps: set.reps, rpe: set.rpe, actual_rir: set.actual_rir ?? null,
  coach_rpe: null, completed: set.completed, failed: set.failed, assumed: set.assumed, filled_by: set.filled_by ?? null,
})

function planRow(id: string, exerciseId: string, sets: PlanSetResponse[]): ExerciseRow | null {
  if (!sets.length) return null
  return mapExercise({ id, plan_day_id: '', exercise_id: exerciseId, is_main_lift: false, sort_order: 0, target: null, has_logs: true, notes: null, sets }, new Map())
}

/** Same per-set prescription text as the scan shorthand: load first, else its intensity. */
function plannedText(row: ExerciseRow, target: PlanSetResponse | undefined, index: number): string {
  if (target?.load_mode === 'free_weight') return S.editor.freeWeightShort
  const { load, effort } = filledSetPrescription(row, actualSet({ set_index: index, weight_kg: null, reps: 0, rpe: null, completed: false, failed: false, assumed: false, has_video: false }))
  return load !== '—' ? load : effort
}

function repsWithin(target: PlanSetResponse, reps: number) {
  if (target.set_type === 'failed') return true
  if (target.set_type === 'amrap') return reps >= target.target_reps
  const high = target.target_reps_max != null && target.target_reps_max > target.target_reps ? target.target_reps_max : target.target_reps
  return reps >= target.target_reps && reps <= high
}

function actualCells(set: ExerciseHistorySet | null, row: ExerciseRow | null, target: PlanSetResponse | undefined, extra: boolean) {
  if (!set) return { weight: '', reps: null, effort: null, state: 'done' as const, off: false }
  // Spec 041 / 042 §4.3: a system-filled set shows the plan it stands in for, in the dashed style, never red.
  if (set.filled_by && row && !extra) {
    const { load, effort } = filledSetPrescription(row, actualSet(set))
    return { weight: load, reps: set.to_failure ? S.editor.failureReps : null, effort: effort === '—' ? null : effort, state: 'filled' as const, off: false }
  }
  const repsOff = !!target && !extra && !repsWithin(target, set.reps)
  const showReps = set.to_failure || !target || extra || set.reps !== target.target_reps
  const weightOff = !!row && !extra && actualWeightTone(row, set.set_index, actualSet(set)) === 'off'
  return {
    weight: actualBodyweight(row, set) ?? String(num(set.weight_kg) ?? '—'),
    reps: showReps ? formatActualReps(set) : null,
    effort: set.failed ? failedAttemptLabel(set.to_failure) : set.actual_rir != null ? `RIR ${set.actual_rir}` : set.rpe != null && num(set.rpe) != null ? `@${num(set.rpe)}` : null,
    state: set.failed ? 'failed' as const : !set.completed ? 'missed' as const : 'done' as const,
    off: set.completed && !set.failed && (weightOff || repsOff),
  }
}

function prescriptionTitle(summary: ExerciseHistoryBrick['prescribed'] | undefined, count: number, planned: PlanSetResponse[] = []) {
  if (planned.length ? planned.every(set => set.set_type === 'failed') : summary?.to_failure) {
    return `${summary?.sets ?? planned.length}×${S.editor.failureReps}`
  }
  if (summary?.reps == null || planned.some(set => set.set_type === 'failed')) return S.common.countSets(summary?.sets ?? count)
  return `${summary.sets}×${summary.reps}`
}

function brickEntry(brick: Omit<ExerciseHistoryBrick, 'prescribed'> & { prescribed?: ExerciseHistoryBrick['prescribed'] }, exerciseId: string): HistoryEntry {
  const planned = [...brick.planned_sets].sort((a, b) => a.set_number - b.set_number)
  const row = planRow(brick.plan_exercise_id, exerciseId, planned)
  const { prescribed, extra } = splitActualSets(brick.sets.map(actualSet), planned.length)
  const byIndex = new Map(brick.sets.map(set => [set.set_index, {
    ...set, to_failure: actualToFailure(row, set),
  }]))
  const columns: HistoryColumn[] = []
  if (row) {
    planned.forEach((target, index) => {
      const set = prescribed.find(item => item.set_index === index) ? byIndex.get(index) ?? null : null
      columns.push({ plan: plannedText(row, target, index), extra: null, actual: set, ...actualCells(set, row, target, false) })
    })
    extra.forEach((item, position) => {
      const set = byIndex.get(item.set_index) ?? null
      columns.push({ plan: '', extra: `+${position + 1}`, actual: set, ...actualCells(set, row, undefined, true) })
    })
  } else {
    // Student-added rows have no prescription: keep the plan label, leave the row blank.
    for (const set of [...brick.sets].sort((a, b) => a.set_index - b.set_index)) {
      columns.push({ plan: '', extra: null, actual: set, ...actualCells(set, null, undefined, false) })
    }
  }
  const title = prescriptionTitle(brick.prescribed, brick.sets.length, planned)
  return { date: brick.date, title, hasPlanRow: true, columns, sets: brick.sets }
}

/** Old backend without recent_bricks: one entry per date, actual row only (§4.6). */
function legacyEntry(session: ExerciseHistorySession): HistoryEntry {
  const sets = [...session.sets].sort((a, b) => a.set_index - b.set_index)
  return {
    date: session.date,
    title: prescriptionTitle(session.prescribed, sets.length),
    hasPlanRow: false,
    columns: sets.map(set => ({ plan: '', extra: null, actual: set, ...actualCells(set, null, undefined, false) })),
    sets,
  }
}

export function historyEntries(detail: ExerciseStatsDetail, filter: { exerciseId: string } & ExerciseHistoryFilter) {
  const degraded = !!filter.sets && !Array.isArray(detail.filtered_sessions)
  if (filter.sets && !degraded) {
    return { degraded, entries: detail.filtered_sessions!.slice(0, 5).map(session => session.planned_sets && session.plan_exercise_id
      ? brickEntry({ ...session, plan_exercise_id: session.plan_exercise_id, planned_sets: session.planned_sets }, filter.exerciseId)
      : legacyEntry(session)) }
  }
  if (Array.isArray(detail.recent_bricks)) return { degraded, entries: detail.recent_bricks.slice(0, 5).map(brick => brickEntry(brick, filter.exerciseId)) }
  return { degraded, entries: detail.recent_sessions.slice(0, 5).map(legacyEntry) }
}

export function historySegments<T>(columns: T[], size = HISTORY_SEGMENT): T[][] {
  const segments: T[][] = []
  for (let start = 0; start < Math.max(columns.length, 1); start += size) segments.push(columns.slice(start, start + size))
  return segments
}
