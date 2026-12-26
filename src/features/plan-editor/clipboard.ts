import { normalizeOverrides } from './warmups'
import { isTempo, isTempoDraft } from './tempo'
import { copyTargets, newRowKey } from './references'
import type { ClipboardDay, EditorClipboard } from './clipboardStore'
import { absoluteDayIndex, orderRowsForDisplay, type GridSelectionItem, type RowDisplayTier } from './selectionModel'
import { prescriptionOf, prescriptionRows, isRestDay, type Week } from './types'
import { formatRange, parseRange } from './ranges'
import { materializeIntensityRow } from './intensityModel'
import type { ExerciseIndex } from './exerciseIndex'
import type { DayCol, ExerciseRow, IntensityMode, LoadMode, RowIntensity } from './types'
import {
  displayedRowIntensity,
  displayedWeightMode,
  inferredIntensityMode,
  isSingleValueIntensity,
  rowWeightRange,
  rowIntensityBoxes,
  rowPctAnchor,
  rowWeightBoxes,
} from './intensityModel'
import { S } from '../../i18n/strings'
import { coachScheduleForWeek } from './mapping'
import { normalizeImportHeader, normalizeTraditionalInput, parseTaiwanSetShorthand, splitExerciseSpecification, STABLE_ZH } from '../../i18n/stable-zh'

type ExerciseResolver = Pick<ExerciseIndex, 'resolve'>

function clipboardMode(raw: string): IntensityMode {
  const t = raw.trim().toLowerCase()
  if (t.includes(STABLE_ZH.clipboard.bodyweight) || t.includes('body')) return 'bodyweight'
  if (t.includes('rpe')) return 'rpe'
  return 'kg'
}

function clipboardCell(value: string) {
  return /[\t\r\n"]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value
}

// Preserve tabs and line breaks inside quoted cells copied from the editor.
function clipboardRecords(text: string): string[][] {
  const records: string[][] = []
  let record: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i]
    if (ch === undefined || (!quoted && (ch === '\t' || ch === '\n'))) {
      record.push(cell)
      cell = ''
      if (ch !== '\t') {
        if (record.some(value => value.trim())) records.push(record)
        record = []
      }
    } else if (quoted && ch === '"') {
      if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (ch === '"' && !cell) quoted = true
    else if (ch !== '\r' || quoted) cell += ch
  }
  return records
}

export function serializeRowsForClipboard(rows: ExerciseRow[], batch = rows): string {
  // Keep the four optional segment/reference columns at their original offsets.
  const hasTempo = batch.some(row => row.tempo || row.tempoRaw || row.tempoDraft)
  const lines = [STABLE_ZH.clipboard.header + (hasTempo ? '\tsegment\tpct_lift\tref_row\tref_set\ttempo' : '')]
  for (const source of rows) for (const [index, row] of prescriptionRows(source).entries()) {
    const intensity = displayedRowIntensity(row)
    const mixedModes = row.mixedEfforts?.map(e => e?.mode === 'pct' ? e.pctAnchor ?? 'one_rm' : e?.mode ?? '')
    const mode = mixedModes ? 'sets:' + mixedModes.join('/') : intensity?.mode ?? (row.mode === 'bodyweight' ? STABLE_ZH.clipboard.bodyweight : STABLE_ZH.clipboard.none)
    const intensityValue = row.mixedEfforts
      ? row.mixedEfforts.map(e => e?.mode === 'rpe_range' ? formatRange(e, '-') : e?.value ?? '').join('/')
      : intensity == null
      ? ''
      : isSingleValueIntensity(intensity)
        ? (inferredIntensityMode(row) === 'uniform'
          ? rowIntensityBoxes(row)[0]?.val ?? ''
          : rowIntensityBoxes(row).map((box) => box.empty ? '' : box.val).join('/'))
        : intensity.mode === 'rpe_range'
        ? formatRange(intensity, '-')
        : intensity.value
    const displayWeightMode = displayedWeightMode(row)
    const weightMode = row.topSetDrop ? (row.weightMode === 'per_set' ? 'top_set_drop_per_set' : 'top_set_drop')
      : displayWeightMode === 'free_weight' ? 'free_weight'
      : displayWeightMode === 'bodyweight' ? STABLE_ZH.clipboard.bodyweight
      : displayWeightMode === 'per_set' ? STABLE_ZH.clipboard.perSetWeight
        : displayWeightMode === 'weight_range' ? STABLE_ZH.clipboard.weightRange
          : STABLE_ZH.clipboard.fixedWeight
    const range = rowWeightRange(row)
    const weights = displayWeightMode === 'bodyweight' ? STABLE_ZH.clipboard.everySetBodyweight
      : range
        ? formatRange(range, '-')
        : rowWeightBoxes(row).map((box) => (box.empty ? '' : box.val)).join('/')
    const pctAnchor = intensity?.mode === 'pct'
      ? rowPctAnchor(row) === 'top_set' ? STABLE_ZH.clipboard.topSet : rowPctAnchor(row) === 'e1rm' ? 'e1RM' : '1RM'
      : ''
    // Plain text carries only relative row ordinals, never plan UUIDs.
    const link = row.reference
    const extra = row.reference !== undefined || row.pctLift !== undefined
      ? [index ? 'backoff' : '', row.pctLift ?? (row.pctLift === null ? 'pick' : ''),
        link ? String(batch.findIndex(r => r.rowKey === link.rowKey) + 1) : row.reference === null ? '0' : '',
        link ? String(link.setNumber) : '']
      : index ? ['backoff'] : []
    if (hasTempo) {
      while (extra.length < 4) extra.push('')
      const { tempoRaw, tempoDraft, tempo } = row
      const value = tempoRaw && tempoDraft ? { tempoRaw, tempoDraft } : tempoRaw ?? tempo ?? tempoDraft
      extra.push(index ? '' : JSON.stringify(value) ?? '')
    }
    lines.push([row.name, String(row.boxes.length), row.reps, mode, intensityValue, weightMode, weights, index ? '' : row.note, pctAnchor, ...extra].map(clipboardCell).join('\t'))
  }
  return lines.join('\n')
}

export function serializeDayForClipboard(day: DayCol): string {
  return serializeRowsForClipboard(day.rows)
}

export function formatTranslatedDaysPasteStatus(pasted: number, skipped: number): string {
  if (pasted === 0) return S.editor.skippedAllDays(skipped)
  return skipped > 0
    ? `${S.editor.pastedDays(pasted)},${S.editor.skippedDays(skipped)}`
    : S.editor.pastedDays(pasted)
}

function clipboardTempo(cell?: string): Pick<ExerciseRow,'tempo' | 'tempoRaw' | 'tempoDraft'> {
  if (!cell) return {}
  try {
    const value: unknown = JSON.parse(cell)
    if (isTempo(value)) return { tempo:value }
    if (isTempoDraft(value)) return { tempoDraft:value }
    if (typeof value === 'string') return { tempoRaw:value }
    if (value && typeof value === 'object' && 'tempoRaw' in value && typeof value.tempoRaw === 'string'
      && 'tempoDraft' in value && isTempoDraft(value.tempoDraft)) {
      return { tempoRaw: value.tempoRaw, tempoDraft: value.tempoDraft }
    }
  } catch { /* Keep unrecognized text for review. */ }
  return { tempoRaw:cell }
}

export function parseClipboardRows(text: string, exerciseIndex?: ExerciseResolver | null): ExerciseRow[] | null {
  const lines = clipboardRecords(text)
  if (lines.length === 0) return null
  const headerCells = (lines.find(line => !line[0].trimStart().startsWith('#')) ?? []).map(normalizeImportHeader)
  const modernFormat = headerCells.includes(STABLE_ZH.clipboard.weightMode) && headerCells.includes(STABLE_ZH.clipboard.weight)
  const namedColumns = !modernFormat && headerCells.includes('动作') && headerCells.includes('次数')
  const pctAnchorIndex = headerCells.indexOf(STABLE_ZH.clipboard.pctAnchor)

  const rows: ExerciseRow[] = []
  const keys = new Map<number, string>()
  const keyAt = (n: number) => {
    if (!keys.has(n)) keys.set(n, newRowKey())
    return keys.get(n)!
  }
  for (const [lineIndex, rawCells] of lines.entries()) {
    if (rawCells[0].trimStart().startsWith('#')) continue
    if (namedColumns && rawCells.map(normalizeImportHeader).every((cell, i) => cell === headerCells[i])) continue
    const column = (name: string) => rawCells[headerCells.indexOf(name)] ?? ''
    const orderedCells = namedColumns
      ? [column('动作'), column('组'), column('次数'), column('强度类型'), column('重量') || column('强度值') || column('强度'),
        rawCells.filter((_, i) => headerCells[i] === '备注').filter(Boolean).join(' · ')]
      : rawCells
    const cells = orderedCells.map((cell, index) =>
      index === 0 || index === (modernFormat ? 7 : 5) ? cell : normalizeTraditionalInput(cell))
    const name = (cells[0] ?? '').trim()
    if (!name || normalizeTraditionalInput(name) === STABLE_ZH.clipboard.exercise || name.toLowerCase() === 'exercise') continue
    const compact = parseTaiwanSetShorthand(cells[2] ?? '')
    const modern = modernFormat
    const legacyPerSetRpe = modern && (cells[3] ?? '').replace(/\s/g, '').toLowerCase() === STABLE_ZH.clipboard.legacyPerSetRpe
    const legacyMode = clipboardMode(cells[3] ?? '')
    const weightModeText = modern ? (cells[5] ?? '').trim() : ''
    const mode: IntensityMode = modern && weightModeText === STABLE_ZH.clipboard.bodyweight
      ? 'bodyweight' : modern && legacyMode !== 'bodyweight' ? 'kg' : legacyMode
    const drop = weightModeText === 'top_set_drop' || weightModeText === 'top_set_drop_per_set'
    const weightRangeMode = weightModeText === STABLE_ZH.clipboard.weightRange || weightModeText === 'weight_range'
    const weightText = modern ? cells[6] ?? '' : legacyMode === 'kg' ? cells[4] ?? '' : ''
    const weightValues = mode === 'bodyweight' || weightRangeMode
      ? []
      : modern
        ? weightText.split('/').map((value) => value.trim())
        : weightText.split(/[\/,，、\s]+/).map((value) => value.trim()).filter(Boolean)
    const intensityText = compact ? compact.rpe
      : modern ? cells[4] ?? ''
        : legacyMode === 'rpe' ? cells[4] ?? '' : ''
    const intensityValues = intensityText.split('/').map((value) => value.trim())
    const setCountRaw = parseInt(cells[1] ?? '', 10)
    const inferredCount = Math.max(weightRangeMode ? weightText.split('/').length : weightValues.length, intensityValues.length)
    const setCount = Math.max(0, Math.min(12, Number.isFinite(setCountRaw) ? setCountRaw : inferredCount))
    const count = setCount || (inferredCount === 1 && weightValues[0] === '' && intensityValues[0] === '' ? 0 : inferredCount)
    const boxes = mode === 'bodyweight'
      ? Array.from({ length: count || 1 }, () => ({ val: '', empty: true }))
      : Array.from({ length: count }, (_, i) => ({ val: weightValues[i] ?? '', empty: (weightValues[i] ?? '') === '' }))
    const resolved = exerciseIndex?.resolve(name) ?? null
    const custom = resolved?.created_by_coach_id != null
    const rawLoadMode = compact ? 'rpe' : legacyPerSetRpe ? 'rpe' : modern ? cells[3] ?? '' : legacyMode === 'rpe' ? 'rpe' : ''
    const mixedEfforts: ExerciseRow['mixedEfforts'] = rawLoadMode.startsWith('sets:')
      ? rawLoadMode.slice(5).split('/').slice(0, count).map((kind, i) => {
        const value = intensityValues[i] ?? ''
        if (kind === 'one_rm' || kind === 'e1rm' || kind === 'top_set') {
          return { mode: 'pct', value, high: '', pctAnchor: kind }
        }
        if (kind === 'rpe_range') return { mode: kind, ...parseRange(value, 1) }
        if (kind === 'rpe' || kind === 'rir') return { mode: kind, value, high: '' }
        return null
      }) : undefined
    const loadMode = ['pct', 'rpe', 'rir', 'rpe_range', 'fixed_weight'].includes(rawLoadMode)
      ? rawLoadMode as LoadMode : null
    const weightRange = weightRangeMode ? parseRange(weightText, count)
      : rawLoadMode === 'weight_range' ? parseRange(intensityText, count) : undefined
    const singleValue = loadMode === 'pct' || loadMode === 'rpe' || loadMode === 'rir'
    const intensity: RowIntensity | null = loadMode == null ? null
      : loadMode === 'rpe_range' ? { mode: loadMode, ...parseRange(intensityText, count) }
      : { mode: loadMode, value: singleValue ? intensityValues[0] ?? '' : '', high: '' }
    const intensityMode = singleValue && (legacyPerSetRpe || intensityText.includes('/')) ? 'per_set' as const : 'uniform' as const
    const intensityBoxes = singleValue
      ? Array.from({ length: count }, (_, index) => {
        const value = intensityMode === 'uniform' ? intensityValues[0] ?? '' : intensityValues[index] ?? ''
        return { val: value, empty: value === '' }
      })
      : undefined
    const pctAnchorText = pctAnchorIndex >= 0 ? (cells[pctAnchorIndex] ?? '').trim().toLowerCase() : ''
    const pctAnchor = loadMode === 'pct'
      ? pctAnchorText === 'e1rm' ? 'e1rm' as const
        : pctAnchorText === STABLE_ZH.clipboard.topSet || pctAnchorText === 'top_set' ? 'top_set' as const
          : 'one_rm' as const
      : undefined
    const lift = cells[10]
    const refIndex = Number(cells[11])
    const number = Number(cells[12])
    const parsed: ExerciseRow = {
      ...(modern && headerCells[13] === 'tempo' ? clipboardTempo(rawCells[13]) : {}),
      rowKey: keyAt(rows.length + 1),
      ...(modern && pctAnchor && pctAnchor !== 'top_set' && (lift === 'bench' || lift === 'squat' || lift === 'deadlift' || lift === 'pick')
        ? {pctLift: lift === 'pick' ? null : lift} : {}),
      ...(modern && (drop || pctAnchor === 'top_set') && cells[11] ? {
        reference: Number.isInteger(refIndex) && refIndex > 0 && Number.isInteger(number) && number > 0
          ? {rowKey: keyAt(refIndex), setNumber: number} : null,
      } : {}),
      id: `paste-${lineIndex}-${Date.now()}-${Math.round(performance.now())}`,
      serverRowId: null,
      serverSortOrder: null,
      hasLogs: false,
      conflictMessage: null,
      exerciseId: resolved?.id ?? null,
      name: resolved?.name ?? name,
      ...(resolved?.name_en ? { nameEn: resolved.name_en } : {}),
      ku: resolved ? !custom : false,
      custom: resolved ? custom : false,
      isMain: resolved ? resolved.is_competition_lift || resolved.main_lift_family != null : false,
      aux: boxes.length === 0,
      reps: compact?.reps ?? ((cells[2] ?? '').trim() || '—'),
      mode,
      ...(weightRange ? { weightRange } : {}),
      ...(mixedEfforts ? { mixedEfforts } : {}),
      ...(mode === 'bodyweight' && (intensity || mixedEfforts) ? { bodyweightIntensity: true } : {}),
      ...(mode !== 'bodyweight' || intensity || mixedEfforts ? {
        intensity,
        ...(pctAnchor ? { pctAnchor } : {}),
        ...(singleValue ? { intensityMode, intensityBoxes } : {}),
        ...(drop ? { topSetDrop: true } : {}),
        weightMode: weightModeText === 'free_weight' ? 'free_weight' : weightModeText === 'top_set_drop_per_set' ? 'per_set'
          : modern && !legacyPerSetRpe && (weightModeText === STABLE_ZH.clipboard.perSet || weightModeText === STABLE_ZH.clipboard.perSetWeight)
          ? 'per_set' as const
          : 'uniform' as const,
      } : {}),
      boxes,
      note: [modern ? cells[7] ?? '' : (cells[5] ?? '').trim(), compact?.percentage ? `${compact.percentage}%` : '',
        resolved && resolved.name !== name ? splitExerciseSpecification(name).specification : ''].filter(Boolean).join(' · '),
    }
    const previous = rows.at(-1)
    if (modern && cells[9] === 'backoff' && previous && previous.name === parsed.name) {
      ;(previous.backoffs ??= []).push(prescriptionOf(parsed))
    } else rows.push(parsed)
  }
  return rows.length > 0 ? rows : null
}

let cloneSerial = 0
function cloneRow(row: ExerciseRow, prefix: string, index: number): ExerciseRow {
  const source = materializeIntensityRow(row)
  return {
    ...source,
    tempoDraft: source.tempoDraft?.slice(),
    tempo: source.tempo?.map(step => ({ ...step })),
    backoffs: source.backoffs?.map(part => structuredClone(part)),
    id: `${prefix}-${index}-${Date.now()}-${++cloneSerial}`,
    serverRowId: null,
    serverSortOrder: null,
    hasLogs: false,
    conflictMessage: null,
    intensity: source.intensity ? { ...source.intensity } : source.intensity,
    intensityBoxes: source.intensityBoxes?.map((box) => ({ ...box })),
    boxes: source.boxes.map((box) => ({ ...box })),
    opaqueSets: source.opaqueSets?.map(set => ({ ...set })),
  }
}

export function cloneRows(rows: ExerciseRow[], prefix: string, copy = copyTargets(rows)): ExerciseRow[] {
  return rows.map((row, index) => cloneRow(copy(row), prefix, index))
}

/** Source identities stay in the mounted editor. Only the detached copy can cross plans. */
export function encodeGridClipboard(
  weeks: Week[], items: GridSelectionItem[], cut: boolean, tier?: (row: ExerciseRow) => RowDisplayTier, showRestDays = false,
): { content: EditorClipboard; sources: GridSelectionItem[] } | null {
  const sources: GridSelectionItem[] = []
  const headings: string[] = []
  const coachWeeks = weeks.map(coachScheduleForWeek)
  const days: ClipboardDay[] = [...items].sort((a, b) => absoluteDayIndex(a) - absoluteDayIndex(b)).flatMap(item => {
    const { wnum, dow, rowIds } = item
    const week = coachWeeks.find(w => w.num === wnum)
    const day = week?.days.find(d => d.dow === dow)
    if (!week || !day) return []
    const candidates = rowIds ? orderRowsForDisplay(day.rows, tier).filter(row => rowIds.includes(row.id)) : day.rows
    const rows = cut ? candidates.filter(row => !row.hasLogs) : candidates
    if (!rows.length && (rowIds || candidates.length)) return []
    sources.push(rowIds || rows.length !== candidates.length ? { wnum, dow, rowIds: rows.map(row => row.id) } : { wnum, dow })
    headings.push(`# W${week.num2} ${day.dowLabel} ${day.dateLabel}`)
    const offset = absoluteDayIndex(item) - absoluteDayIndex(sources[0])
    const dayType = showRestDays && isRestDay(day) ? 'rest' : day.dayType
    return [{ offset, rows: cloneRows(rows, `clip-${offset}`, row => row), ...(rowIds ? { partial: true } : { dayType, warmupOverrides: normalizeOverrides(day.warmupOverrides) }) }]
  })
  if (!days.length) return null
  const batch = days.flatMap(day => day.rows)
  const lines = days.map((day, i) => headings[i] + '\n' + serializeRowsForClipboard(day.rows, batch))
  if (days.length > 1) return { sources, content: { kind: 'days', days, text: lines.join('\n') } }
  const { rows, dayType, partial, warmupOverrides } = days[0]
  return { sources, content: { kind: partial ? 'row' : 'day', rows, dayType, warmupOverrides, text: serializeRowsForClipboard(rows) } }
}

export function removeSelectedRows(day: DayCol, source: GridSelectionItem): DayCol {
  const released = new Set(day.releasedSortOrders)
  const rows = day.rows.filter(row => {
    if (row.hasLogs || (source.rowIds && !source.rowIds.includes(row.id))) return true
    if (row.serverSortOrder != null) released.add(row.serverSortOrder)
    return false
  })
  const clearWarmup = !source.rowIds && !day.warmupFrozen && !!day.warmupOverrides
  if (rows.length === day.rows.length && !clearWarmup) return day
  return { ...day, ...(clearWarmup ? { warmupOverrides: null } : {}), rows, releasedSortOrders: [...released].sort((a, b) => a - b) }
}

export function removeCutRows(day: DayCol, source: GridSelectionItem): DayCol {
  const cleared = removeSelectedRows(day, source)
  if (cleared === day || day.dayType === 'rest' || cleared.rows.length) return cleared
  return { ...cleared, rest: false, dayType: 'training' }
}

export function pasteBricks(
  day: DayCol, inserted: ExerciseRow[], targetId: string | undefined, tierOf: (row: ExerciseRow) => RowDisplayTier,
): DayCol {
  const rows = (['main', 'aux'] as const).flatMap(tier => {
    const section = day.rows.filter(row => tierOf(row) === tier)
    const additions = inserted.filter(row => tierOf(row) === tier)
    if (!additions.length) return section
    const index = section.findIndex(row => row.id === targetId)
    if (index < 0) return [...section, ...additions]
    const target = section[index]
    // Mixed days keep logged and existing server slots. Request free integer slots
    // between neighbours where possible, leaving overflow to the save adapter.
    if (target.serverSortOrder != null) {
      let slot = target.serverSortOrder + Number(target.hasLogs)
      const next = day.rows.reduce((limit, row) => row.serverSortOrder != null && row.serverSortOrder > target.serverSortOrder!
        ? Math.min(limit, row.serverSortOrder) : limit, Infinity)
      for (const row of additions) {
        if (slot >= next) break
        row.serverSortOrder = slot++
      }
    }
    section.splice(index + Number(target.hasLogs), target.hasLogs ? 0 : 1, ...additions)
    return section
  })
  return { ...day, rows, rest: false, dayType: 'training',
    releasedSortOrders: day.releasedSortOrders?.filter(slot => !inserted.some(row => row.serverSortOrder === slot)) }
}
