import type { TargetRange, DisplayWeightMode, ExerciseRow, IntensityValueMode, PctAnchor, RowIntensity, SetBox, WeightMode } from './types'

export function isSingleValueIntensity(
  intensity: RowIntensity | null,
): intensity is RowIntensity & { mode: 'pct' | 'rpe' | 'rir' } {
  return intensity?.mode === 'pct' || intensity?.mode === 'rpe' || intensity?.mode === 'rir'
}

export function isLegacyRpeRow(row: ExerciseRow): boolean {
  return row.mode === 'rpe' && row.intensity === undefined
}

/** Present old pure-RPE rows through the new row-level selector without
 * reinterpreting their boxes as weights. Until edited, reconcile can still
 * preserve every old per-set RPE value losslessly. */
export function rowIntensity(row: ExerciseRow): RowIntensity | null {
  // Old bodyweight drafts retained hidden intensity. Only an explicit new
  // selection or a formal server load mode can activate an intensity target.
  if (row.mode === 'bodyweight' && !row.bodyweightIntensity) return null
  if (row.intensity !== undefined) return row.intensity
  if (isLegacyRpeRow(row)) {
    const first = (row.intensityBoxes ?? row.boxes).find((box) => !box.empty && box.val.trim() !== '')
    return { mode: 'rpe', value: first?.val ?? '', high: '' }
  }
  return null
}

/** Strength-column projection. Weight-only wire modes deliberately render as
 * "no intensity" while persistence keeps using `rowIntensity` unchanged. */
export function displayedRowIntensity(row: ExerciseRow): RowIntensity | null {
  const intensity = rowIntensity(row)
  return intensity?.mode === 'weight_range' || intensity?.mode === 'fixed_weight' ? null : intensity
}

/** Legacy/missing pct anchors have always meant 1RM. */
export function rowPctAnchor(row: ExerciseRow): PctAnchor {
  return rowIntensity(row)?.mode === 'pct' ? row.pctAnchor ?? 'one_rm' : 'one_rm'
}

/** Return a copy with no percentage-anchor own-property. */
export function clearPctAnchor(row: ExerciseRow): ExerciseRow {
  const next = { ...row }
  delete next.pctAnchor
  return next
}

export function rowWeightBoxes(row: ExerciseRow): SetBox[] {
  if (row.mode === 'bodyweight' || row.weightMode === 'free_weight' || isLegacyRpeRow(row)) {
    return row.boxes.map(() => ({ val: '', empty: true }))
  }
  return row.boxes
}

function weightModeForBoxes(row: ExerciseRow): WeightMode {
  const values = rowWeightBoxes(row).map((box) => box.empty || box.val.trim() === '' ? '<empty>' : box.val.trim())
  return new Set(values).size > 1 ? 'per_set' : 'uniform'
}

export function inferredWeightMode(row: ExerciseRow): WeightMode {
  if (row.weightMode) return row.weightMode
  return weightModeForBoxes(row)
}

/** Older mirrors stored a weight interval in the effort selector. */
export function rowWeightRange(row: ExerciseRow): TargetRange | undefined {
  if (row.mode === 'bodyweight' || row.weightMode === 'free_weight') return
  if (row.weightRange) return row.weightRange
  const old = row.intensity
  if (old?.mode === 'weight_range') return { value: old.value, high: old.high }
}

export function displayedWeightMode(row: ExerciseRow): DisplayWeightMode {
  if (row.mode === 'bodyweight') return 'bodyweight'
  if (row.weightMode === 'free_weight') return 'free_weight'
  const intensity = rowIntensity(row)
  if (rowWeightRange(row)) return 'weight_range'
  // Stored fixed_weight and old pure-kg rows predate the UI's explicit
  // uniform/per-set choice. Their wire values are authoritative: a differing
  // set must stay individually visible and editable instead of being folded
  // into the first set by the fixed-weight presentation.
  if (intensity?.mode === 'fixed_weight' || row.legacyWeightSource) {
    return weightModeForBoxes(row) === 'per_set' ? 'per_set' : 'fixed_weight'
  }
  return inferredWeightMode(row) === 'per_set' ? 'per_set' : 'fixed_weight'
}

/** Concrete pct/rpe/rir values, one slot per set. Older row-level shapes are
 * expanded on read so callers can always reason at set granularity. */
export function rowIntensityBoxes(row: ExerciseRow): SetBox[] {
  if (isLegacyRpeRow(row)) {
    const source = row.intensityBoxes ?? row.boxes
    return row.boxes.map((_, index) => source[index] ?? { val: '', empty: true })
  }
  const intensity = rowIntensity(row)
  if (!isSingleValueIntensity(intensity)) return row.boxes.map(() => ({ val: '', empty: true }))
  if (row.intensityBoxes) {
    return row.boxes.map((_, index) => row.intensityBoxes?.[index] ?? { val: '', empty: true })
  }
  const value = intensity.value.trim()
  return row.boxes.map(() => ({ val: intensity.value, empty: value === '' }))
}

export function inferredIntensityMode(row: ExerciseRow): IntensityValueMode {
  if (row.intensityMode) return row.intensityMode
  const values = rowIntensityBoxes(row).map((box) => box.empty || box.val.trim() === '' ? '<empty>' : box.val.trim())
  return new Set(values).size > 1 ? 'per_set' : 'uniform'
}

/** Convert a legacy row to the new orthogonal shape before any intensity/weight
 * edit. Its RPE slots already live independently from the empty weight slots. */
export function materializeIntensityRow(row: ExerciseRow): ExerciseRow {
  if (row.mode === 'bodyweight') return row
  if (row.intensity?.mode === 'weight_range') {
    return { ...row, weightRange: rowWeightRange(row), intensity: null }
  }
  if (!row.legacyWeightSource && row.mode !== 'rpe' && row.intensity !== undefined && row.weightMode !== undefined) return row
  const intensity = rowIntensity(row)
  const intensityBoxes = rowIntensityBoxes(row).map((box) => ({ ...box }))
  return {
    ...row,
    legacyWeightSource: undefined,
    mode: 'kg',
    intensity,
    intensityMode: inferredIntensityMode(row),
    intensityBoxes,
    weightMode: inferredWeightMode(row),
    boxes: rowWeightBoxes(row).map((box) => ({ ...box })),
  }
}

/** Q10: only an explicit build-time opt-in enables new free-weight authoring. */
export function freeWeightEnabled(): boolean {
  return import.meta.env.VITE_FREE_WEIGHT_ENABLED === 'true'
}

/** The card projects empty kg slots without changing the stored weight mode. */
export type EmptyWeightChoice = 'new' | 'uniform' | 'per_set' | 'none'

/** Empty kg slots have no stored display mode. Keep the coach's choice for this open card. */
export function cardWeightMode(row: ExerciseRow, choice?: EmptyWeightChoice) {
  const mode = displayedWeightMode(row)
  if (row.topSetDrop) return mode
  if (mode !== 'fixed_weight' && mode !== 'per_set') return mode
  if (rowWeightBoxes(row).some(box => !box.empty && box.val.trim() !== '')) return mode
  if (choice === 'new' || choice === 'uniform') return 'fixed_weight'
  return choice === 'per_set' ? 'per_set' : 'none'
}

type CardIntensityOption = '' | 'pct' | 'rpe' | 'rir' | 'rpe_range' | PctAnchor
const usesPctReference = (row: ExerciseRow) => row.weightMode !== 'free_weight'

export function cardIntensityOptions(row: ExerciseRow): CardIntensityOption[] {
  return usesPctReference(row)
    ? ['', 'one_rm', 'e1rm', 'top_set', 'rpe', 'rir', 'rpe_range']
    : ['', 'pct', 'rpe', 'rir']
}

export function cardIntensityOption(row: ExerciseRow): CardIntensityOption {
  const intensity = displayedRowIntensity(row)
  if (intensity?.mode === 'pct' && usesPctReference(row)) return rowPctAnchor(row)
  if (isSingleValueIntensity(intensity)) return intensity.mode
  return intensity?.mode === 'rpe_range' ? 'rpe_range' : ''
}

export function selectCardIntensity(row: ExerciseRow, option: CardIntensityOption): ExerciseRow {
  const isAnchor = option === 'one_rm' || option === 'e1rm' || option === 'top_set'
  const anchor = isAnchor ? option : undefined
  const mode = isAnchor ? 'pct' : option
  // Templates offer explicit anchors even for a previously free-weight set.
  // Ordinary free-weight prescriptions use the unanchored 'pct' option.
  const keepDrop = row.topSetDrop && mode !== 'pct' && mode !== 'rpe_range'
  row = { ...row, reference: anchor === 'top_set' ? row.reference ?? null : keepDrop ? row.reference : undefined,
    pctLift: anchor && anchor !== 'top_set' ? row.pctLift ?? null : undefined }
  const current = materializeIntensityRow(anchor && row.weightMode === 'free_weight'
    ? { ...row, weightMode: 'uniform' } : row)
  if (anchor && rowIntensity(current)?.mode === 'pct') return { ...current, pctAnchor: anchor }
  const single = mode === 'rpe' || mode === 'rir' || mode === 'pct'
  return {
    ...clearPctAnchor(current),
    mixedEfforts: undefined,
    ...(current.topSetDrop && (mode === 'pct' || mode === 'rpe_range') ? {
      topSetDrop: undefined, weightMode: 'uniform', boxes: current.boxes.map(() => ({ val: '', empty: true })),
    } : {}),
    intensity: mode ? { mode, value: '', high: '' } : null,
    ...(current.mode === 'bodyweight' ? { bodyweightIntensity: true } : {}),
    ...(mode === 'pct' ? { pctAnchor: anchor ?? 'one_rm' } : {}),
    intensityMode: single ? 'uniform' : undefined,
    intensityBoxes: single ? current.boxes.map(() => ({ val: '', empty: true })) : undefined,
  }
}
