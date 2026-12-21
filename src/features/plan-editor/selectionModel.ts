import { prescriptionRows, type ExerciseRow, type Week } from './types'
import {
  cardWeightMode, type EmptyWeightChoice,
  displayedRowIntensity,
  displayedWeightMode,
  inferredIntensityMode,
  isSingleValueIntensity,
  rowPctAnchor, rowWeightRange,
  rowIntensityBoxes,
  rowWeightBoxes,
} from './intensityModel'
import { rangeAt } from './ranges'
import { trainingDayOrdinal } from './weekBandModel'
import { S, fmt } from '../../i18n/strings'

export const DAY_COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const

export type PlanCellField = 'name' | 'sets' | 'reps' | 'intensity' | 'weight'

export interface PlanCellSelection {
  weekNumber: number
  dow: number
  rowId: string
  field: PlanCellField
  setIndex?: number
  segmentIndex?: number
}

export interface PlanCellInfo {
  selection: PlanCellSelection
  reference: string
  label: string
  value: string
  row: ExerciseRow
}

export type PlanCellMove = 'next' | 'previous' | 'nextRow' | 'previousRow' | 'up' | 'down'

export type RowDisplayTier = 'main' | 'aux'

export interface PlanDayTarget {
  wnum: number
  dow: number
}

/** Absolute Monday-based day order shared by cross-week selection and paste. */
export function absoluteDayIndex({ wnum, dow }: PlanDayTarget): number {
  return (wnum - 1) * 7 + dow
}

export function planDayKey({ wnum, dow }: PlanDayTarget): string {
  return `${wnum}:${dow}`
}

export function planDayFromAbsoluteIndex(abs: number): PlanDayTarget {
  return { wnum: Math.floor(abs / 7) + 1, dow: ((abs % 7) + 7) % 7 }
}

export function placePlanDayOffsets<T extends { offset: number }>(
  sources: readonly T[],
  anchor: PlanDayTarget,
  weeks: readonly Week[],
): { requiredWeeks: number; inRange: Array<{ source: T; target: PlanDayTarget }>; skipped: number } {
  const anchorAbs = absoluteDayIndex(anchor)
  const planKeys = new Set(weeks.flatMap((week) => (
    week.days.map((day) => planDayKey({ wnum: week.num, dow: day.dow }))
  )))
  const placements = sources.map((source) => ({
    source,
    target: planDayFromAbsoluteIndex(anchorAbs + source.offset),
  }))
  const currentWeeks = Math.max(0, ...weeks.map(week => week.num))
  const requiredWeeks = Math.max(currentWeeks, Math.min(52, Math.max(currentWeeks, ...placements.map(({ target }) => target.wnum))))
  const inRange = placements.filter(({ target }) => planKeys.has(planDayKey(target))
    || (target.wnum > currentWeeks && target.wnum <= requiredWeeks))
  return { requiredWeeks, inRange, skipped: placements.length - inRange.length }
}

export function applyPlanDayPlacements<T>(
  weeks: Week[],
  placements: readonly { source: T; target: PlanDayTarget }[],
  replace: (day: Week['days'][number], source: T, target: PlanDayTarget) => Week['days'][number],
): Week[] {
  if (placements.length === 0) return weeks
  const byTarget = new Map(placements.map(({ source, target }) => [planDayKey(target), source]))
  return weeks.map((week) => ({
    ...week,
    days: week.days.map((day) => {
      const target = { wnum: week.num, dow: day.dow }
      const source = byTarget.get(planDayKey(target))
      return source === undefined ? day : replace(day, source, target)
    }),
  }))
}

/** Existing plan days in inclusive absolute order, including cross-week ranges. */
export function planDaysInRange(
  weeks: readonly Week[],
  anchor: PlanDayTarget,
  target: PlanDayTarget,
): PlanDayTarget[] {
  const anchorAbs = absoluteDayIndex(anchor)
  const targetAbs = absoluteDayIndex(target)
  const start = Math.min(anchorAbs, targetAbs)
  const end = Math.max(anchorAbs, targetAbs)
  return weeks.flatMap((week) => week.days.map((day) => ({ wnum: week.num, dow: day.dow })))
    .filter((day) => {
      const abs = absoluteDayIndex(day)
      return abs >= start && abs <= end
    })
    .sort((left, right) => absoluteDayIndex(left) - absoluteDayIndex(right))
}

/**
 * Returns the rows in the order presented inside a day. Tiered days render all
 * main rows first and all auxiliary rows second, while preserving source order
 * inside each section. Without a tier resolver the legacy flat order is kept.
 */
export function orderRowsForDisplay<T>(
  rows: readonly T[],
  resolveTier?: (row: T) => RowDisplayTier,
): T[] {
  if (!resolveTier) return [...rows]
  const main: T[] = []
  const aux: T[] = []
  for (const row of rows) {
    if (resolveTier(row) === 'main') main.push(row)
    else aux.push(row)
  }
  return [...main, ...aux]
}

export function samePlanRow(
  left: PlanCellSelection | null,
  right: PlanCellSelection | null,
): boolean {
  return left?.weekNumber === right?.weekNumber
    && left?.dow === right?.dow
    && left?.rowId === right?.rowId
}

export function samePlanCell(
  left: PlanCellSelection | null,
  right: PlanCellSelection | null,
): boolean {
  return samePlanRow(left, right)
    && (left?.segmentIndex ?? 0) === (right?.segmentIndex ?? 0)
    && left?.field === right?.field
    && left?.setIndex === right?.setIndex
}

export function planCellKey(selection: PlanCellSelection): string {
  return [
    selection.weekNumber,
    selection.dow,
    selection.rowId,
    selection.field,
    selection.setIndex ?? '',
    ...(selection.segmentIndex ? [selection.segmentIndex] : []),
  ].join(':')
}

function rowSelections(
  weekNumber: number,
  dow: number,
  row: ExerciseRow,
  editingWeights?: ReadonlyMap<string, EmptyWeightChoice>,
): PlanCellSelection[] {
  const weightBoxes = rowWeightBoxes(row)
  const weightMode = editingWeights ? cardWeightMode(row, editingWeights.get(row.id)) : displayedWeightMode(row)
  const visibleWeightBoxes = weightMode === 'fixed_weight' || weightMode === 'none' ? weightBoxes.slice(0, 1)
    : weightMode === 'per_set' ? weightBoxes
      : weightMode === 'weight_range' ? rowWeightRange(row)?.perSet ?? [null]
        : []
  const intensity = displayedRowIntensity(row)
  const visibleIntensityBoxes = isSingleValueIntensity(intensity)
    ? (inferredIntensityMode(row) === 'uniform' ? rowIntensityBoxes(row).slice(0, 1) : rowIntensityBoxes(row))
    : intensity?.perSet ?? null
  return [
    { weekNumber, dow, rowId: row.id, field: 'name' },
    { weekNumber, dow, rowId: row.id, field: 'sets' },
    { weekNumber, dow, rowId: row.id, field: 'reps' },
    ...(visibleIntensityBoxes
      ? (visibleIntensityBoxes.length > 0 ? visibleIntensityBoxes : [null]).map((_, setIndex): PlanCellSelection => ({
        weekNumber, dow, rowId: row.id, field: 'intensity', setIndex,
      }))
      : [{ weekNumber, dow, rowId: row.id, field: 'intensity' } as PlanCellSelection]),
    ...visibleWeightBoxes.map((_, setIndex): PlanCellSelection => ({
        weekNumber,
        dow,
        rowId: row.id,
        field: 'weight',
        setIndex,
      })),
  ]
}

export function listPlanCells(weeks: readonly Week[], editingWeights?: ReadonlyMap<string, EmptyWeightChoice>): PlanCellSelection[] {
  return weeks.flatMap((week) => week.days.flatMap((day) => (
    day.rows.flatMap(row => prescriptionRows(row).flatMap((part, segmentIndex) => {
      const cells = rowSelections(week.num, day.dow, part, editingWeights)
      return segmentIndex ? cells.slice(1).map(cell => ({ ...cell, segmentIndex })) : cells
    }))
  )))
}

function sameColumn(left: PlanCellSelection, right: PlanCellSelection): boolean {
  return left.field === right.field
    && (left.field !== 'weight' && left.field !== 'intensity' || left.setIndex === right.setIndex)
}

/**
 * Spreadsheet navigation over the stable selection model. Horizontal movement
 * follows every concrete cell in row order; vertical movement keeps the same
 * field/set column and skips rows that do not expose that intensity set.
 */
export function movePlanCell(
  weeks: readonly Week[],
  current: PlanCellSelection | null,
  move: PlanCellMove,
  editingWeights?: ReadonlyMap<string, EmptyWeightChoice>,
): PlanCellSelection | null {
  if (move === 'nextRow' || move === 'previousRow') {
    // The editor supplies display order. Sets is always the first numeric
    // field, even for an exercise with no prescribed sets yet.
    if (!current) return null
    const { weekNumber, dow, rowId } = current
    const rows = weeks.find(week => week.num === weekNumber)?.days.find(day => day.dow === dow)?.rows
    if (!rows) return current
    const index = rows.findIndex(row => row.id === rowId)
    if (index < 0) return current
    const next = rows[index + (move === 'nextRow' ? 1 : -1)]
    return next ? { weekNumber, dow, rowId: next.id, field: next.name.trim() ? 'sets' : 'name' } : current
  }
  const cells = listPlanCells(weeks, editingWeights)
  if (cells.length === 0) return null
  if (!current) return move === 'previous' || move === 'up' ? cells[cells.length - 1] : cells[0]
  const index = cells.findIndex((cell) => samePlanCell(cell, current))
  if (index < 0) return cells[0]
  if (move === 'next') return cells[Math.min(cells.length - 1, index + 1)]
  if (move === 'previous') return cells[Math.max(0, index - 1)]
  const direction = move === 'down' ? 1 : -1
  for (let candidate = index + direction; candidate >= 0 && candidate < cells.length; candidate += direction) {
    if (sameColumn(cells[candidate], current)) return cells[candidate]
  }
  return cells[index]
}

function rowNumberInWeek(week: Week, dayIndex: number, rowIndex: number): number {
  return week.days
    .slice(0, dayIndex)
    .reduce((total, day) => total + day.rows.length, 0) + rowIndex + 1
}

function cellLabel(row: ExerciseRow, field: PlanCellField, setIndex?: number): string {
  const name =
    fmt.exerciseName({ name: row.name, name_en: row.nameEn, custom: row.custom }).trim() || S.common.unnamedExercise
  switch (field) {
    case 'name': return S.editor.cellNameLabel(name)
    case 'sets': return S.editor.cellSetsLabel(name)
    case 'reps': return S.editor.cellRepsLabel(name)
    case 'intensity': return setIndex == null || (!row.intensity?.perSet && inferredIntensityMode(row) === 'uniform')
      ? S.editor.cellIntensityLabel(name)
      : S.editor.cellSetIntensityLabel(setIndex + 1, name)
    case 'weight': {
      const mode = displayedWeightMode(row)
      const label = mode === 'fixed_weight' ? S.editor.fixedWeight
        : mode === 'weight_range' && !rowWeightRange(row)?.perSet ? S.editor.weightRange
          : mode === 'bodyweight' ? S.common.bodyweight
            : S.editor.setWeight((setIndex ?? 0) + 1)
      return S.editor.cellWeightLabel(label, name)
    }
  }
}

function cellValue(row: ExerciseRow, field: PlanCellField, setIndex?: number): string {
  switch (field) {
    case 'name': return fmt.exerciseName({ name: row.name, name_en: row.nameEn, custom: row.custom }) || '/'
    case 'sets': return row.boxes.length > 0 ? S.common.countSets(row.boxes.length) : '/'
    case 'reps': return row.reps && row.reps !== '—' ? S.common.countReps(row.reps) : '/'
    case 'intensity': {
      const intensity = displayedRowIntensity(row)
      if (!intensity) return row.mode === 'bodyweight' ? 'BW' : '/'
      if (isSingleValueIntensity(intensity)) {
        const box = rowIntensityBoxes(row)[setIndex ?? 0]
        const value = !box || box.empty ? '—' : box.val
        if (intensity.mode === 'pct') {
          const anchor = rowPctAnchor(row)
          return `${value}% ${anchor === 'e1rm' ? 'e1RM' : anchor === 'top_set' ? S.editor.topSetToday : '1RM'}`
        }
        if (intensity.mode === 'rpe') return `RPE ${value}`
        return `RIR ${value}`
      }
      switch (intensity.mode) {
        case 'rpe_range': {
          const pair = rangeAt(intensity, setIndex ?? 0)
          return `RPE ${pair.value || '—'}–${pair.high || '—'}`
        }
        case 'weight_range':
        case 'fixed_weight': return '/'
      }
      return '/'
    }
    case 'weight': {
      const mode = displayedWeightMode(row)
      const range = rowWeightRange(row)
      if (mode === 'bodyweight') return 'BW'
      if (range) {
        const pair = rangeAt(range, setIndex ?? 0)
        return `${pair.value || '—'}–${pair.high || '—'} kg`
      }
      const box = rowWeightBoxes(row)[setIndex ?? -1]
      if (!box || box.empty || box.val.trim() === '') return '/'
      return `${box.val} kg`
    }
  }
}

/**
 * Resolve a stable selection into its spreadsheet-like reference.
 * Row numbers are continuous within one week while columns follow the
 * week-local day order (A–G), matching the coach-web DAYL contract.
 */
export function resolvePlanCell(
  weeks: readonly Week[],
  selection: PlanCellSelection | null,
): PlanCellInfo | null {
  if (!selection) return null
  const week = weeks.find((candidate) => candidate.num === selection.weekNumber)
  if (!week) return null
  const dayIndex = week.days.findIndex((day) => day.dow === selection.dow)
  if (dayIndex < 0 || dayIndex >= DAY_COLUMNS.length) return null
  const day = week.days[dayIndex]
  const rowIndex = day.rows.findIndex((row) => row.id === selection.rowId)
  if (rowIndex < 0) return null
  const row = prescriptionRows(day.rows[rowIndex])[selection.segmentIndex ?? 0]
  if (!row) return null
  const weightBoxes = rowWeightBoxes(row)
  const weightMode = displayedWeightMode(row)
  const visibleWeightCount = weightMode === 'fixed_weight' ? Math.min(1, weightBoxes.length)
    : weightMode === 'per_set' ? weightBoxes.length
      : weightMode === 'weight_range' ? rowWeightRange(row)?.perSet?.length ?? 1
        : 0
  const intensity = displayedRowIntensity(row)
  const visibleIntensityCount = isSingleValueIntensity(intensity)
    ? Math.max(1, inferredIntensityMode(row) === 'uniform' ? Math.min(1, row.boxes.length) : row.boxes.length)
    : intensity?.perSet?.length ?? null
  if (
    selection.field === 'weight'
    && (selection.setIndex == null || selection.setIndex < 0 || selection.setIndex >= visibleWeightCount)
  ) return null
  if (
    selection.field === 'intensity'
    && visibleIntensityCount != null
    && (selection.setIndex == null || selection.setIndex < 0 || selection.setIndex >= visibleIntensityCount)
  ) return null

  const rowNumber = rowNumberInWeek(week, dayIndex, rowIndex)
  const dayOrdinal = trainingDayOrdinal(week, day.dow)
  return {
    selection,
    reference: `${DAY_COLUMNS[dayIndex]}${rowNumber} · W${week.num2}`,
    label: `${dayOrdinal == null ? '' : `D${dayOrdinal} · `}${day.dowLabel} · ${cellLabel(row, selection.field, selection.setIndex)}`,
    value: cellValue(row, selection.field, selection.setIndex),
    row,
  }
}

/** No rowIds means the whole day, including a rest day or an empty slot. */
export interface GridSelectionItem extends PlanDayTarget { rowIds?: string[] }
type Bounds = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>
interface GridDayBounds extends PlanDayTarget {
  rect: Bounds
  bricks: { id: string; rect: Bounds }[]
}

/** Always union with the selection at mouse-down, so shrinking a drag removes transient hits. */
export function marqueeSelection(
  bounds: Bounds, cells: GridDayBounds[], base: GridSelectionItem[] = [],
): GridSelectionItem[] {
  const result = new Map(base.map(item => [planDayKey(item), item]))
  const intersects = (rect: Bounds) => rect.right > rect.left && rect.bottom > rect.top
    && rect.left < bounds.right && rect.right > bounds.left && rect.top < bounds.bottom && rect.bottom > bounds.top
  for (const { wnum, dow, rect, bricks } of cells) {
    if (!intersects(rect)) continue
    const key = planDayKey({ wnum, dow })
    const previous = result.get(key)
    if (previous && !previous.rowIds) continue
    const rowIds = bricks.filter(brick => intersects(brick.rect) || previous?.rowIds?.includes(brick.id)).map(brick => brick.id)
    if (rowIds.length === bricks.length) result.set(key, { wnum, dow })
    else if (rowIds.length) result.set(key, { wnum, dow, rowIds })
  }
  return [...result.values()]
}

/** A deliberate brick click remains a row selection even on a one-row day. */
export function selectBrick(
  base: GridSelectionItem[], { wnum, dow }: PlanDayTarget, dayIds: string[], id: string, toggle: boolean,
): GridSelectionItem[] {
  const previous = base.find(item => item.wnum === wnum && item.dow === dow)
  if (previous && !previous.rowIds && !toggle) return base
  const selected = new Set(previous ? previous.rowIds ?? dayIds : [])
  if (toggle && selected.has(id)) selected.delete(id)
  else selected.add(id)
  const rest = base.filter(item => item !== previous)
  if (selected.size) rest.push({ wnum, dow, rowIds: dayIds.filter(rowId => selected.has(rowId)) })
  return rest
}
