import { sha256 } from './sha256'
import type { AIWeekResult, ImportBlock, WeekRequest } from '../../../../api/planImports'
import type { ImportItem } from '../../../../api/batchImports'
import type { ImportSheet, SheetRegion } from '../sheets'
import type { Answer } from '../importQuestions'
import { recoverWeeks, type Decision, type Retry } from '../weekRecovery'
import { resolvedWeekdays } from '../weekdayQuestions'
import { sourceCells, reviewWeeks, prepareImport } from '../importFlow'
import { importCalendar } from '../index'
import { canLeaveBlank } from './model'
import { weekdayIndex } from '../../components/PlanCalendarControls'
import { shiftISODate } from '../../mapping'
import { defaultImportWeekdays } from '../aiWeeks'
import { isBoundNoSets, type ExerciseRow, type Week } from '../../types'
import { mapRows } from '../../references'
import { shorthand } from '../../prescriptionShorthand'
import type { BatchPlanDayBody } from '../../../../api/types'

// Derive each UUID from the persisted file UUID even without Web Locks.
export function derivedId(id: string, n: number) {
  const suffix = (parseInt(id.slice(-8), 16) + n) >>> 0
  return id.slice(0, -8) + suffix.toString(16).padStart(8, '0')
}
export function newPart(
  part: { name: string; block: ImportBlock; indexes: number[] },
  fileId: string,
  ordinal: number,
): Part {
  return {
    ...part,
    // Leave room for the ids of the plans a long block is split into.
    id: derivedId(fileId, (ordinal + 1) * 1000),
    results: [],
    answers: new Map(),
    weekdays: new Map(),
    decisions: new Map(),
    regions: {},
    starts: {},
  }
}
export interface Part {
  name: string
  block: ImportBlock
  indexes: number[]
  id: string
  results: AIWeekResult[]
  answers: Map<string, Answer>
  weekdays: Map<string, number>
  decisions: Map<number, Decision>
  regions: Record<number, SheetRegion>
  starts: Record<number, WeekRequest['day_starts']>
  retries?: { indexes: number[]; action: Retry }[]
  schedule?: { start: string; estimated: boolean; days: number[] }
  duplicate?: ImportItem
  // Import even if it repeats another plan.
  force?: boolean
  error?: string
  limit?: boolean
}
// Keep a single projection for each immutable checkpoint. Answers and rereads
// explicitly invalidate it. No closures or derived cells go into IndexedDB.
const reviews = new WeakMap<Part, ReturnType<typeof project>>()
export function invalidate(part: Part) {
  reviews.delete(part)
}
export function review(part: Part, sheets: ImportSheet[]) {
  const cached = reviews.get(part)
  if (cached) return cached
  const result = project(part, sheets)
  reviews.set(part, result)
  return result
}
function project(part: Part, sheets: ImportSheet[]) {
  const { cellsFor } = sourceCells(sheets, part.block, part.regions)
  const results = part.indexes.flatMap((i) => part.results.filter((w) => w.index === i))
  const recovered = recoverWeeks(results, part.block, part.decisions)
  const weekday = resolvedWeekdays(recovered.weeks, part.weekdays)
  const review = reviewWeeks(recovered, weekday, part.answers, cellsFor)
  const weeks = review.goodWeeks
  const exercises = weeks.flatMap((w) => w.days.flatMap((d) => d.exercises))
  const training = weeks.map((w) => w.days.filter((d) => !d.rest)).find((days) => days.length) ?? []
  const days = training.flatMap((d) => (d.weekday === null ? [] : [d.weekday]))
  const count = training.length || part.block.weeks.find((w) => part.indexes.includes(w.index))?.training_days || 1
  // A skipped week leaves a gap in a dated sheet. Without dates the later weeks move up.
  const dates = part.indexes.map((i) => {
    const w = part.results.find((w) => w.index === i)
    return (w && !('error' in w) && w.start_date) || part.block.weeks.find((w) => w.index === i)?.start_date
  })
  const anchor = dates.findIndex(Boolean)
  if (anchor >= 0) {
    let next = shiftISODate(dates[anchor]!, -7 * anchor)
    for (let i = 0; i < dates.length; i++) {
      dates[i] ||= next
      next = shiftISODate(dates[i]!, 7)
    }
  }
  const kept = part.indexes.flatMap((index, i) => (recovered.omitted.has(index) ? [] : [{ index, date: dates[i] }]))
  const calendar = kept.flatMap((w) => w.date ?? []).sort()
  const source = calendar[0] ?? ''
  const start = source || part.schedule?.start || ''
  return {
    ...review,
    // Settle which weeks count before asking for a date. Exercises can wait until after it.
    pending: start ? review.pending : weekday.pending + review.recovery.filter((q) => !q.decision && q.reason !== 'days').length,
    weekday,
    cellsFor,
    exercises,
    days,
    count,
    start,
    dates: new Map(kept.map((w) => [w.index, w.date])),
    source,
    weeks: source
      ? Math.ceil((Date.parse(calendar.at(-1)!) - Date.parse(source)) / (7 * 86400000)) + 1
      : kept.length,
    empty: recovered.emptyWeeks,
  }
}

export function prescriptions(part: Part, r: ReturnType<typeof review>) {
  const first = weekdayIndex(r.start)
  const days = part.schedule?.days ?? (r.days.length ? r.days : defaultImportWeekdays(r.count))
  const weeks = r.goodWeeks.map((w) => ({ ...w, start_date: r.dates.get(w.index) ?? null }))
  return prepareImport(weeks, days, first, part.decisions, !r.source, r.start, r.empty).parsed
}

// The one rule for leaving anything blank, on screen and when saving.
export function blankAllowed(part: Part, r: ReturnType<typeof review>, bound: boolean) {
  if (!r.start || r.weekday.pending || r.weeks > 12) return false
  try {
    // Weeks with something open belong to the plan until the coach skips it.
    const open = new Set([
      ...r.recovery.flatMap((q) => (q.decision ? [] : q.indexes)),
      ...r.questions.flatMap((q) => q.members.flatMap((m) => (m.answer ? [] : m.index))),
    ])
    const missing = [...open].filter((index) => !r.goodWeeks.some((w) => w.index === index))
    const goodWeeks = [...r.goodWeeks, ...missing.map((index) => ({ index, start_date: null, days: [] }))]
    const whole = { ...r, goodWeeks, empty: new Set([...r.empty, ...open]) }
    const { startDate, weeks } = importCalendar(prescriptions(part, whole), r.start)
    return canLeaveBlank(bound, startDate, weeks.length)
  } catch {
    return false
  }
}
// An empty week has nothing missing. It is part of the calendar.
const unreadWeeks = (part: Part) =>
  recoverWeeks(part.results, part.block, part.decisions).questions.flatMap((q) =>
    q.decision === 'blank' && q.reason !== 'EMPTY_WEEK' ? q.indexes : [],
  )
export const hasBlanks = (part: Part) =>
  [...part.answers.values()].some((a) => a.choice === 'blank') || unreadWeeks(part).length > 0
export function reopenBlanks(part: Part) {
  part.answers = new Map([...part.answers].filter(([, a]) => a.choice !== 'blank'))
  for (const index of unreadWeeks(part)) part.decisions.delete(index)
  invalidate(part)
}

// Limits of the server's plan schema. It refuses the whole plan over one row, and the draft is saved
// through the same schema later. The other limits are the editor's own, see `isBoundNoSets`.
const MAX_NOTE = 500
const MAX_SETS = 30
// What was left blank is written at the end of the note, so then the end stays. Never keep half a surrogate pair.
function clip({ note, importDoubts }: ExerciseRow, length = MAX_NOTE) {
  if (note.length <= length) return note
  if (importDoubts?.includes('left_blank')) return note.slice(note.length - Math.max(0, length)).replace(/^[\uDC00-\uDFFF]/, '')
  return note.slice(0, Math.max(0, length)).replace(/[\uD800-\uDBFF]$/, '')
}
function writtenOut(row: ExerciseRow) {
  const text = shorthand({ ...row, reps: row.reps || '—', reference: undefined }).slice(0, MAX_NOTE)
  return [clip(row, MAX_NOTE - 3 - text.length), text].filter(Boolean).join(' · ')
}
// Both the plan and its draft.
export const withinLimits = (weeks: Week[]) =>
  mapRows(weeks, (row) =>
    row.boxes.length > MAX_SETS
      ? { ...row, note: writtenOut(row), boxes: [], reps: '', intensity: null, intensityBoxes: undefined }
      : { ...row, note: clip(row) },
  )
// What the plan itself holds. The editor opens a draft from `review`, but history keeps no review, and the
// server decides which one it is. So nothing read from the sheet may be missing here: sets without a load
// become a free weight, and whatever sets cannot express goes into the note.
export function keepPrescriptions(weeks: Week[]) {
  return mapRows(weeks, (row) => {
    const free =
      !row.intensity && row.boxes.length && row.boxes.every((b) => b.empty)
        ? { ...row, mode: 'kg' as const, weightMode: 'free_weight' as const }
        : row
    // Complete, or only a name.
    if (row.boxes.length ? !isBoundNoSets(free) : !row.reps && !row.intensity) return free
    return { ...row, note: writtenOut(row) }
  })
}

// Two plans are the same only if what is saved is the same, notes included. Rows without a name are not
// saved, so the draft's go in as they are. Row keys are random: compare positions.
export function signature(days: BatchPlanDayBody[], weeks: Week[]) {
  const rows = new Map(days.flatMap((d) => d.exercises.map((x, i) => [x.row_key, i])))
  const unsaved = weeks.flatMap((w) =>
    w.days.flatMap((d) =>
      d.rows.flatMap((r, i) =>
        r.exerciseId ? [] : [[w.num, d.dow, i, r.name, r.reps, r.note, r.intensity, r.boxes, r.intensityBoxes]],
      ),
    ),
  )
  return sha256(
    JSON.stringify([days, unsaved], (key, value) =>
      key === 'row_key' ? undefined : key === 'ref_row_key' ? (rows.get(value) ?? null) : value,
    ),
  )
}
