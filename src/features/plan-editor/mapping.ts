import type {
  PlanWithChildren,
  PlanExerciseResponse,
  PlanDayResponse,
  PlanShiftSummary,
  ShiftPlanResponse,
} from '../../api/types'
import type { ExerciseSegment, OpaqueSetSpec, Week, DayCol, ExerciseRow, IntensityValueMode, RowIntensity, SetBox, WeightMode } from './types'
import { rowSetGridSignature, snapshotOpaqueSets } from './types'
import { fmt, localizedArray, S } from '../../i18n/strings'
import { zhCommon } from '../../i18n/strings-common'
import { STABLE_ZH } from '../../i18n/stable-zh'
import { rangeFromSets } from './ranges'
import { isLegacyBodyweightSet } from './legacyBodyweight'
import { trainingDayOrdinalFromDows } from './weekBandModel'

export const DOW_LABELS = localizedArray(zhCommon.weekdaysMondayFirst, () => S.common.weekdaysMondayFirst)

export interface CatalogEntry { name: string; nameEn?: string | null; custom: boolean }
export type Catalog = Map<string, CatalogEntry>

/** "82.50" -> "82.5", "80.00" -> "80", "9.00" -> "9". */
function fmtNum(s: string | number): string {
  const n = Number(s)
  if (Number.isNaN(n)) return String(s)
  return String(Number(n.toFixed(2)))
}

function optionalNum(value: string | number | null | undefined): string {
  return value == null ? '' : fmtNum(value)
}

export function intensityFromSet(set: OpaqueSetSpec): RowIntensity | null {
  switch (isLegacyBodyweightSet(set) ? 'bodyweight' : set.load_mode) {
    case 'weight_range':
    case 'bodyweight':
    case 'free_weight':
      if (set.rpe_low != null || set.rpe_high != null) return {
        mode: 'rpe_range', value: optionalNum(set.rpe_low), high: optionalNum(set.rpe_high),
      }
      if (set.target_rpe != null) return { mode: 'rpe', value: optionalNum(set.target_rpe), high: '' }
      if (set.rir_target != null) return { mode: 'rir', value: optionalNum(set.rir_target), high: '' }
      if (set.target_pct != null) return { mode: 'pct', value: optionalNum(set.target_pct), high: '' }
      return null
    case 'pct': return { mode: 'pct', value: optionalNum(set.target_pct), high: '' }
    case 'rpe': return { mode: 'rpe', value: optionalNum(set.target_rpe), high: '' }
    case 'rir': return { mode: 'rir', value: optionalNum(set.rir_target), high: '' }
    case 'rpe_range': return {
      mode: 'rpe_range', value: optionalNum(set.rpe_low), high: optionalNum(set.rpe_high),
    }
    case 'fixed_weight': return { mode: 'fixed_weight', value: '', high: '' }
    default: return null
  }
}

export function weightBounds(set: OpaqueSetSpec) {
  return { value: optionalNum(set.weight_low), high: optionalNum(set.weight_high) }
}

function weightModeForBoxes(boxes: SetBox[]): WeightMode {
  const values = boxes.map((box) => box.empty || box.val === '' ? '<empty>' : box.val)
  return new Set(values).size > 1 ? 'per_set' : 'uniform'
}

function intensityModeForBoxes(boxes: SetBox[]): IntensityValueMode {
  const values = boxes.map((box) => box.empty || box.val === '' ? '<empty>' : box.val)
  return new Set(values).size > 1 ? 'per_set' : 'uniform'
}

function withOpaqueSets(row: ExerciseRow, sets: OpaqueSetSpec[]): ExerciseRow {
  return {
    ...row,
    opaqueSets: snapshotOpaqueSets(sets),
    opaqueSetBaseline: rowSetGridSignature(row),
  }
}

export function addDays(iso: string, days: number): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d + days)
}
export function isoDate(dt: Date): string {
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
export function shiftISODate(iso: string, days: number): string { return isoDate(addDays(iso, days)) }
export function mdLabel(dt: Date): string { return fmt.monthDay(dt, () => `${dt.getMonth() + 1}/${dt.getDate()}`) }

export function dowLabel(dt: Date): string {
  const mondayFirstIndex = (dt.getDay() + 6) % 7
  return DOW_LABELS[mondayFirstIndex]
}

export function planDayDate(startDate: string, weekNumber: number, dow: number): Date {
  return addDays(startDate, (weekNumber - 1) * 7 + dow)
}

export function planDayDateLabel(startDate: string, weekNumber: number, dow: number): string {
  return mdLabel(planDayDate(startDate, weekNumber, dow))
}

export function planDayDowLabel(startDate: string, weekNumber: number, dow: number): string {
  return dowLabel(planDayDate(startDate, weekNumber, dow))
}

export function planWeekRangeLabel(startDate: string, weekNumber: number): string {
  return `${planDayDateLabel(startDate, weekNumber, 0)} – ${planDayDateLabel(startDate, weekNumber, 6)}`
}

export function planShiftNoticeText(
  totalShiftDays: number,
  latestShift: PlanShiftSummary | null,
): string | null {
  if (totalShiftDays === 0) return null
  if (latestShift?.actor_role === 'coach') {
    return S.editor.coachShiftNotice(latestShift.offset_days, mdLabel(addDays(latestShift.anchor_date, 0)))
  }
  return S.editor.studentShiftNotice(latestShift?.offset_days ?? totalShiftDays)
}

export function recommendedDateForDay(startDate: string, weekNumber: number, day: DayCol): string {
  return day.shiftedToDate ?? isoDate(planDayDate(startDate, weekNumber, day.dow))
}

export function coachDateForDay(startDate: string, weekNumber: number, day: DayCol): string {
  return day.shiftBadge?.coachDate ?? recommendedDateForDay(startDate, weekNumber, day)
}

function relabelDaySchedule(
  day: DayCol,
  startDate: string,
  weekNumber: number,
  shiftedToDate: string | null,
  coachDate: string | null = null,
): DayCol {
  const originalDate = isoDate(planDayDate(startDate, weekNumber, day.dow))
  const effectiveShift = shiftedToDate && shiftedToDate !== originalDate ? shiftedToDate : null
  const gridDate = coachDate ?? effectiveShift
  const displayDate = addDays(effectiveShift ?? originalDate, 0)
  return {
    ...day,
    dowLabel: dowLabel(displayDate),
    dateLabel: mdLabel(displayDate),
    shiftedToDate: effectiveShift,
    // A move back to the positional date still has a coach date.
    shiftBadge: gridDate ? {
      originalDate,
      ...(coachDate && { coachDate }),
      days: dateOnlyDiff(originalDate, gridDate),
    } : null,
  }
}

function withEffectiveWeekRange(week: Week, startDate: string): Week {
  const projectedDates = week.days.map((day) => recommendedDateForDay(startDate, week.num, day))
  const fallbackStart = isoDate(planDayDate(startDate, week.num, 0))
  const fallbackEnd = isoDate(planDayDate(startDate, week.num, 6))
  const rangeStart = projectedDates.reduce(
    (earliest, effective) => effective < earliest ? effective : earliest,
    projectedDates[0] ?? fallbackStart,
  )
  const rangeEnd = projectedDates.reduce(
    (latest, effective) => effective > latest ? effective : latest,
    projectedDates[0] ?? fallbackEnd,
  )
  return { ...week, range: `${mdLabel(addDays(rangeStart, 0))} – ${mdLabel(addDays(rangeEnd, 0))}` }
}

export function removedAthleteMoves(week: Week, days: DayCol[]): DayCol[] {
  return week.days.filter(old => old.shiftBadge?.coachDate &&
    !days.some(day => day.dow === old.dow && day.shiftBadge?.coachDate))
}

/** Recompute dates only when an edit replaces a slot carrying an athlete move. */
export function withEditedDays(week: Week, days: DayCol[]): Week {
  const removed = removedAthleteMoves(week, days)
  if (!removed.length) return { ...week, days }
  const start = scheduleStart(week, removed[0])
  const relabelled = days.map(day => removed.some(old => old.dow === day.dow)
    ? relabelDaySchedule(day, start, week.num, null) : day)
  return withEffectiveWeekRange({ ...week, days: relabelled }, start)
}

function scheduleStart(week: Week, day: DayCol): string {
  return shiftISODate(day.shiftBadge!.originalDate, -((week.num - 1) * 7 + day.dow))
}

/** Strip the server-only athlete overlay before snapshotting editable content. */
export function coachScheduleForWeek(week: Week): Week {
  const moved = week.days.find(day => day.shiftBadge?.coachDate)
  if (!moved?.shiftBadge) return week
  const start = scheduleStart(week, moved)
  const days = week.days.map(day => day.shiftBadge?.coachDate
    ? relabelDaySchedule(day, start, week.num, day.shiftBadge.coachDate)
    : day)
  return withEffectiveWeekRange({ ...week, days }, start)
}

/** Apply a successful shift response without touching rows, history, or draft mirrors. */
export function applyShiftedDaysToWeeks(
  weeks: Week[],
  startDate: string,
  shiftedDays: ShiftPlanResponse['shifted_days'],
  skippedCompletedIds: readonly string[] = [],
): Week[] {
  const shiftedById = new Map(shiftedDays.map((day) => [day.day_id, day.shifted_to_date]))
  const completed = new Set(skippedCompletedIds)
  return weeks.map((week) => withEffectiveWeekRange({
    ...week,
    days: week.days.map((day) => {
      const shifted = day.serverDayId ? shiftedById.get(day.serverDayId) : undefined
      if (shifted !== undefined) return relabelDaySchedule(day, startDate, week.num, shifted)
      // The POST clears pending athlete moves across the plan, even before
      // the anchor. Keep completed dates intact while the GET is in flight.
      if (!day.shiftBadge?.coachDate || day.completedAt || (day.serverDayId && completed.has(day.serverDayId))) return day
      return relabelDaySchedule(day, startDate, week.num, day.shiftBadge.coachDate)
    }),
  }, startDate))
}

function readWarmups(day: PlanDayResponse | undefined, plan: PlanWithChildren) {
  if (!day) return {}
  return {
    warmupOverrides: day.warmup_overrides,
    warmupBaseline: day.warmup_overrides,
    warmupFrozen: day.warmup_frozen ? {
      names: day.warmup?.keys.flatMap(key => plan.warmup_contents?.[key]?.name ?? []) ?? [],
      done: !!day.warmup?.done_at,
    } : undefined,
  }
}

/** Reconcile only backend-owned schedule metadata after GET /plans/:id. */
export function syncPlanScheduleToWeeks(weeks: Week[], plan: PlanWithChildren, afterSave = false): Week[] {
  const bySlot = new Map(plan.days.map((day) => [`${day.week_number}:${day.day_of_week - 1}`, day]))
  return weeks.map((week) => withEffectiveWeekRange({
    ...week,
    days: week.days.map((day) => {
      const serverDay = bySlot.get(`${week.num}:${day.dow}`)
      const relabelled = relabelDaySchedule(
        day,
        plan.start_date,
        week.num,
        serverDay?.shifted_to_date ?? null,
        serverDay?.coach_date,
      )
      return {
        ...relabelled,
        ...(serverDay?.warmup_frozen || (afterSave && serverDay?.warmup_overrides !== undefined)
          ? readWarmups(serverDay, plan) : { warmupFrozen: undefined }),
        serverDayId: serverDay?.id ?? null,
        completedAt: serverDay?.completed_at ?? null,
      }
    }),
  }, plan.start_date))
}

/** Carry a reconciled live schedule into prescription history without replacing its content. */
export function projectWeekSchedule(
  weeks: Week[], authoritativeWeeks: Week[], preserveDraftCalendar = false,
): Week[] {
  return weeks.map((week) => {
    const authoritative = authoritativeWeeks.find((candidate) => candidate.num === week.num)
    if (!authoritative) return week
    return {
      ...week,
      range: preserveDraftCalendar ? week.range : authoritative.range,
      days: week.days.map((day) => {
        const schedule = authoritative.days.find((candidate) => candidate.dow === day.dow)
        if (!schedule) return day
        // A draft history slot from before an insertion must stay absent. Giving
        // it the newly saved ID would resurrect the day when the coach undoes.
        if (preserveDraftCalendar && day.rest && !day.rows.length && !day.serverDayId && !day.completedAt) return day
        const identified = { ...day, warmupFrozen: schedule.warmupFrozen, warmupBaseline: schedule.warmupBaseline,
          ...(schedule.warmupFrozen ? { warmupOverrides: schedule.warmupOverrides } : {}),
          serverDayId: schedule.serverDayId, completedAt: schedule.completedAt }
        if (preserveDraftCalendar) return identified
        return {
          ...identified,
          shiftedToDate: schedule.shiftedToDate,
          shiftBadge: schedule.shiftBadge,
          dowLabel: schedule.dowLabel,
          dateLabel: schedule.dateLabel,
        }
      }),
    }
  })
}

export function currentPlanWeek(startDate: string): number {
  const start = addDays(startDate, 0)
  const today = new Date()
  const dayDiff = Math.floor((today.getTime() - start.getTime()) / 86_400_000)
  return dayDiff >= 0 ? Math.floor(dayDiff / 7) + 1 : -1
}

export function dateOnlyDiff(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number)
  const [toYear, toMonth, toDay] = to.split('-').map(Number)
  return Math.round((
    Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay)
  ) / 86_400_000)
}

export type StudentPlanCursor =
  | {
      kind: 'day'
      dayId: string
      weekNumber: number
      dayOrdinal: number
      calendarDate: string
      lagDays: number
    }
  | { kind: 'completed' }

/**
 * Derive the athlete's progress cursor from completion metadata only. Calendar
 * time affects the lag annotation, never which plan day is selected.
 *
 * Returning null is deliberate for draft/history plans, empty published plans,
 * and legacy responses that omit completed_at on any day: partial metadata
 * cannot safely distinguish a pending day from an old wire shape.
 */
export function deriveStudentPlanCursor(
  plan: PlanWithChildren,
  localToday = isoDate(new Date()),
): StudentPlanCursor | null {
  const trainingDays = plan.days.filter(day => !day.is_rest && !day.is_placeholder)
  if (plan.status !== 'published' || trainingDays.length === 0) return null
  if (trainingDays.some((day) => !Object.hasOwn(day, 'completed_at'))) return null

  const ordered = trainingDays
    .map((day, stableIndex) => ({ day, stableIndex }))
    .sort((a, b) => (
      a.day.week_number - b.day.week_number
      || a.day.day_of_week - b.day.day_of_week
      || a.stableIndex - b.stableIndex
    ))
  const pending = ordered.find(({ day }) => day.completed_at == null && day.skip?.status !== 'approved')?.day
  if (!pending) return { kind: 'completed' }

  const weekDows = trainingDays
    .filter((day) => day.week_number === pending.week_number)
    .map((day) => day.day_of_week - 1)
  const dayOrdinal = trainingDayOrdinalFromDows(weekDows, pending.day_of_week - 1)
  if (dayOrdinal == null) return null
  const calendarDate = pending.shifted_to_date
    ?? isoDate(planDayDate(plan.start_date, pending.week_number, pending.day_of_week - 1))
  const lagDays = Math.max(0, dateOnlyDiff(calendarDate, localToday))

  return {
    kind: 'day',
    dayId: pending.id,
    weekNumber: pending.week_number,
    dayOrdinal,
    calendarDate,
    lagDays,
  }
}

export function relabelWeeksForStartDate(weeks: Week[], startDate: string): Week[] {
  const curWeek = currentPlanWeek(startDate)
  return weeks.map((week) => ({
    ...week,
    range: planWeekRangeLabel(startDate, week.num),
    isCurrent: week.num === curWeek,
    days: week.days.map((day) => ({
      ...day,
      dowLabel: planDayDowLabel(startDate, week.num, day.dow),
      dateLabel: planDayDateLabel(startDate, week.num, day.dow),
      shiftedToDate: null,
      shiftBadge: null,
    })),
  }))
}

function emptyWeek(startDate: string, num: number): Week {
  return {
    num,
    num2: String(num).padStart(2, '0'),
    range: planWeekRangeLabel(startDate, num),
    isCurrent: num === currentPlanWeek(startDate),
    vol: '',
    days: Array.from({ length: 7 }, (_, dow) => ({
      dow,
      dowLabel: planDayDowLabel(startDate, num, dow),
      dateLabel: planDayDateLabel(startDate, num, dow),
      shiftedToDate: null,
      shiftBadge: null,
      rest: true,
      rows: [],
    })),
  }
}

/** Resize only the grid's week shell. Existing day/row objects are preserved;
 * newly added weeks are empty and calendar-labelled from Day 1. */
export function resizeWeeksForCount(weeks: Week[], count: number, startDate: string): Week[] {
  const bounded = Math.max(1, Math.min(52, count))
  if (bounded <= weeks.length) return weeks.slice(0, bounded)
  const next = [...weeks]
  for (let num = weeks.length + 1; num <= bounded; num++) next.push(emptyWeek(startDate, num))
  return next
}

export function planTarget(target: string | null | undefined): string | undefined {
  return target && /^[a-z_]{1,32}$/.test(target) ? target : undefined
}

export function mapExercise(ex: Omit<PlanExerciseResponse, 'sets' | 'plan_day_id'> & { plan_day_id?: string; sets: OpaqueSetSpec[] }, catalog: Pick<Catalog, 'get'>): ExerciseRow {
  const entry = catalog.get(ex.exercise_id)
  const name = entry?.name ?? STABLE_ZH.unknownExercise
  const custom = entry?.custom ?? false
  const sets = [...ex.sets].sort((a, b) => a.set_number - b.set_number)

  if (sets.length === 0) {
    // notes-only accessory
    return {
      id: ex.id, ...(ex.row_key ? { rowKey: ex.row_key } : {}), serverRowId: ex.id, serverSortOrder: ex.sort_order,
      hasLogs: ex.has_logs ?? false, conflictMessage: null,
      ...(ex.tempo ? { tempo: ex.tempo.map(({ seconds, phase }) => ({ seconds, phase })) } : {}),
      ...(planTarget(ex.target) ? { planTarget: ex.target! } : {}), exerciseId: ex.exercise_id, name, ...(entry?.nameEn ? { nameEn: entry.nameEn } : {}), ku: !custom, custom, isMain: ex.is_main_lift,
      aux: true, reps: '—', mode: 'kg', intensity: null, weightMode: 'uniform', boxes: [], note: ex.notes ?? '',
    }
  }

  const groups: OpaqueSetSpec[][] = []
  let previous: string | undefined
  for (const set of sets) {
    const kind = segmentKind(set)
    if (kind !== previous) groups.push([])
    groups[groups.length - 1].push(set)
    previous = kind
  }
  const [first, ...backoffs] = groups.map(mapSegment)
  return withOpaqueSets({
    id: ex.id, ...(ex.row_key ? { rowKey: ex.row_key } : {}), serverRowId: ex.id, serverSortOrder: ex.sort_order,
    hasLogs: ex.has_logs ?? false, conflictMessage: null,
    ...(ex.tempo ? { tempo: ex.tempo.map(({ seconds, phase }) => ({ seconds, phase })) } : {}),
    ...(planTarget(ex.target) ? { planTarget: ex.target! } : {}), exerciseId: ex.exercise_id, name, ...(entry?.nameEn ? { nameEn: entry.nameEn } : {}), ku: !custom, custom, isMain: ex.is_main_lift,
    aux: false, ...first, ...(backoffs.length ? { backoffs } : {}),
    note: ex.notes ?? '',
  }, sets)
}

function segmentKind(set: OpaqueSetSpec) {
  const bodyweight = set.load_mode === 'bodyweight' || isLegacyBodyweightSet(set)
  const legacy = !bodyweight && set.load_mode == null
  const effort = legacy && set.intensity_mode === 'rpe' ? 'rpe' : intensityFromSet(set)?.mode
  const weight = bodyweight ? 'bodyweight' : set.top_set_drop_kg != null ? 'drop'
    : set.load_mode === 'free_weight' || set.load_mode === 'weight_range' ? set.load_mode
    : set.target_weight != null || (legacy && set.intensity_mode === 'weight') ? 'kg' : 'none'
  return JSON.stringify([set.ref_row_key ?? null, set.ref_set_number ?? null, set.pct_lift ?? null, set.target_reps, set.target_reps_max, set.set_type === 'failed',
    effort === 'pct' ? set.pct_anchor ?? 'one_rm' : effort === 'fixed_weight' ? null : effort, weight])
}

function mapSegment(sets: OpaqueSetSpec[]): ExerciseSegment {
  const drop = sets[0].top_set_drop_kg != null
  const bodyweight = sets.every((s) => s.load_mode === 'bodyweight'
    || isLegacyBodyweightSet(s))
  const legacyRpeSource = !bodyweight && sets.every((set) => (
    set.load_mode == null && set.intensity_mode === 'rpe'
  ))
  const legacyWeightSource = !bodyweight && sets.every((set) => (
    set.load_mode == null && set.intensity_mode === 'weight'
  ))
  const loadMode = sets[0].load_mode ?? null
  const uniformLoadMode = sets.every((set) => (set.load_mode ?? null) === loadMode)
  // A homogeneous segment can still straddle two generations of RPE wire data.
  const efforts = sets.map(set => !bodyweight && set.load_mode == null && set.intensity_mode === 'rpe'
    ? { mode: 'rpe' as const, value: optionalNum(set.target_value), high: '' }
    : intensityFromSet(set))
  const first = uniformLoadMode || bodyweight || efforts[0]?.mode === 'rpe' ? efforts[0] : null
  const intensity = first?.mode === 'rpe_range'
    ? { ...first, ...rangeFromSets(efforts.map(e => ({ value: e?.value ?? '', high: e?.high ?? '' }))) }
    : first
  const weightRange = uniformLoadMode && loadMode === 'weight_range' ? rangeFromSets(sets.map(weightBounds)) : undefined
  const singleValueMode = intensity?.mode === 'pct' || intensity?.mode === 'rpe' || intensity?.mode === 'rir'
  const intensityBoxes: SetBox[] = sets.map((set, index) => {
    const value = legacyRpeSource ? optionalNum(set.target_value) : efforts[index]?.value ?? ''
    return { empty: value === '', val: value }
  })
  const boxes: SetBox[] = sets.map((s) => {
    if (drop) return { empty: false, val: optionalNum(s.top_set_drop_kg) }
    if (bodyweight || loadMode === 'free_weight') return { empty: true, val: '' }
    const weight = s.target_weight ?? (s.load_mode == null && s.intensity_mode === 'weight' ? s.target_value : null)
    return { empty: weight == null, val: optionalNum(weight) }
  })
  const baseReps = sets[0].target_reps
  const repsMax = sets[0].target_reps_max
  const hasAmrap = sets.some((s) => s.set_type === 'amrap')
  const reps = sets.every(set => set.set_type === 'failed') ? STABLE_ZH.failureReps : repsMax != null && repsMax > baseReps
    ? `${baseReps}-${repsMax}`
    : hasAmrap ? `${baseReps}+` : String(baseReps)
  return {
    ...(sets[0].ref_row_key && sets[0].ref_set_number ? {
      reference: { rowKey: sets[0].ref_row_key, setNumber: sets[0].ref_set_number },
    } : {}),
    ...(sets[0].pct_lift ? { pctLift: sets[0].pct_lift } : {}),
    ...(drop ? { topSetDrop: true } : {}),
    reps,
    // `mode: rpe` is provenance only: reconcile keeps load_mode=null until an
    // explicit row edit materializes the first-class intensity fields.
    mode: bodyweight ? 'bodyweight' : legacyRpeSource ? 'rpe' : 'kg',
    ...(bodyweight && (loadMode === 'bodyweight' || intensity) ? { bodyweightIntensity: true } : {}),
    ...(legacyWeightSource ? { legacyWeightSource: true } : {}),
    ...((legacyRpeSource || singleValueMode) ? {
      intensityMode: intensityModeForBoxes(intensityBoxes),
      intensityBoxes,
    } : {}),
    ...(intensity?.mode === 'pct' ? { pctAnchor: sets.find(s => s.pct_anchor)?.pct_anchor ?? 'one_rm' } : {}),
    ...(weightRange ? { weightRange } : {}),
    ...(legacyRpeSource ? {} : {
      intensity,
    }),
    weightMode: !drop && loadMode === 'free_weight' ? 'free_weight' : weightModeForBoxes(boxes),
    boxes,
  }
}

export function mapPlanToWeeks(plan: PlanWithChildren, catalog: Catalog): Week[] {
  // today's week (relative to start_date), for the "current week" marker
  const curWeek = currentPlanWeek(plan.start_date)

  // index backend days by week -> day_of_week
  const byWeek = new Map<number, Map<number, PlanDayResponse>>()
  for (const day of plan.days) {
    if (!byWeek.has(day.week_number)) byWeek.set(day.week_number, new Map())
    byWeek.get(day.week_number)!.set(day.day_of_week, {
      ...day,
      exercises: [...day.exercises].sort((a, b) => a.sort_order - b.sort_order),
    })
  }

  const weeks: Week[] = []
  for (let w = 1; w <= plan.plan_weeks; w++) {
    const dayMap = byWeek.get(w)
    const days: DayCol[] = []
    for (let dow = 0; dow < 7; dow++) {
      const serverDay = dayMap?.get(dow + 1)
      const exs = serverDay?.exercises
      const day: DayCol = {
        ...readWarmups(serverDay, plan),
        dow,
        dowLabel: '',
        dateLabel: '',
        serverDayId: serverDay?.id ?? null,
        completedAt: serverDay?.completed_at ?? null,
        // A persisted empty training day is still a card, distinct from a rest slot.
        rest: serverDay?.is_rest ?? !serverDay,
        ...(serverDay?.is_rest !== undefined ? { dayType: serverDay.is_rest ? 'rest' as const : 'training' as const } : {}),
        rows: exs?.map((exercise) => mapExercise(exercise, catalog)) ?? [],
      }
      days.push(relabelDaySchedule(
        day,
        plan.start_date,
        w,
        serverDay?.shifted_to_date ?? null,
        serverDay?.coach_date,
      ))
    }
    weeks.push(withEffectiveWeekRange({
      num: w,
      num2: String(w).padStart(2, '0'),
      range: '',
      isCurrent: w === curWeek,
      vol: '',
      days,
    }, plan.start_date))
  }
  return weeks
}
