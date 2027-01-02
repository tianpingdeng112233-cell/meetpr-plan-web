import { actualBodyweight, actualSegment, actualToFailure, plannedSetAt, rowToFailure } from './actualShorthand'
import { formatActualReps } from './actualReps'
import { S } from '../../i18n/strings'
import { STABLE_ZH } from '../../i18n/stable-zh'
import { rangeAt } from './ranges'
import { intensityFromSet, weightBounds } from './mapping'
import type { StudentSetLog } from '../../api/types'
import type { ExerciseRow, OpaqueSetSpec, RowIntensity, Week } from './types'
import { rowWeightRange, displayedWeightMode, rowIntensity, rowIntensityBoxes, rowWeightBoxes } from './intensityModel'
import { isLegacyBodyweightSet } from './legacyBodyweight'
import { rowSetCount } from './weeklySummary'

/** SPEC-038 §1: intensity tolerances; weight uses the 2026-11-13 exact comparison. */
export const RPE_TOLERANCE = 1
export const PCT_TOLERANCE_PP = 5

export type ActualSet = Pick<StudentSetLog,
  'set_index' | 'weight_kg' | 'reps' | 'to_failure' | 'rpe' | 'actual_rir' | 'coach_rpe' | 'completed' | 'failed' | 'assumed' | 'filled_by'> & {
  /** Zero-based column among extra sets, including any earlier cancellations. */
  extraColumn?: number
}

const cancelled = (set: ActualSet) => set.completed === false && set.failed === false && !set.filled_by

/** Filter after latest-log selection. Only a finished day shows unattempted sets as missed. */
export function visibleActuals(sets: ActualSet[], dayCompleted: boolean, prescribedCount?: number): ActualSet[] {
  if (dayCompleted || !sets.some(cancelled)) return sets
  const visible: ActualSet[] = []
  let extraColumns = 0
  for (const set of sets) {
    // Extras use their position in the sorted logs, while prescriptions have fixed columns.
    const extraColumn = prescribedCount != null && set.set_index >= prescribedCount ? extraColumns++ : undefined
    if (!cancelled(set)) visible.push(extraColumn == null ? set : { ...set, extraColumn })
  }
  return visible
}

const num = (value: string | null | undefined): number | null => {
  if (value == null || value.trim?.() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** Latest log wins per (exercise, set_index) — a re-log replaces, not duplicates. */
export function groupActualsByExercise(logs: StudentSetLog[]): Map<string, ActualSet[]> {
  const latest = new Map<string, Map<number, StudentSetLog>>()
  for (const log of logs) {
    if (log.plan_exercise_id == null) continue
    const sets = latest.get(log.plan_exercise_id) ?? new Map<number, StudentSetLog>()
    const existing = sets.get(log.set_index)
    if (!existing || log.logged_at >= existing.logged_at) sets.set(log.set_index, log)
    latest.set(log.plan_exercise_id, sets)
  }
  const grouped = new Map<string, ActualSet[]>()
  for (const [exerciseId, sets] of latest) {
    grouped.set(exerciseId, [...sets.values()]
      .sort((a, b) => a.set_index - b.set_index)
      .map(({ set_index, weight_kg, reps, to_failure, rpe, actual_rir, coach_rpe, completed, failed, assumed, filled_by }) => (
        { set_index, weight_kg, reps, to_failure, rpe, actual_rir, coach_rpe, completed, failed, assumed, filled_by: filled_by ?? null }
      )))
  }
  return grouped
}

/** Student-reported RPE first; the coach's estimate fills in when absent. */
export function actualRpe(set: ActualSet): number | null {
  return num(set.rpe) ?? num(set.coach_rpe)
}

/** `92.5×5` — actual load × actual reps, kg trimmed of trailing zeros. */
export function formatActualWeight(set: ActualSet, row?: ExerciseRow): string {
  const weight = num(set.weight_kg)
  const load = actualBodyweight(row, set) ?? weight ?? '—'
  return `${load}×${formatActualReps(set, actualToFailure(row, set))}`
}

function plannedIntensity(target: OpaqueSetSpec): RowIntensity | null {
  if (target.load_mode == null && target.intensity_mode === 'rpe' && !isLegacyBodyweightSet(target)) {
    return { mode: 'rpe', value: String(num(target.target_value)), high: '' }
  }
  return intensityFromSet(target)
}

/** Format the individual prescription, including targets hidden by a row's uniform grid view. */
export function filledSetPrescription(row: ExerciseRow, set: ActualSet) {
  const index = set.set_index
  const target = plannedSetAt(row, index)
  const intensity = target ? plannedIntensity(target) : rowIntensity(row)
  const value = target ? intensity?.value : rowIntensityBoxes(row)[index]?.val
  let effort = '—'
  if (intensity?.mode === 'pct' && value) effort = `${value}%`
  if (intensity?.mode === 'rpe' && value) effort = `@${value}`
  if (intensity?.mode === 'rir' && value) effort = `RIR ${value}`
  if (intensity?.mode === 'rpe_range') {
    const pair = rangeAt(intensity, index)
    effort = `@${pair.value}–${pair.high}`
  }

  const bodyweight = target ? target.load_mode === 'bodyweight' || isLegacyBodyweightSet(target) : row.mode === 'bodyweight'
  const weight = target ? target.target_weight ?? (target.load_mode == null && target.intensity_mode === 'weight' ? target.target_value : null)
    : row.topSetDrop ? null : rowWeightBoxes(row)[index]?.val
  const range = target ? (target.load_mode === 'weight_range' ? weightBounds(target) : undefined) : rowWeightRange(row)
  const bounds = range && rangeAt(range, index)
  const load = bodyweight ? S.common.bodyweight : bounds ? `${bounds.value}–${bounds.high}`
    : String(num(weight) ?? num(set.weight_kg) ?? '—')
  let reps = row.reps
  if (rowToFailure(row, index)) reps = S.editor.failureReps
  else if (target) {
    reps = target.target_reps_max != null && target.target_reps_max > target.target_reps
      ? `${target.target_reps}-${target.target_reps_max}`
      : `${target.target_reps}${target.set_type === 'amrap' ? '+' : ''}`
  } else if (row.reps === STABLE_ZH.failureReps) {
    reps = actualSegment(row, index)?.reps ?? row.reps
  }
  return { load, reps, effort }
}

/** 配色三态:off=偏差红,ok=达标黄,na=无从比较中性。 */
export type ActualTone = 'ok' | 'off' | 'na'

const toTone = (withinTolerance: boolean): ActualTone => withinTolerance ? 'ok' : 'off'

/** 重量:数值不同/区间外红,相等/区间内黄;自重/无目标不判。 */
export function actualWeightTone(row: ExerciseRow, position: number, set: ActualSet): ActualTone {
  const actual = num(set.weight_kg)
  if (actual == null || position >= (row.opaqueSets?.length ?? rowSetCount(row))) return 'na'
  // Preserve each published set's target even when the grid projects only the first range/mode.
  if (row.opaqueSets) {
    const target = plannedSetAt(row, position)
    if (!target || target.load_mode === 'bodyweight' || target.load_mode === 'free_weight'
      || isLegacyBodyweightSet(target)) return 'na'
    if (target.load_mode === 'weight_range') {
      const low = num(target.weight_low)
      const high = num(target.weight_high)
      return low == null || high == null ? 'na' : toTone(actual >= low && actual <= high)
    }
    const weight = num(target.target_weight ?? (target.load_mode == null && target.intensity_mode === 'weight' ? target.target_value : null))
    return weight == null ? 'na' : toTone(actual === weight)
  }
  if (row.topSetDrop || displayedWeightMode(row) === 'bodyweight') return 'na'
  const range = rowWeightRange(row)
  if (range) {
    const intensity = rangeAt(range, position)
    const low = num(intensity.value)
    const high = num(intensity.high)
    if (low == null || high == null) return 'na'
    return toTone(actual >= low && actual <= high)
  }
  const boxes = rowWeightBoxes(row)
  const box = boxes[position] ?? boxes[0]
  const target = box && !box.empty ? num(box.val) : null
  if (target == null) return 'na'
  return toTone(actual === target)
}

export interface IntensityChip {
  text: string
  tone: ActualTone
}

/**
 * 强度列 chip。rpe/rpe_range 逐组比 ±1;pct 在 e1RM 可得时换算实际 % 比 ±5pp,
 * 不可得时退回显示实际 RPE 不判;rir 口径不可比,只显示。
 */
export function actualIntensityChip(
  row: ExerciseRow,
  position: number,
  set: ActualSet,
  e1rm: number | null,
): IntensityChip {
  if (set.actual_rir != null) return { text: `RIR ${set.actual_rir}`, tone: 'na' }
  const rpe = actualRpe(set)
  const rpeText = rpe == null ? '—' : `@${rpe}`
  if (position >= (row.opaqueSets?.length ?? rowSetCount(row))) return { text: rpeText, tone: 'na' }
  const planned = plannedSetAt(row, position)
  const projected = row.mixedEfforts ? row.mixedEfforts[position] : rowIntensity(row)
  const intensity = planned ? plannedIntensity(planned) : projected
  const explicitLoad = planned ? planned.load_mode === 'bodyweight' || planned.load_mode === 'weight_range' || isLegacyBodyweightSet(planned)
    : row.mode === 'bodyweight' || !!rowWeightRange(row)
  const targetValue = () => {
    if (planned || (row.mixedEfforts && intensity?.mode === 'rpe')) return num(intensity?.value)
    const box = rowIntensityBoxes(row)[position]
    return box && !box.empty ? num(box.val) : null
  }
  if (intensity?.mode === 'pct') {
    const actual = num(set.weight_kg)
    if ((planned?.pct_anchor ?? row.pctAnchor) !== 'top_set' && !explicitLoad && e1rm != null && e1rm > 0 && actual != null) {
      const actualPct = actual / e1rm * 100
      const target = targetValue()
      return {
        text: `${Math.round(actualPct)}%`,
        tone: target == null ? 'na' : toTone(Math.abs(actualPct - target) <= PCT_TOLERANCE_PP),
      }
    }
    return { text: rpeText, tone: 'na' }
  }
  if (intensity?.mode === 'rpe') {
    const target = targetValue()
    return {
      text: rpeText,
      tone: rpe == null || target == null ? 'na' : toTone(Math.abs(rpe - target) <= RPE_TOLERANCE),
    }
  }
  if (intensity?.mode === 'rpe_range') {
    const pair = rangeAt(intensity, position)
    // Preserve 038 tolerance on existing effort-only rows. Dual intervals are inclusive.
    const tolerance = explicitLoad || projected?.perSet ? 0 : RPE_TOLERANCE
    const low = num(pair.value)
    const high = num(pair.high)
    return {
      text: rpeText,
      tone: rpe == null || low == null || high == null
        ? 'na'
        : toTone(rpe >= low - tolerance && rpe <= high + tolerance),
    }
  }
  return { text: rpeText, tone: 'na' }
}

/** Server prescription boundary; sparse logs must not shift the boundary. */
export function splitActualSets(actuals: ActualSet[], prescribedCount: number) {
  return {
    prescribed: actuals.filter((set) => set.set_index < prescribedCount).sort((a, b) => a.set_index - b.set_index),
    extra: actuals.filter((set) => set.set_index >= prescribedCount).sort((a, b) => a.set_index - b.set_index),
  }
}

export interface StudentAddedExercise {
  exerciseId: string
  sets: ActualSet[]
}

/** Project logs onto the current schedule. Fetch coverage and edit guards use the raw groups. */
export function planDisplayActuals(
  weeks: readonly Week[],
  byExercise: ReadonlyMap<string, ActualSet[]>,
  addedByDay: ReadonlyMap<string, StudentAddedExercise[]>,
  completedDayIds: ReadonlySet<string>,
) {
  const visibleByExercise = new Map<string, ActualSet[]>()
  const visibleAddedByDay = new Map<string, StudentAddedExercise[]>()
  for (const week of weeks) for (const day of week.days) {
    const completed = day.serverDayId ? completedDayIds.has(day.serverDayId) : !!day.completedAt
    for (const row of day.rows) {
      if (!row.serverRowId) continue
      const sets = byExercise.get(row.serverRowId)
      if (!sets) continue
      const prescribed = row.opaqueSets?.length ?? rowSetCount(row)
      visibleByExercise.set(row.serverRowId, visibleActuals(sets, completed, prescribed))
    }
    if (!day.serverDayId) continue
    const added = addedByDay.get(day.serverDayId)
    if (added) visibleAddedByDay.set(day.serverDayId, added
      .map(ex => ({ ...ex, sets: visibleActuals(ex.sets, completed, 0) }))
      .filter(ex => ex.sets.length))
  }
  const actualsForRow = (row: ExerciseRow) => row.serverRowId ? visibleByExercise.get(row.serverRowId) ?? null : null
  return { actualsForRow, visibleAddedByDay }
}

/** Render-only actuals, deliberately separate from the editor's plan rows. */
export function groupStudentAddedByDay(logs: StudentSetLog[]): Map<string, StudentAddedExercise[]> {
  const days = new Map<string, Map<string, Map<number, StudentSetLog>>>()
  for (const log of logs) {
    if (!log.adhoc || !log.plan_day_id) continue
    const exercises = days.get(log.plan_day_id) ?? new Map<string, Map<number, StudentSetLog>>()
    const sets = exercises.get(log.exercise_id) ?? new Map<number, StudentSetLog>()
    const existing = sets.get(log.set_index)
    if (!existing || log.logged_at >= existing.logged_at) sets.set(log.set_index, log)
    exercises.set(log.exercise_id, sets)
    days.set(log.plan_day_id, exercises)
  }
  return new Map([...days].map(([dayId, exercises]) => [dayId, [...exercises].map(([exerciseId, sets]) => ({
    exerciseId,
    sets: [...sets.values()].sort((a, b) => a.set_index - b.set_index),
  }))]))
}
