import type { ExerciseIndex } from './exerciseIndex'
import { rowSetGridSignature, type ExerciseRow, type ExerciseSegment, type SetReference, type Week } from './types'

export function liftChoice(index: ExerciseIndex | null | undefined, row: ExerciseRow) {
  if (row.custom || !row.exerciseId) return 'select'
  const meta = index?.infoMetadataById?.(row.exerciseId)
  if (meta?.isCompetitionLift && meta.mainLiftFamily) return meta.mainLiftFamily
  return index?.typeById?.(row.exerciseId) === 'accessory' ? null : 'select'
}

// randomUUID is unavailable at the legacy non-secure HTTP entry point.
export function newRowKey(): string {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (b, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + b.toString(16).padStart(2, '0')).join('')
}

export function mapRows(weeks: Week[], change: (row: ExerciseRow) => ExerciseRow): Week[] {
  let dirty = false
  const next = weeks.map(week => {
    let edited = false
    const days = week.days.map(day => {
      const rows = day.rows.map(change)
      if (rows.every((row, i) => row === day.rows[i])) return day
      dirty = edited = true
      return { ...day, rows }
    })
    return edited ? { ...week, days } : week
  })
  return dirty ? next : weeks
}

export function withRowKeys(weeks: Week[]) {
  return mapRows(weeks, row => row.rowKey ? row : { ...row, rowKey: newRowKey() })
}

// Preserve native-only fields when only the UUID namespace changes.
export function remapReferences(row: ExerciseRow, resolve: (key: string) => string | null): ExerciseRow {
  function remap<T extends ExerciseSegment>(part: T): T {
    if (!part.reference) return part
    const rowKey = resolve(part.reference.rowKey)
    if (rowKey === part.reference.rowKey) return part
    return { ...part, reference: rowKey ? { ...part.reference, rowKey } : null }
  }
  const first = remap(row)
  const backoffs = row.backoffs?.map(remap)
  if (first === row && !backoffs?.some((part, i) => part !== row.backoffs![i])) return row
  const next = { ...first, backoffs }
  if (row.opaqueSets && row.opaqueSetBaseline === rowSetGridSignature(row)) {
    next.opaqueSets = row.opaqueSets.map(set => {
      if (!set.ref_row_key) return set
      const key = resolve(set.ref_row_key)
      return { ...set, ref_row_key: key, ref_set_number: key ? set.ref_set_number : null }
    })
    next.opaqueSetBaseline = rowSetGridSignature(next)
  }
  return next
}

// Allocate the entire batch first, including forward or cross-day references.
export function copyTargets(rows: readonly ExerciseRow[], external: (key: string, row: ExerciseRow) => string | null = () => null) {
  const keys = new Map<string, string>()
  for (const row of rows) if (row.rowKey) keys.set(row.rowKey, newRowKey())
  return (row: ExerciseRow): ExerciseRow => ({
    ...remapReferences(row, key => keys.get(key) ?? external(key, row)),
    rowKey: (row.rowKey && keys.get(row.rowKey)) || newRowKey(),
  })
}

export interface RowLocation {
  row: ExerciseRow
  week: number
  dow: number
  dx: number
  index: number
  count: number
}

export type RowLocations = Map<string, RowLocation>

export function locateRows(weeks: Week[]): RowLocations {
  const locations: RowLocations = new Map()
  for (const week of weeks) {
    let dx = 0
    for (const day of [...week.days].sort((a,b) => a.dow - b.dow)) {
      if (day.dayType !== 'rest' && (day.dayType === 'training' || day.rows.length)) dx++
      day.rows.forEach((row, index) => {
        const count = row.boxes.length + (row.backoffs ?? []).reduce((n, s) => n + s.boxes.length, 0)
        if (row.rowKey) locations.set(row.rowKey, { row, week: week.num, dow: day.dow, dx, index, count })
      })
    }
  }
  return locations
}

export function copyToWeeks(rows: readonly ExerciseRow[], weeks: Week[], targetWeek: (row: ExerciseRow) => number) {
  const locations = locateRows(weeks)
  return copyTargets(rows, (key, row) => {
    const from = row.rowKey && locations.get(row.rowKey)
    const ref = locations.get(key)
    if (!from || !ref) return null
    const delta = targetWeek(row) - from.week
    if (!delta) return key
    const other = weeks.find(w => w.num === ref.week + delta)?.days.find(d => d.dow === ref.dow)?.rows[ref.index]
    return other?.name === ref.row.name ? other.rowKey ?? null : null
  })
}

export function resolveReference(locations: RowLocations, row: ExerciseRow, offset: number, ref?: SetReference | null) {
  if (!ref || !row.rowKey) return
  const source = locations.get(row.rowKey)
  const target = locations.get(ref.rowKey)
  if (!source || !target || ref.setNumber < 1 || ref.setNumber > target.count) return
  if (source === target) return ref.setNumber <= offset ? target : undefined
  if (target.week !== source.week) return target.week < source.week ? target : undefined
  if (target.dow !== source.dow) return target.dow < source.dow ? target : undefined
  return target.index < source.index ? target : undefined
}

export function needsTarget(row: ExerciseRow, locations: RowLocations) {
  let offset = 0
  for (const part of [row, ...row.backoffs ?? []]) {
    if (part.reference !== undefined && !resolveReference(locations, row, offset, part.reference)) return true
    if (part.pctLift === null) return true
    offset += part.boxes.length
  }
  return false
}

export interface Candidate {
  target: RowLocation
  segment: number | null // null denotes the previous day's brick
  first: number
  last: number
}

export function referenceChoices(locations: RowLocations, row: ExerciseRow, segment: number) {
  const source = row.rowKey && locations.get(row.rowKey)
  const result: Candidate[] = []
  if (!source) return result
  let previous: RowLocation | undefined
  for (const target of locations.values()) {
    if (target.week !== source.week || target.dow !== source.dow) {
      if (row.exerciseId && target.row.exerciseId ? target.row.exerciseId === row.exerciseId
        : row.name.trim() && target.row.name === row.name) previous = target
      continue
    }
    let first = 1
    const parts = [target.row, ...target.row.backoffs ?? []]
    for (const [index, part] of parts.entries()) {
      if (target === source && index >= segment) break
      const last = first + part.boxes.length - 1
      if (last >= first) result.push({ target, segment: index, first, last })
      first = last + 1
    }
    if (target === source) break
  }
  if (previous?.count) result.unshift({ target: previous, segment: null, first: 1, last: previous.count })
  return result
}

// A set number is absolute on the wire. During one edit, follow its segment
// and local ordinal so shrinking an earlier segment cannot silently retarget it.
export function followSetEdits(before: ExerciseRow, after: ExerciseRow, weeks: Week[]) {
  if (!before.rowKey) return weeks
  const oldParts = [before, ...before.backoffs ?? []]
  const parts = [after, ...after.backoffs ?? []]
  if (oldParts.length === parts.length && oldParts.every((p,i) => p.boxes.length === parts[i].boxes.length)) return weeks
  const numbers = new Map<number,number>()
  let oldOffset = 0, offset = 0
  oldParts.forEach((part,i) => {
    // Segment deletion filters the existing array without cloning survivors.
    const survivor = i > 0 && parts.length < oldParts.length ? parts.find(p => p === part) : parts[i]
    const count = survivor?.boxes.length ?? 0
    for (let n = 1; n <= Math.min(count,part.boxes.length); n++) numbers.set(oldOffset+n,offset+n)
    oldOffset += part.boxes.length
    offset += count
  })
  // A deleted set can share its former number with a surviving one. Keep
  // a dangling UUID (allowed by 091) instead of pointing at that survivor.
  const removed = newRowKey()
  function adjust<T extends ExerciseSegment>(part: T): T {
    const ref = part.reference
    if (!ref || ref.rowKey !== before.rowKey) return part
    const number = numbers.get(ref.setNumber)
    if (number === ref.setNumber) return part
    return {...part, reference:number ? {...ref,setNumber:number} : {...ref,rowKey:removed}}
  }
  return mapRows(weeks, row => {
    if (row.hasLogs) return row
    const first = adjust(row)
    const backoffs = row.backoffs?.map(adjust)
    return backoffs?.some((p,i) => p !== row.backoffs![i]) ? {...first,backoffs} : first
  })
}
