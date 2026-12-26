import { canonicalRange } from './ranges'
import { STABLE_ZH } from '../../i18n/stable-zh'
import type { WarmupOverrides, Tempo, LiftFamily, SetReferenceFields, IntensityModeWire, LoadModeWire, PctAnchorWire, SetType } from '../../api/types'

export type IntensityMode = 'kg' | 'rpe' | 'bodyweight'

/** Backend spec 034 v2 prescription form. `null` means a weight-only row. */
export type LoadMode = Exclude<LoadModeWire, 'free_weight' | 'bodyweight'>
export type PctAnchor = PctAnchorWire
export type WeightMode = 'uniform' | 'per_set' | 'free_weight'
export type DisplayWeightMode = 'fixed_weight' | 'per_set' | 'weight_range' | 'bodyweight' | 'free_weight'
export type IntensityValueMode = 'uniform' | 'per_set'

export interface Bounds {
  value: string
  high: string
}

export interface TargetRange extends Bounds {
  /** Uniform until explicitly split. Each pair belongs to one set. */
  perSet?: Bounds[]
}

export interface RowIntensity extends TargetRange {
  mode: LoadMode
}

/** One per-set strength box: a value or an empty slot. */
export interface SetBox {
  val: string
  empty: boolean
}

/** Lossless server-set provenance for fields the row grid cannot display. */
export interface OpaqueSetSpec extends SetReferenceFields {
  set_number: number
  target_reps: number
  target_reps_max: number | null
  intensity_mode?: IntensityModeWire
  target_value?: string
  load_mode?: LoadModeWire | null
  target_pct?: string | null
  pct_anchor?: PctAnchorWire | null
  target_rpe?: string | null
  rir_target?: string | number | null
  rpe_low?: string | null
  rpe_high?: string | null
  weight_low?: string | null
  weight_high?: string | null
  top_set_drop_kg?: string | number | null
  target_weight?: string | null
  set_type: SetType
  rest_seconds: number | null
  coach_note: string | null
}

/** Backend 088 appends this compatibility line to responses only. */
export function setCoachNote(set: { coach_note?: string | null; top_set_drop_kg?: string | number | null }) {
  const note = set.coach_note ?? null
  if (set.top_set_drop_kg == null || !note) return note
  return note.replace(/(?:^|\r?\n)顶组 -\d+(?:\.5)? kg$/, '') || null
}

/** Strip response identity fields while retaining every writable set field. */
export function snapshotOpaqueSets(sets: readonly OpaqueSetSpec[]): OpaqueSetSpec[] {
  return [...sets].sort((a, b) => a.set_number - b.set_number).map((set) => ({
    set_number: set.set_number,
    target_reps: set.target_reps,
    target_reps_max: set.target_reps_max,
    intensity_mode: set.intensity_mode,
    target_value: set.target_value,
    load_mode: set.load_mode,
    target_pct: set.target_pct,
    pct_anchor: set.pct_anchor,
    ...(set.ref_row_key != null ? { ref_row_key: set.ref_row_key } : {}),
    ...(set.ref_set_number != null ? { ref_set_number: set.ref_set_number } : {}),
    ...(set.pct_lift != null ? { pct_lift: set.pct_lift } : {}),
    target_rpe: set.target_rpe,
    rir_target: set.rir_target,
    rpe_low: set.rpe_low,
    rpe_high: set.rpe_high,
    weight_low: set.weight_low,
    weight_high: set.weight_high,
    top_set_drop_kg: set.top_set_drop_kg,
    target_weight: set.target_weight,
    set_type: set.set_type,
    rest_seconds: set.rest_seconds,
    coach_note: setCoachNote(set),
  }))
}

export type ImportDoubt = 'new_exercise' | 'note_fallback' | 'inferred' | 'no_date' | 'empty_week' | 'left_blank'

/** One exercise line inside a day. */
export interface ExerciseRow extends ExerciseSegment {
  tempo?: Tempo
  /** Invalid input stays editable but never enters the plan tree. */
  tempoRaw?: string
  /** Selected phases before the first number. No implicit zero-second prescription. */
  tempoDraft?: (string | null)[]
  rowKey?: string
  importDoubts?: ImportDoubt[]
  id: string
  /** Persisted plan_exercise identity. UI-only/new/imported rows have no server identity yet. */
  serverRowId: string | null
  /** Original backend slot, retained so a failed delete+recreate can converge on retry. */
  serverSortOrder: number | null
  /** Server-authoritative exercise history lock. Missing wire fields map to false. */
  hasLogs: boolean
  /** Scoped 409 feedback shown on the affected row. */
  conflictMessage: string | null
  /** Optional catalog target from 083. Legacy editor snapshots used a different, retired `target` field. */
  planTarget?: string
  exerciseId: string | null   // bound catalog exercise id; null = unbound (not yet saveable)
  name: string
  /** English display name only; canonical binding and write paths always use `name`. */
  nameEn?: string | null
  ku: boolean        // matched the exercise catalog
  custom: boolean    // coach-created custom exercise
  isMain: boolean    // backend is_main_lift flag (independent of aux)
  aux: boolean       // accessory with no structured intensity
  backoffs?: ExerciseSegment[]
  /** Original per-set wire data, retained so unsupported fields round-trip losslessly. */
  opaqueSets?: OpaqueSetSpec[]
  /** Grid-owned set fields at the time `opaqueSets` were captured. */
  opaqueSetBaseline?: string
  note: string
}

/** The first prescription lives on the row for compatibility with old drafts. */
export interface SetReference { rowKey: string; setNumber: number }

export interface ExerciseSegment {
  // undefined preserves automatic legacy targets. null is an unfinished explicit choice.
  reference?: SetReference | null
  pctLift?: LiftFamily | null
  /** In this mode boxes hold deductions, never absolute weights. */
  topSetDrop?: boolean
  reps: string       // target reps, e.g. "5" / "8+" / "—"
  /**
   * Legacy source mode. New non-bodyweight rows use `kg`; an omitted `intensity`
   * on an `rpe` row is a lossless compatibility shape for old per-set RPE data.
   */
  mode: IntensityMode
  /**
   * Read provenance for old `load_mode=null + intensity_mode=weight` sets.
   * Their kg values stay in `boxes`; the weight selector presents them as fixed
   * weight until an explicit edit materializes the new wire shape.
   */
  legacyWeightSource?: boolean
  /** Row-level spec-034 intensity. Omitted only for legacy rows/mirrors. */
  intensity?: RowIntensity | null
  weightRange?: TargetRange
  /** Imported sets may have different intensity types or references. Keep each until explicitly replaced. */
  mixedEfforts?: (RowIntensity & { pctAnchor?: PctAnchor } | null)[]
  /** Percentage reference. Missing on legacy rows means the default 1RM anchor. */
  pctAnchor?: PctAnchor
  /** Presentation for pct/rpe/rir values; wire-only ranges stay row-level. */
  intensityMode?: IntensityValueMode
  /** One independent intensity-value slot per set for pct/rpe/rir. */
  intensityBoxes?: SetBox[]
  /** Weight presentation. Omitted legacy rows infer it from their values. */
  weightMode?: WeightMode
  /** A coach selection takes precedence over Q7 automatic classification. */
  weightModeSelected?: boolean
  /** Recompute an automatic choice when the bound exercise changes. */
  autoLoadMode?: boolean
  /** Formal bodyweight intensity; absent on old drafts that hid all intensity. */
  bodyweightIntensity?: boolean
  /** One slot per set. In the new model these are concrete target weights. */
  boxes: SetBox[]
}

/** Project a back-off into the same controls as the first prescription. Never
 * inherit optional effort or weight fields from the preceding prescription. */
export function segmentRow(row: ExerciseRow, segment: ExerciseSegment): ExerciseRow {
  return {
    id: row.id, rowKey: row.rowKey, exerciseId: row.exerciseId, name: row.name, ku: row.ku, custom: row.custom,
    serverRowId: row.serverRowId, serverSortOrder: row.serverSortOrder, hasLogs: row.hasLogs,
    conflictMessage: null, isMain: row.isMain, aux: false, note: row.note, ...segment,
  }
}

export function prescriptionOf(row: ExerciseRow): ExerciseSegment {
  const { reference, pctLift, reps, mode, legacyWeightSource, intensity, weightRange, mixedEfforts, pctAnchor,
    intensityMode, intensityBoxes, weightMode, weightModeSelected, autoLoadMode, bodyweightIntensity, boxes, topSetDrop } = row
  return { reference, pctLift, reps, mode, legacyWeightSource, intensity, weightRange, mixedEfforts, pctAnchor,
    intensityMode, intensityBoxes, weightMode, weightModeSelected, autoLoadMode, bodyweightIntensity, boxes, topSetDrop }
}

export function prescriptionRows(row: ExerciseRow): ExerciseRow[] {
  return [row, ...(row.backoffs ?? []).map(segment => segmentRow(row, segment))]
}

export function editSegment(row: ExerciseRow, index: number, update: (part: ExerciseRow) => ExerciseRow): ExerciseRow {
  if (!index) return update(row)
  return { ...row, backoffs: row.backoffs?.map((part, i) =>
    i === index - 1 ? prescriptionOf(update(segmentRow(row, part))) : part) }
}

// If the first prescription is independent, it already precedes every later
// reference. Otherwise the first one itself needs an earlier matching exercise.
export function missingTopSet(day: DayCol, row: ExerciseRow): boolean {
  if (row.reference !== undefined || !row.exerciseId || !(row.topSetDrop || (row.intensity?.mode === 'pct' && row.pctAnchor === 'top_set'))) return false
  for (const other of day.rows) {
    if (other.id === row.id) break
    if (other.exerciseId && (other.exerciseId === row.exerciseId
      || (other.name === row.name && row.name !== STABLE_ZH.unknownExercise))) return false
  }
  return true
}

export function canonicalEfforts(efforts: ExerciseRow['mixedEfforts']) {
  return efforts?.map(e => e && ({ mode: e.mode, ...canonicalRange(e), pctAnchor: e.pctAnchor }))
}

/** Stable comparison of the set fields the grid can actually edit. */
export function rowSetGridSignature(row: ExerciseSegment & Pick<ExerciseRow, 'backoffs'>): string {
  return JSON.stringify({ ...canonicalSegment(row), backoffs: row.backoffs?.map(canonicalSegment) })
}

export function canonicalSegment(row: ExerciseSegment) {
  return {
    reference: row.reference, pctLift: row.pctLift,
    ...(row.topSetDrop ? { topSetDrop: true } : {}),
    reps: row.reps,
    mode: row.mode,
    ...(row.bodyweightIntensity ? { bodyweightIntensity: true } : {}),
    legacyWeightSource: row.legacyWeightSource ?? false,
    intensity: row.intensity ? { mode: row.intensity.mode, ...canonicalRange(row.intensity) } : null,
    weightRange: row.weightRange && canonicalRange(row.weightRange),
    mixedEfforts: canonicalEfforts(row.mixedEfforts),
    pctAnchor: row.pctAnchor ?? null,
    intensityMode: row.intensityMode ?? null,
    intensityBoxes: row.intensityBoxes?.map(({ val, empty }) => ({ val, empty })) ?? null,
    weightMode: row.weightMode ?? null,
    boxes: row.boxes.map(({ val, empty }) => ({ val, empty })),
  }
}

/** Whether the retained server provenance contains settings hidden by the grid. */
export function hasOpaqueSetSettings(row: ExerciseRow): boolean {
  const sets = row.opaqueSets
  if (!sets?.length) return false
  let offset = 0
  for (const part of prescriptionRows(row)) {
    const first = sets[offset]
    for (let i = 0; i < part.boxes.length; i++) {
      const set = sets[offset++]
      if (!set) return false
      const expectedType = part.reps === STABLE_ZH.failureReps ? 'failed'
        : part.reps.includes('+') && i === part.boxes.length - 1 ? 'amrap' : 'working'
      if (set.target_reps !== first.target_reps || set.target_reps_max !== first.target_reps_max
        || set.rest_seconds != null || (part.mode !== 'bodyweight' && set.coach_note != null)
        || set.set_type !== expectedType) return true
    }
  }
  return false
}

export interface DayCol {
  warmupOverrides?: WarmupOverrides | null
  /** Last server value for this slot. Never copied or serialized with the draft. */
  warmupBaseline?: WarmupOverrides | null
  /** Server-owned. Empty names mean training predated warmups. */
  warmupFrozen?: { names: string[]; done: boolean }
  dow: number          // 0=Mon … 6=Sun
  dowLabel: string
  dateLabel: string
  /** Persisted plan-day identity. Null/absent calendar columns are not training days. */
  serverDayId?: string | null
  /** Backend-authoritative completion marker used by plan-shift eligibility. */
  completedAt?: string | null
  /** Server shift snapshot, present only when it differs from the ordinal plan date. */
  shiftedToDate?: string | null
  /** Tooltip details for a genuinely shifted day. */
  shiftBadge?: {
    originalDate: string
    /** Present only for an athlete move. The grid stays on this coach date. */
    coachDate?: string
    days: number
  } | null
  /** Legacy compatibility marker. Never use as the source of truth; derive rest from rows. */
  rest: boolean
  /** Explicit type; absent only on legacy snapshots and unplanned slots. */
  dayType?: 'training' | 'rest'
  rows: ExerciseRow[]
  /** Unsaved mixed-day deletions whose sort slots may be reused immediately by new rows. */
  releasedSortOrders?: number[]
}

export interface Week {
  /** Week-level doubts also cover weeks without any rows. Snapshot-only. */
  importDoubts?: ImportDoubt[]
  num: number
  num2: string         // zero-padded, e.g. "03"
  range: string
  isCurrent: boolean
  vol: string
  days: DayCol[]
}

/** The only authoritative rest-day rule across rendering and data paths. */
export function isRestDay(day: Pick<DayCol, 'rows' | 'dayType'>): boolean {
  return day.dayType ? day.dayType === 'rest' : day.rows.length === 0
}

export type ColKey = 'name' | 'sets' | 'reps' | 'int' | 'weight' | 'note'
export type ColWidths = Record<ColKey, number>

export const COLS: ColKey[] = ['name', 'sets', 'reps', 'int', 'weight', 'note']
/** Focused week-band defaults: one prescription spans the available canvas. */
export const COL_DEFAULTS: ColWidths = { name: 156, sets: 40, reps: 48, int: 170, weight: 150, note: 80 }
export const COL_MIN: ColWidths = { name: 92, sets: 28, reps: 32, int: 112, weight: 82, note: 48 }

/** Derived: number of working sets shown in the 组 column. */
export function setCount(row: ExerciseRow): string {
  if (row.aux || row.boxes.length === 0) return '—'
  return String(row.boxes.length)
}

/** True when a row carries real content — an exercise name or any filled set —
 *  yet isn't bound to a catalog exercise. Save reconciliation drops such rows
 *  (and delete+recreate can erase them from a day that changed), so they are a
 *  data-loss risk the coach must be warned about. Empty placeholder rows return
 *  false: skipping them loses nothing. */
export function isContentfulUnbound(row: ExerciseRow): boolean {
  if (row.exerciseId) return false
  return !!row.tempo || !!row.tempoRaw || !!row.tempoDraft || !!row.backoffs?.length || row.name.trim() !== ''
    || row.boxes.some((b) => !b.empty && b.val !== '')
    || row.intensityBoxes?.some((b) => !b.empty && b.val !== '') === true
    || !!row.intensity || !!row.weightRange
}

/** Compatibility export used by issue discovery and reconciliation. */
export { isBoundNoSets } from './inputGuard'
