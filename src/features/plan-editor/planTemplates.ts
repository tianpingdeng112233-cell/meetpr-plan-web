import type { CreatePlanSetBody, TemplateContent, TemplateExercise, TemplateSet } from '../../api/types'
import { S } from '../../i18n/strings'
import { blockDayDeletionLocked, isBlockTrainingDay } from './blockGridModel'
import { copyTargets, mapRows, remapReferences, withRowKeys } from './references'
import { editSegment, prescriptionRows } from './types'
import { isValidDrop, isValidIntensityValue, isValidReps } from './inputGuard'
import { activeImportDoubts } from './import/doubts'
import { addDays, DOW_LABELS, mapExercise, planDayDowLabel, planDayDateLabel, resizeWeeksForCount, withEditedDays, type Catalog } from './mapping'
import { rowToDesired } from './reconcile'
import type { DayCol, ExerciseRow, Week } from './types'

export type WeekRange = [number, number]
export function toggleTemplateWeek(range: WeekRange | null, week: number): WeekRange | null {
  if (!range) return [week, week]
  const [first, last] = range
  if (week < first) return [week, last]
  if (week > last) return [first, week]
  if (first === last) return null
  if (week === first) return [first + 1, last]
  return [first, week === last ? last - 1 : week]
}

const monday = '2000-01-03'
const startWeekday = (date?: string | null) => date ? (addDays(date, 0).getDay() + 6) % 7 : 0

function templateSet(set: CreatePlanSetBody) {
  const legacy = set.load_mode == null
  const pct = set.pct_anchor !== 'e1rm' ? set.target_pct : null
  const rpe = set.target_rpe ?? (legacy && set.intensity_mode === 'rpe' ? set.target_value : null)
  const load = pct != null ? 'pct' : rpe != null ? 'rpe' : null
  const value = pct ?? rpe
  const supported = load && value != null && isValidIntensityValue(load, value)
  const noNumericWeight = set.load_mode === 'bodyweight' || set.load_mode === 'free_weight' ? set.load_mode : null
  const weightOnly = noNumericWeight && set.target_pct == null && set.target_rpe == null
    && set.rir_target == null && set.rpe_low == null && set.rpe_high == null ? noNumericWeight : null
  const hasLoad = set.load_mode != null
    || set.target_weight != null || (legacy && set.target_value != null) || set.rir_target != null
  const drop = set.top_set_drop_kg
  const result: TemplateSet = {
    ...(supported && load === 'pct' && set.pct_anchor === 'top_set' ? { pct_anchor: 'top_set' } : {}),
    ...(supported && load === 'pct' && set.pct_lift ? { pct_lift: set.pct_lift } : {}),
    ...((drop != null || (supported && set.pct_anchor === 'top_set')) && set.ref_row_key && set.ref_set_number
      ? { ref_row_key: set.ref_row_key, ref_set_number: set.ref_set_number } : {}),
    ...(drop != null ? { top_set_drop_kg: drop } : {}),
    set_number: set.set_number, target_reps: set.target_reps, target_reps_max: set.target_reps_max ?? null,
    set_type: set.set_type, load_mode: drop != null ? 'free_weight' : supported ? load : weightOnly,
    target_pct: supported && load === 'pct' ? Number(value) : null,
    target_rpe: supported && load === 'rpe' ? Number(value) : null,
  }
  return { result, needsReview: !supported && !weightOnly && hasLoad }
}

function templateExercise(row: ExerciseRow, sort_order: number, preserveReview: boolean): TemplateExercise {
  const desired = rowToDesired(row)
  if (!desired || !desired.sets.length || prescriptionRows(row).some(part =>
    !part.boxes.length || !isValidReps(part.reps) || (part.topSetDrop && part.boxes.some(b => b.empty || !isValidDrop(b.val)))
  )) throw new Error(S.block.templateIncomplete)
  const sets = desired.sets.map(templateSet)
  return {
    ...(row.rowKey ? { row_key: row.rowKey } : {}),
    tempo: desired.tempo,
    exercise_id: desired.exercise_id, sort_order, is_main_lift: row.isMain, ...(row.planTarget ? {target: row.planTarget} : {}),
    needs_review: prescriptionRows(row).some(part => part.reference === null || part.pctLift === null)
      || sets.some(s => s.needsReview) || (preserveReview && activeImportDoubts(row.importDoubts).length > 0),
    sets: sets.map(s => s.result),
  }
}

export function hasTemplateExercises(day: DayCol) {
  return isBlockTrainingDay(day) && day.rows.length > 0
}

export function templateContent(weeks: Week[], start?: string | null, preserveReview = false): TemplateContent {
  const first = startWeekday(start)
  const rows = weeks.flatMap(w => w.days.filter(hasTemplateExercises).flatMap(d => d.rows))
  const keys = new Set(rows.map(r => r.rowKey))
  // Templates without links keep their original compact wire format.
  const linked = rows.some(row => prescriptionRows(row).some(part => part.reference !== undefined || part.pctLift === null))
  const copy = copyTargets(rows)
  const prepare = (row: ExerciseRow) => {
    if (!linked) return { ...row, rowKey: undefined }
    return preserveReview ? remapReferences(row, key => keys.has(key) ? key : null) : copy(row)
  }
  return { weeks: weeks.map(week => ({ days: week.days.filter(hasTemplateExercises).map(day => ({
    day_of_week: (first + day.dow) % 7 + 1, exercises: day.rows.map((row,i) => templateExercise(prepare(row),i,preserveReview)),
  })).sort((a,b) => a.day_of_week - b.day_of_week) })) }
}

export function templateTrainingDays(content: TemplateContent) {
  return content.weeks.map(week => Array.from({length: 7}, (_, d) => week.days.some(day => day.day_of_week === d + 1 && day.exercises.length > 0)))
}

interface PlaceOptions {
  startDate?: string | null
  rowPrefix: string
  catalog?: Pick<Catalog, 'get'>
  hasRecords?: (day: DayCol) => boolean
}

export function templatePlacement(weeks: Week[], count: number, start: number, hasRecords?: PlaceOptions['hasRecords']) {
  const end = start + count - 1
  const blockedWeeks = weeks.filter(w => w.num >= start && w.num <= end
    && w.days.some(day => blockDayDeletionLocked(day) || hasRecords?.(day))).map(w => w.num)
  const allowed = count > 0 && start >= 1 && start <= weeks.length && end <= 52 && !blockedWeeks.length
  return { allowed, blockedWeeks, extraWeeks: Math.max(0, end - weeks.length), end }
}

function copyExercise(ex: TemplateExercise, id: string, catalog: Pick<Catalog, 'get'>, blankMode: 'free_weight' | null): ExerciseRow {
  let row = mapExercise({ ...ex, id, target: ex.target ?? null, notes: null,
    sets: ex.sets.map(set => ({ ...set, load_mode: set.load_mode ?? (ex.needs_review ? null : blankMode),
      top_set_drop_kg: set.top_set_drop_kg?.toString() ?? null,
      target_pct: set.target_pct?.toString() ?? null,
      target_rpe: set.target_rpe?.toString() ?? null, rest_seconds: null, coach_note: null })),
  }, catalog)
  // Templates carry one review flag. A cropped link has no wire pair,
  // so keep a keyed, flagged relative segment in the explicit picker state.
  if (ex.row_key && ex.needs_review) {
    for (const [i, part] of prescriptionRows(row).entries()) {
      if ((part.topSetDrop || part.pctAnchor === 'top_set') && !part.reference) {
        row = editSegment(row, i, current => ({ ...current, reference: null }))
      }
    }
  }
  return { ...row, serverRowId: null, serverSortOrder: null, ...(ex.needs_review ? {importDoubts: ['inferred']} : {}) }
}

export function placeTemplate(content: TemplateContent, weeks: Week[], start: number, options: PlaceOptions) {
  const placement = templatePlacement(weeks, content.weeks.length, start, options.hasRecords)
  if (!placement.allowed) return { ...placement, weeks }
  const resized = resizeWeeksForCount(weeks, Math.max(weeks.length, placement.end), options.startDate ?? monday)
  const catalog = options.catalog ?? new Map()
  const next = resized.map(week => {
    const source = content.weeks[week.num - start]
    return source ? copyTemplateWeek(source, week, options.startDate ?? monday, options.rowPrefix, catalog, 'free_weight') : week
  })
  const span = next.slice(start - 1, placement.end)
  const copy = copyTargets(span.flatMap(w => w.days.flatMap(d => d.rows)))
  next.splice(start - 1, span.length, ...mapRows(span, copy))
  return { ...placement, weeks: next }
}

function copyTemplateWeek(source: TemplateContent['weeks'][number], week: Week, startDate: string,
  rowPrefix: string, catalog: Pick<Catalog, 'get'>, blankMode: 'free_weight' | null): Week {
  const first = startWeekday(startDate)
  return withEditedDays({ ...week, importDoubts: undefined }, Array.from({length:7}, (_,dow) => {
    const day = week.days.find(d => d.dow === dow) ?? {
      dow, dowLabel: planDayDowLabel(startDate, week.num, dow),
      dateLabel: planDayDateLabel(startDate, week.num, dow), rest: true, rows: [],
    }
    const templateDay = source.days.find(d => d.day_of_week === (first + day.dow) % 7 + 1)
    if (!templateDay?.exercises.length) return { dow: day.dow, dowLabel: day.dowLabel, dateLabel: day.dateLabel, rest: true, rows: [] }
    return { ...day, warmupOverrides: day.warmupFrozen ? day.warmupOverrides : null, rest: false, dayType: 'training', releasedSortOrders: undefined,
      rows: [...templateDay.exercises].sort((a,b) => a.sort_order - b.sort_order).map((ex,i) =>
        copyExercise(ex, `${rowPrefix}-${week.num}-${day.dow}-${i}`, catalog, blankMode)),
    }
  }))
}

export function templateEditorWeeks(content: TemplateContent, catalog: Pick<Catalog, 'get'>) {
  return withRowKeys(resizeWeeksForCount([], content.weeks.length, monday).map((week, index) => {
    const copy = copyTemplateWeek(content.weeks[index], week, monday, 'template', catalog, null)
    return { ...copy, isCurrent: false, range: '',
      days: copy.days.map(day => ({...day, dowLabel: DOW_LABELS[day.dow], dateLabel: ''})),
    }
  }))
}

export function editTemplateWeek(weeks: Week[], weekNumber: number, action: 'copy' | 'insert' | 'delete', prefix: string) {
  if (action === 'delete' ? weeks.length <= 1 : weeks.length >= 52) return weeks
  const next = [...weeks]
  if (action === 'delete') next.splice(weekNumber - 1, 1)
  else {
    const source = weeks[weekNumber - 1]
    const copy = copyTargets(source.days.flatMap(day => day.rows))
    const days = source.days.map(day => action === 'copy'
      ? {...day, rows: day.rows.map((row,i) => ({...copy(row), id: `${prefix}-${day.dow}-${i}`}))}
      : {dow: day.dow, dowLabel: day.dowLabel, dateLabel: '', rest: true, rows: []})
    next.splice(weekNumber, 0, {...source, days})
  }
  return next.map((week,i) => ({...week, num: i+1, num2: String(i+1).padStart(2,'0')}))
}
