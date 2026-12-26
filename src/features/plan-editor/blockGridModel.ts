import { normalizeOverrides } from './warmups'
import { copyToWeeks, copyTargets } from './references'
import { rowSetCount } from './weeklySummary'
import type { ActualSet, StudentAddedExercise } from './actuals'
import type { DayCol, ExerciseRow, Week } from './types'
import { addDays, coachDateForDay, dowLabel, mdLabel, isoDate, withEditedDays } from './mapping'

export interface BlockCell { weekNumber: number; dx: number; dayNumber: number | null; day: DayCol | null }
export interface BlockColumn { dx: number; weekday: number; patternIndex: number | null }
export interface BlockGrid { columns: BlockColumn[]; rows: { week: Week; cells: BlockCell[] }[] }
export type BlockLayout = 'by-week' | 'by-day'

export type DayProgress = { kind: 'full' | 'untrained' } | { kind: 'partial'; count: number; total: number }

/** Walk the plan backwards so later records can mark an untouched earlier day. */
export function blockDayProgress(
  weeks: readonly Week[],
  actualsForRow: (row: ExerciseRow) => ActualSet[] | null,
  studentAddedByDay: ReadonlyMap<string, StudentAddedExercise[]>,
  pastPlan: boolean,
) {
  const labels = new Map<string, DayProgress>()
  let passed = pastPlan
  for (const week of [...weeks].sort((a, b) => b.num - a.num)) {
    for (const day of [...week.days].sort((a, b) => b.dow - a.dow)) {
      if (!day.serverDayId || !isBlockTrainingDay(day)) continue
      let count = 0
      let total = 0
      let recorded = !!studentAddedByDay.get(day.serverDayId)?.length
      for (const row of day.rows) {
        if (!row.serverRowId) continue
        const prescribed = row.opaqueSets?.length ?? rowSetCount(row)
        total += prescribed
        const sets = actualsForRow(row) ?? []
        if (sets.length) recorded = true
        count += sets.filter(set => set.set_index >= 0 && set.set_index < prescribed && (set.completed || set.failed)).length
      }
      if (total > 0 && count === total) labels.set(day.serverDayId, { kind: 'full' })
      else if (count > 0) labels.set(day.serverDayId, { kind: 'partial', count, total })
      else if (total > 0 && passed && !recorded) labels.set(day.serverDayId, { kind: 'untrained' })
      if (recorded) passed = true
    }
  }
  return labels
}

export const DAY_CARD_WIDTH = 944
export const DAY_CARD_MAX_HEIGHT = 700
export const DAY_CARD_INSET = 14

type HorizontalBounds = Pick<DOMRect, 'left' | 'right'>

export function byDayCardWidth(cardLeft: number, viewportRight: number) {
  return Math.max(766, Math.min(DAY_CARD_WIDTH, viewportRight - DAY_CARD_INSET - cardLeft))
}

/** Sticky weekday label plus its gutter: where the first week column starts, and
 * the leftmost position at which a week is still fully visible. */
const BY_DAY_LABEL_EDGE = 16 + 52 + 10

type ByDayCardFitInput = {
  cardLeft: number
  /** Left edge of the same day in the previous week; absent in the first week. */
  previousLeft?: number
  viewportLeft: number
  viewportRight: number
  scrollLeft: number
  maxScrollLeft: number
}

/**
 * By-day card width and the horizontal scroll (positive = right) that settles it.
 * All positions use viewport coordinates measured before scrolling.
 */
export function byDayCardFit(input: ByDayCardFitInput) {
  const { cardLeft, viewportLeft, viewportRight, scrollLeft, maxScrollLeft } = input
  const anchor = input.previousLeft ?? cardLeft
  const edge = viewportLeft + BY_DAY_LABEL_EDGE
  // Scroll left until the previous week clears the sticky label...
  const reveal = Math.min(scrollLeft, Math.max(0, edge - anchor))
  // ...or right past earlier weeks, as far as the card needs to reach full width,
  // without pushing the previous week under the sticky label.
  const shortfall = DAY_CARD_WIDTH - (viewportRight - DAY_CARD_INSET - cardLeft)
  const advance = reveal > 0 ? 0 : Math.max(0, Math.min(shortfall, anchor - edge, maxScrollLeft - scrollLeft))
  const left = cardLeft + reveal - advance
  const width = byDayCardWidth(left, viewportRight)
  const rightInset = Math.min(DAY_CARD_INSET, Math.max(0, viewportRight - viewportLeft - width))
  const overflow = Math.max(0, left + width + rightInset - viewportRight)
  return { width, scrollBy: advance + overflow - reveal }
}

/** Both rectangles and the result use viewport coordinates. */
export function dayCardLeft(cell: HorizontalBounds, viewport: HorizontalBounds, width: number) {
  const minimum = viewport.left + DAY_CARD_INSET
  const maximum = viewport.right - DAY_CARD_INSET - width
  if (cell.left <= maximum) return Math.max(minimum, cell.left)
  return Math.max(minimum, Math.min(maximum, cell.right - width))
}

export function dayCardColumnCount(cardWidth: number, columnWidth: number) {
  const gap = 10
  return Math.max(1, Math.ceil((cardWidth + gap) / (columnWidth + gap)))
}

/** Zero-based, end-exclusive week columns occupied by an in-flow card. */
export function blockEditColumns(column: number, count: number, cardWidth: number, columnWidth: number) {
  const end = column + dayCardColumnCount(cardWidth, columnWidth)
  return { start: column, end, extra: Math.max(0, end - count) }
}

/** Change presentation axes only; every cell retains its storage address. */
export function projectBlockGrid(grid: BlockGrid, layout: BlockLayout) {
  const weeks = grid.rows.map(row => row.week)
  return layout === 'by-day'
    ? { rowHeaders: grid.columns, columnHeaders: weeks, rows: grid.columns.map(column => grid.rows.map(row => row.cells[column.dx])) }
    : { rowHeaders: weeks, columnHeaders: grid.columns, rows: grid.rows.map(row => row.cells) }
}
/** Calendar offsets remain storage coordinates; Dx is only a projection. */
export function buildBlockGrid(weeks: readonly Week[], startDate?: string | null, weekdays: readonly number[] = [], extraWeekdays: readonly number[] = [], showRestDays = false): BlockGrid {
  const schedule = weeks.map(week => {
    const dates = new Map<DayCol, string>()
    const weekdays = new Map<DayCol, number>()
    const occupied = week.days.filter(isBlockOccupiedDay)
    for (const day of occupied) {
      if (!startDate) { weekdays.set(day, day.dow); continue }
      const date = coachDateForDay(startDate, week.num, day)
      dates.set(day, date)
      weekdays.set(day, (addDays(date, 0).getDay() + 6) % 7)
    }
    occupied.sort((a, b) => (startDate ? dates.get(a)!.localeCompare(dates.get(b)!) : 0) || a.dow - b.dow)
    return { occupied, weekdays }
  })
  const days = schedule.map(week => week.occupied)
  const weekdayOf = (day: DayCol, index: number) => schedule[index].weekdays.get(day)!
  const extras = [...new Set(extraWeekdays)].filter(weekday => !weekdays.includes(weekday)
    && days.some((week, index) => week.some(day => weekdayOf(day, index) === weekday)))
  const baseDays = days.map((week, index) => week.filter(day => !extras.includes(weekdayOf(day, index))))
  const count = Math.max(1, weekdays.length, ...baseDays.map(week => week.length))
  const columns = Array.from({ length: count }, (_, dx) => {
    const votes = new Map<number, number>()
    baseDays.forEach((weekDays, index) => {
      const day = weekDays[dx]
      if (!day) return
      const weekday = weekdayOf(day, index)
      votes.set(weekday, (votes.get(weekday) ?? 0) + 1)
    })
    // Ties retain the first observed weekday, making irregular legacy plans stable.
    const weekday = weekdays[dx] ?? [...votes].sort((a, b) => b[1] - a[1])[0]?.[0]
      ?? (startDate ? (addDays(startDate, 0).getDay() + 6) % 7 : 0)
    return { dx, weekday, patternIndex: dx as number | null }
  })
  if (!weekdays.length) {
    // A one-week insertion can make ordinal voting repeat the final weekday.
    // Reconstruct that extra column from the tree, without changing legacy
    // fallback placement or collapsing genuinely coincident shifted days.
    const seen = new Set<number>()
    let removedDuplicate = false
    for (let index = columns.length - 1; index >= 0; index--) {
      const weekday = columns[index].weekday
      if (columns.slice(0, index).some(column => column.weekday === weekday)
        && !days.some((week, wi) => week.filter(day => weekdayOf(day, wi) === weekday).length > 1)) {
        columns.splice(index, 1); removedDuplicate = true
      }
    }
    columns.forEach((column, index) => { column.patternIndex = index; seen.add(column.weekday) })
    if (removedDuplicate) for (const [index, week] of days.entries()) for (const day of week) {
      const weekday = weekdayOf(day, index)
      if (!seen.has(weekday) && !extras.includes(weekday)) extras.push(weekday)
    }
  }
  const firstWeekday = startDate ? (addDays(startDate, 0).getDay() + 6) % 7 : 0
  for (const weekday of extras) {
    const position = columns.findIndex(column => (column.weekday - firstWeekday + 7) % 7 > (weekday - firstWeekday + 7) % 7)
    columns.splice(position < 0 ? columns.length : position, 0, { dx: 0, weekday, patternIndex: null })
  }
  if (showRestDays) {
    // Calendar columns do not inherit ordinal-vote duplicates. Extra copies only
    // exist for genuine coincident shifted days, whose identities must stay visible.
    const calendar = Array.from({ length: 7 }, (_, weekday) => {
      const count = Math.max(1, ...days.map((week, index) => week.filter(day => weekdayOf(day, index) === weekday).length))
      return Array.from({ length: count }, (_, copy) => ({ dx: 0, weekday,
        patternIndex: copy === 0 ? columns.find(column => column.weekday === weekday)?.patternIndex ?? null : null }))
    }).flat()
    columns.splice(0, columns.length, ...calendar)
  } else {
    // A saved pattern or the other weeks' votes may omit a shifted coach date.
    // Keep the exception visible without changing the editable pattern.
    days.forEach((week, index) => {
      for (const day of week) {
        if (!day.shiftBadge?.coachDate) continue
        const weekday = weekdayOf(day, index)
        const count = week.filter(candidate => weekdayOf(candidate, index) === weekday).length
        for (let n = columns.filter(column => column.weekday === weekday).length; n < count; n++) {
          columns.push({ dx: 0, weekday, patternIndex: null })
        }
      }
    })
  }
  // Saved patterns and ordinal votes can be out of calendar order. Normalize
  // display positions only; patternIndex still addresses the original edit slot.
  columns.sort((a, b) => ((a.weekday - firstWeekday + 7) % 7) - ((b.weekday - firstWeekday + 7) % 7))
  columns.forEach((column, dx) => { column.dx = dx })
  return { columns, rows: weeks.map((week, index) => {
    const cells: BlockCell[] = columns.map(({ dx }) => ({ weekNumber: week.num, dx, dayNumber: null, day: null }))
    const unmatched: DayCol[] = []
    for (const day of days[index]) {
      const weekday = weekdayOf(day, index)
      const slot = columns.find(column => column.weekday === weekday && !cells[column.dx].day)
      if (slot) cells[slot.dx].day = day
      else unmatched.push(day)
    }
    // Reserve matching weekdays first; irregular legacy dates fill the remaining slots in order.
    for (const day of unmatched) cells.find(cell => !cell.day && columns[cell.dx].patternIndex !== null)!.day = day
    const training = days[index].filter(isBlockTrainingDay)
    for (const cell of cells) cell.dayNumber = cell.day && isBlockTrainingDay(cell.day) ? training.indexOf(cell.day) + 1 : null
    return { week, cells }
  }) }
}

export interface BlockAddress { weekNumber: number; dx: number }
/** Resolve a missing Dx into an unused calendar slot without stealing another day. */
export function blockTargetDay(grid: BlockGrid, address: BlockAddress, start?: string | null): DayCol | null {
  const row = grid.rows.find(row => row.week.num === address.weekNumber)
  const column = grid.columns[address.dx]
  if (!row || !column) return null
  const existing = row.cells[address.dx]?.day
  if (existing) return existing
  const startWeekday = start ? (addDays(start, 0).getDay() + 6) % 7 : 0
  const dow = (column.weekday - startWeekday + 7) % 7
  const slot = row.week.days.find(day => day.dow === dow)
  if (slot && isBlockOccupiedDay(slot)) return null
  if (slot) return slot
  const date = start ? addDays(start, (row.week.num - 1) * 7 + dow) : null
  return { dow, dowLabel: date ? dowLabel(date) : '', dateLabel: date ? mdLabel(date) : '', rest: true, rows: [] }
}

let copySerial = 0
export function cloneBlockRows(rows: readonly ExerciseRow[], copy = copyTargets(rows)): ExerciseRow[] {
  return rows.map(row => ({
    ...structuredClone(copy(row)), id: `block-${Date.now()}-${++copySerial}`,
    serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
  }))
}

/** Preserve logged slots and released sort orders, as required by mixed-day reconciliation. */
export function replaceBlockDay(day: DayCol, source: readonly ExerciseRow[], copy = copyTargets(source)): DayCol {
  const copies = cloneBlockRows(source, copy)
  let index = 0
  const released = new Set(day.releasedSortOrders ?? [])
  const rows = day.rows.flatMap(row => {
    if (row.hasLogs) return [row]
    const replacement = copies[index++]
    if (replacement) return [{ ...replacement, serverSortOrder: row.serverSortOrder }]
    if (row.serverSortOrder != null) released.add(row.serverSortOrder)
    return []
  })
  rows.push(...copies.slice(index))
  return { ...day, rows, rest: rows.length === 0, releasedSortOrders: [...released] }
}

function writeDay(weeks: Week[], weekNumber: number, day: DayCol): Week[] {
  return weeks.map(week => week.num !== weekNumber ? week : withEditedDays(week,
    week.days.some(slot => slot.dow === day.dow)
      ? week.days.map(slot => slot.dow === day.dow ? day : slot)
      : [...week.days, day].sort((a, b) => a.dow - b.dow),
  ))
}

export function blockFillTargets(grid: BlockGrid, source: BlockAddress, endWeek: number): BlockAddress[] {
  return grid.rows.filter(row => row.week.num > source.weekNumber && row.week.num <= endWeek)
    .map(row => ({ weekNumber: row.week.num, dx: source.dx }))
}

export function fillBlockDays(weeks: Week[], source: BlockAddress, endWeek: number, start?: string | null, weekdays: readonly number[] = [], extraWeekdays: readonly number[] = [], showRestDays = false): Week[] {
  const grid = buildBlockGrid(weeks, start, weekdays, extraWeekdays, showRestDays)
  const sourceDay = grid.rows.find(row => row.week.num === source.weekNumber)?.cells[source.dx]?.day
  if (!sourceDay) return weeks
  return fillBlockDaysFromSource(weeks, sourceDay, blockFillTargets(grid, source, endWeek), start, weekdays, extraWeekdays, showRestDays)
}

export function fillBlockDaysFromSource(weeks: Week[], sourceDay: DayCol, targets: BlockAddress[], start?: string | null, weekdays: readonly number[] = [], extraWeekdays: readonly number[] = [], showRestDays = false): Week[] {
  const grid = buildBlockGrid(weeks, start, weekdays, extraWeekdays, showRestDays)
  return targets.reduce((result, target) => {
    const day = blockTargetDay(grid, target, start)
    const copy = copyToWeeks(sourceDay.rows, result, () => target.weekNumber)
    if (!day || (sourceDay.dayType === 'rest' && blockDayDeletionLocked(day))) return result
    return writeDay(result, target.weekNumber, {
      ...replaceBlockDay(day, sourceDay.rows, copy), dayType: sourceDay.dayType,
      warmupOverrides: day.warmupFrozen ? day.warmupOverrides : normalizeOverrides(sourceDay.warmupOverrides),
      rest: sourceDay.dayType === 'rest' || !isBlockTrainingDay(sourceDay),
    })
  }, weeks)
}

export function pasteBlockRows(weeks: Week[], target: BlockAddress, rows: ExerciseRow[], start?: string | null,
  tier: (row: ExerciseRow) => 'main' | 'aux' = row => row.isMain ? 'main' : 'aux'): Week[] {
  const day = blockTargetDay(buildBlockGrid(weeks, start), target, start)
  if (!day || !rows.length) return weeks
  const inserted = cloneBlockRows(rows, copyToWeeks(rows, weeks, () => target.weekNumber))
  const ordered = (['main', 'aux'] as const).flatMap(section => [
    ...day.rows.filter(row => tier(row) === section), ...inserted.filter(row => tier(row) === section),
  ])
  return writeDay(weeks, target.weekNumber, { ...day, rows: ordered, rest: false, dayType: 'training' })
}

function moveToOffset(week: Week, source: DayCol, dow: number, start: string): Week {
  if (source.dow === dow || source.completedAt || source.rows.some(row => row.hasLogs)) return week
  const target = week.days.find(day => day.dow === dow)
  // An exception changes only one cell: never swap or overwrite an occupied date.
  if (target && isBlockOccupiedDay(target)) return week
  const date = addDays(start, (week.num - 1) * 7 + dow)
  const moved: DayCol = { ...target, dow, warmupOverrides: source.warmupOverrides ?? null, rows: source.rows, rest: false, dayType: source.dayType, releasedSortOrders: [], dowLabel: dowLabel(date), dateLabel: mdLabel(date), shiftedToDate: null, shiftBadge: null }
  const originalDate = addDays(start, (week.num - 1) * 7 + source.dow)
  const empty: DayCol = { ...source, warmupOverrides: null, serverDayId: source.rows.length ? source.serverDayId : null, dowLabel: dowLabel(originalDate), dateLabel: mdLabel(originalDate), rest: true, dayType: undefined, rows: [], releasedSortOrders: [], shiftedToDate: null, shiftBadge: null }
  return withEditedDays(week, [...week.days.filter(day => day.dow !== source.dow && day.dow !== dow), empty, moved].sort((a, b) => a.dow - b.dow))
}

export function changeBlockWeekday(weeks: Week[], dx: number, weekday: number, start: string, weekdays: readonly number[] = [], extraWeekdays: readonly number[] = [], showRestDays = false): Week[] {
  const grid = buildBlockGrid(weeks, start, weekdays, extraWeekdays, showRestDays)
  const dow = (weekday - (addDays(start, 0).getDay() + 6) % 7 + 7) % 7
  return weeks.map(week => {
    const day = grid.rows.find(row => row.week.num === week.num)?.cells[dx]?.day
    return day ? moveToOffset(week, day, dow, start) : week
  })
}

export function changeBlockDate(weeks: Week[], target: BlockAddress, date: string, start: string, weekdays: readonly number[] = [], extraWeekdays: readonly number[] = [], showRestDays = false): Week[] {
  const grid = buildBlockGrid(weeks, start, weekdays, extraWeekdays, showRestDays)
  const row = grid.rows.find(row => row.week.num === target.weekNumber)
  const day = row?.cells[target.dx]?.day
  if (!row || !day) return weeks
  const dates = Array.from({ length: 7 }, (_, offset) => {
    const d = addDays(start, (target.weekNumber - 1) * 7 + offset)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  const dow = dates.indexOf(date)
  if (dow < 0) return weeks
  const moved = moveToOffset(row.week, day, dow, start)
  return moved === row.week ? weeks : weeks.map(week => week === row.week ? moved : week)
}

function withoutExplicitRest(weeks: Week[]): Week[] {
  return weeks.map(week => ({ ...week, days: week.days.filter(day => day.dayType !== 'rest') }))
}

/** Infer the weekly pattern from training, never from a retained rest prescription. */
export function inferTrainingColumns(weeks: Week[], start?: string | null, extras: readonly number[] = []) {
  const training = withoutExplicitRest(weeks)
  if (!training.some(week => week.days.some(isBlockOccupiedDay)) && weeks.some(week => week.days.some(day => day.dayType === 'rest'))) return []
  return buildBlockGrid(training, start, [], extras).columns
}

interface TrainingSchedule {
  originalWeekCount: number
  hasStudentRecords?: (day: DayCol) => boolean
}

/** Apply a whole pattern from one snapshot, so occupied destinations cannot swap Dx identities.
 * Logged days stay put. A collision with a stationary day rejects the entire change.
 */
export function changeBlockPattern(weeks: Week[], pattern: readonly number[], start: string, previous: readonly number[], extraWeekdays: readonly number[] = [], schedule?: TrainingSchedule): Week[] | null {
  const patternChanged = pattern.length !== previous.length || pattern.some((day, i) => day !== previous[i])
  if (!patternChanged && !schedule) return weeks
  // A single-day rest override is anchored to its date, never a movable Dx.
  const trainingWeeks = schedule ? withoutExplicitRest(weeks) : weeks
  const blank = !trainingWeeks.some(week => week.days.some(isBlockOccupiedDay))
  const locked = (day: DayCol) => blockDayDeletionLocked(day) || schedule?.hasStudentRecords?.(day)
  const grid = buildBlockGrid(trainingWeeks, start, previous, extraWeekdays)
  const startWeekday = (addDays(start, 0).getDay() + 6) % 7
  let changed = false
  const result: Week[] = []
  for (const [index, { cells }] of grid.rows.entries()) {
    const week = weeks[index]
    const byDx = new Map(cells.map(cell => [grid.columns[cell.dx].patternIndex, cell.day]))
    const removed = cells.flatMap(cell => {
      const dx = grid.columns[cell.dx].patternIndex
      return cell.day && dx !== null && dx >= pattern.length && (!schedule || dx < previous.length) ? [cell.day] : []
    })
    if (removed.some(day => !schedule || day.rows.length || day.shiftedToDate || locked(day))) return null
    const moves = cells.flatMap(cell => {
      const dx = grid.columns[cell.dx].patternIndex
      if (dx === null) return []
      const day = cell.day
      if (!day || pattern[dx] == null || pattern[dx] === previous[dx] || locked(day)) return []
      const dow = (pattern[dx] - startWeekday + 7) % 7
      return day.dow === dow ? [] : [{ day, dow }]
    })
    const sources = new Set([...moves.map(move => move.day.dow), ...removed.map(day => day.dow)])
    const targets = new Set(moves.map(move => move.dow))
    if (targets.size !== moves.length) return null
    const reusableRest = (day: DayCol, weekday: number) => schedule && day.dayType === 'rest'
      && !previous.includes(weekday) && !day.rows.length && !day.shiftedToDate && !locked(day)
    if (moves.some(move => week.days.some(day => day.dow === move.dow && !sources.has(day.dow)
      && isBlockOccupiedDay(day) && !reusableRest(day, (startWeekday + day.dow) % 7)))) return null
    const days = Array.from({ length: 7 }, (_, dow) => {
      const existing = week.days.find(day => day.dow === dow)
      const incoming = moves.find(move => move.dow === dow)
      const weekday = (startWeekday + dow) % 7
      const dx = pattern.indexOf(weekday)
      const add = schedule && dx >= 0 && !byDx.get(dx)
        && (blank || week.num > schedule.originalWeekCount || !previous.includes(weekday) || dx >= previous.length)
        && (sources.has(dow) || !existing || !isBlockOccupiedDay(existing) || reusableRest(existing, weekday))
      if (!incoming && !sources.has(dow) && !add) return existing
      const date = addDays(start, (week.num - 1) * 7 + dow)
      const dayType = incoming?.day.dayType ?? (schedule ? (add || incoming ? 'training' : 'rest') : undefined)
      return { ...existing, serverDayId: !schedule && !incoming && !existing?.rows.length ? null : existing?.serverDayId, dow, dowLabel: dowLabel(date), dateLabel: mdLabel(date),
        warmupOverrides: incoming?.day.warmupOverrides ?? null,
        rows: incoming?.day.rows ?? [], dayType, rest: dayType ? dayType === 'rest' : !incoming, releasedSortOrders: [], shiftedToDate: null, shiftBadge: null }
    }).filter((day): day is DayCol => !!day)
    if (days.length === week.days.length && days.every((day, i) => day === week.days[i])) result.push(week)
    else { changed = true; result.push(withEditedDays(week, days)) }
  }
  return changed ? result : weeks
}


export function isBlockOccupiedDay(day: DayCol): boolean {
  return day.dayType !== undefined || isBlockTrainingDay(day)
}

/** Pure type changes retain prescription and server/calendar identity. */
export function switchBlockDayType(weeks: Week[], weekNumber: number, dow: number, dayType: 'training' | 'rest'): Week[] {
  const day = weeks.find(week => week.num === weekNumber)?.days.find(day => day.dow === dow)
  if (!day || blockDayDeletionLocked(day)) return weeks
  return writeDay(weeks, weekNumber, { ...day, dayType, rest: dayType === 'rest' })
}

/** Explicit empty training days consume a D ordinal. */
export function isBlockTrainingDay(day: DayCol): boolean {
  return day.dayType ? day.dayType === 'training' : !day.rest || day.rows.length > 0 || !!day.serverDayId || !!day.completedAt
}

/** Boundaries are calendar offsets of the adjacent cards, not column indices. */
export function blockInsertDates(week: Week, start: string, before: number | null, after: number | null): string[] {
  const dateAt = (dow: number) => isoDate(addDays(start, (week.num - 1) * 7 + dow))
  const occupied = new Set(week.days.filter(isBlockOccupiedDay).map(day => coachDateForDay(start, week.num, day)))
  const boundary = (dow: number) => {
    const day = week.days.find(day => day.dow === dow)
    return day ? coachDateForDay(start, week.num, day) : dateAt(dow)
  }
  return Array.from({ length: 7 }, (_, dow) => dateAt(dow)).filter(date => !occupied.has(date)
    && (before === null || date > boundary(before)) && (after === null || date < boundary(after))
    // A shifted day still owns its storage coordinate; never overwrite it.
    && !week.days.some(day => isBlockOccupiedDay(day) && dateAt(day.dow) === date))
}

export function insertBlockDay(weeks: Week[], weekNumber: number, date: string, start: string): Week[] {
  const week = weeks.find(week => week.num === weekNumber)
  if (!week || !blockInsertDates(week, start, null, null).includes(date)) return weeks
  const dow = Array.from({ length: 7 }, (_, offset) => isoDate(addDays(start, (weekNumber - 1) * 7 + offset))).indexOf(date)
  return writeDay(weeks, weekNumber, { dow, dowLabel: dowLabel(addDays(date, 0)), dateLabel: mdLabel(addDays(date, 0)), rest: false, dayType: 'training', rows: [] })
}

export function blockDayDeletionLocked(day: DayCol): boolean {
  return !!day.completedAt || day.rows.some(row => row.hasLogs)
}

export function deleteBlockDay(weeks: Week[], weekNumber: number, dow: number): Week[] {
  const day = weeks.find(week => week.num === weekNumber)?.days.find(day => day.dow === dow)
  if (!day || !isBlockOccupiedDay(day) || blockDayDeletionLocked(day)) return weeks
  return writeDay(weeks, weekNumber, { dow, dowLabel: day.dowLabel, dateLabel: day.dateLabel, rest: true, rows: [] })
}
