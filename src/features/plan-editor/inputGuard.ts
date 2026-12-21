import { prescriptionRows, rowSetGridSignature, type ExerciseRow, type IntensityMode, type LoadMode, type RowIntensity } from './types'
import { isSingleValueIntensity, rowIntensity, rowWeightRange, rowIntensityBoxes, rowWeightBoxes } from './intensityModel'
import { S } from '../../i18n/strings'
import { STABLE_ZH } from '../../i18n/stable-zh'

export const KG_MAX_EXCLUSIVE = 1000
export const PCT_MIN = 20
export const PCT_MAX = 110
export const RPE_MIN = 1
export const RPE_MAX = 10
export const RPE_STEP = 0.5
export const RIR_MIN = 0
export const RIR_MAX = 9
export const REPS_MIN = 1
export const REPS_MAX = 50

export const INPUT_GUARD_REASONS = {
  get drop() { return S.editor.dropGuard },
  get kg() { return S.editor.kgGuard(KG_MAX_EXCLUSIVE) },
  get pct() { return S.editor.pctGuard(PCT_MIN, PCT_MAX) },
  get rpe() { return S.editor.rpeGuard(RPE_MIN, RPE_MAX) },
  get rir() { return S.editor.rirGuard(RIR_MIN, RIR_MAX) },
  get weightRange() { return S.editor.weightRangeGuard },
  get rpeRange() { return S.editor.rpeRangeGuard },
  get reps() { return S.editor.repsGuard(REPS_MIN, REPS_MAX) },
} as const

export type InputGuardReason = typeof INPUT_GUARD_REASONS[keyof typeof INPUT_GUARD_REASONS]

const TARGET_VALUE_PATTERN = /^\d+(?:\.\d{1,2})?$/
const REPS_PATTERN = STABLE_ZH.patterns.reps
const REPS_INPUT_CHARACTER = STABLE_ZH.patterns.repsCharacter

/** Keep only decimal characters, retaining the first decimal point. */
export function filterStrengthInput(raw: string): string {
  let hasDecimalPoint = false
  let filtered = ''
  for (const character of raw) {
    if (character >= '0' && character <= '9') {
      filtered += character
    } else if (character === '.' && !hasDecimalPoint) {
      filtered += character
      hasDecimalPoint = true
    }
  }
  return filtered
}

/** Keep only the repetitions syntax supported by reconciliation. */
export function filterRepsInput(raw: string): string {
  if (raw.trim() === STABLE_ZH.failureReps) return STABLE_ZH.failureReps
  return [...raw].filter((character) => REPS_INPUT_CHARACTER.test(character)).join('')
}

function parsedDecimal(value: string): number | null {
  const trimmed = value.trim()
  if (!TARGET_VALUE_PATTERN.test(trimmed)) return null
  const numericValue = Number(trimmed)
  return Number.isFinite(numericValue) ? numericValue : null
}

function isHalfStep(value: number): boolean {
  return Number.isInteger(value * 2)
}

export function isValidDrop(value: string): boolean {
  const kg = parsedDecimal(value)
  return kg != null && kg >= 0.5 && kg <= 200 && isHalfStep(kg)
}

export function isValidWeight(value: string): boolean {
  const numericValue = parsedDecimal(value)
  return numericValue != null && numericValue > 0 && numericValue < KG_MAX_EXCLUSIVE
}

/** Compatibility helper retained for import/tests and old row shapes. */
export function isValidStrengthValue(value: string, mode: Exclude<IntensityMode, 'bodyweight'>): boolean {
  const numericValue = parsedDecimal(value)
  if (numericValue == null) return false
  if (mode === 'kg') return isValidWeight(value)
  return numericValue >= RPE_MIN && numericValue <= RPE_MAX && isHalfStep(numericValue)
}

export function isValidReps(value: string): boolean {
  if (value.trim() === STABLE_ZH.failureReps) return true
  const match = value.trim().match(REPS_PATTERN)
  if (!match) return false
  const values = [match[1], match[2]].filter((part): part is string => part != null).map(Number)
  return values.every((numericValue) => numericValue >= REPS_MIN && numericValue <= REPS_MAX)
}

export function intensityReason(mode: LoadMode): InputGuardReason | null {
  switch (mode) {
    case 'pct': return INPUT_GUARD_REASONS.pct
    case 'rpe': return INPUT_GUARD_REASONS.rpe
    case 'rir': return INPUT_GUARD_REASONS.rir
    case 'weight_range': return INPUT_GUARD_REASONS.weightRange
    case 'rpe_range': return INPUT_GUARD_REASONS.rpeRange
    case 'fixed_weight': return null
  }
}

export function isValidIntensity(intensity: RowIntensity): boolean {
  if (intensity.mode === 'fixed_weight') return intensity.value === '' && intensity.high === ''
  const value = parsedDecimal(intensity.value)
  if (value == null) return false
  switch (intensity.mode) {
    case 'pct': return value >= PCT_MIN && value <= PCT_MAX && isHalfStep(value)
    case 'rpe': return value >= RPE_MIN && value <= RPE_MAX && isHalfStep(value)
    case 'rir': return Number.isInteger(value) && value >= RIR_MIN && value <= RIR_MAX
    case 'weight_range': {
      const high = parsedDecimal(intensity.high)
      return high != null && isValidWeight(intensity.value) && isValidWeight(intensity.high) && value < high
    }
    case 'rpe_range': {
      const high = parsedDecimal(intensity.high)
      return high != null
        && value >= RPE_MIN && value <= RPE_MAX && isHalfStep(value)
        && high >= RPE_MIN && high <= RPE_MAX && isHalfStep(high)
        && value < high
    }
  }
}

export function isValidIntensityValue(mode: 'pct' | 'rpe' | 'rir', value: string): boolean {
  return isValidIntensity({ mode, value, high: '' })
}

export interface BoundRowInputIssue {
  hasIncomplete: boolean
  invalidReps: boolean
  invalidIntensity: boolean
  invalidIntensityIndexes: number[]
  invalidWeightIndexes: number[]
  /** Compatibility alias for the old single-column UI/tests. */
  invalidStrengthIndexes: number[]
  reasons: InputGuardReason[]
}

/** Single source of truth for spec-034 completion and matrix validation. */
export function getBoundRowInputIssue(row: ExerciseRow): BoundRowInputIssue | null {
  if (!row.exerciseId || row.hasLogs || (row.aux && !row.backoffs?.length)) return null
  for (const part of prescriptionRows(row)) {
    const issue = segmentInputIssue(part)
    if (issue) return issue
  }
  return null
}

export function segmentInputIssue(row: ExerciseRow): BoundRowInputIssue | null {
  if (!row.exerciseId || row.hasLogs) return null

  const reps = row.reps.trim()
  const missingReps = reps === '' || reps === '—'
  const invalidReps = !missingReps && !isValidReps(reps)
  const missingSets = row.boxes.length === 0

  const intensity = rowIntensity(row)
  const weightRange = rowWeightRange(row)
  const singleIntensity = isSingleValueIntensity(intensity) ? intensity : null
  const intensityBoxes = rowIntensityBoxes(row)
  const invalidIntensityIndexes = singleIntensity
    ? intensityBoxes.flatMap((box, index) => (
      !box.empty && box.val.trim() !== '' && !isValidIntensityValue(singleIntensity.mode, box.val) ? [index] : []
    ))
    : []
  const invalidRowIntensity = intensity?.mode === 'rpe_range'
    && (intensity.perSet ?? [intensity]).some(pair => !isValidIntensity({ ...pair, mode: 'rpe_range' }))
  const invalidWeightRange = weightRange != null
    && (weightRange.perSet ?? [weightRange]).some(pair => !isValidIntensity({ ...pair, mode: 'weight_range' }))
  const invalidIntensity = invalidRowIntensity || invalidWeightRange || invalidIntensityIndexes.length > 0
  const weights = rowWeightBoxes(row)
  const invalidWeightIndexes = weights.flatMap((box, index) => (
    !box.empty && box.val.trim() !== '' && !(row.topSetDrop ? isValidDrop : isValidWeight)(box.val) ? [index] : []
  ))
  const rowIntensityPresent = intensity?.mode === 'rpe_range' && !invalidRowIntensity
  // A row selector cannot represent different load modes within one exercise.
  // Reconciliation writes unchanged source sets verbatim, so check their own prescriptions.
  const stored = row.opaqueSets
  const mixedSets = !row.backoffs?.length && stored?.some(set => set.load_mode !== stored[0].load_mode)
    && row.opaqueSetBaseline === rowSetGridSignature(row) ? stored : undefined
  const incompleteSet = row.boxes.some((_, index) => {
    const set = mixedSets?.[index]
    if (set && set.target_weight == null) {
      if (set.load_mode === 'free_weight' || set.load_mode === 'bodyweight') return false
      if (set.load_mode === 'pct') return !isValidIntensityValue('pct', set.target_pct ?? '')
      if (set.load_mode === 'rpe') return !isValidIntensityValue('rpe', set.target_rpe ?? '')
      if (set.load_mode == null && set.target_value == null) return true
    }
    const hasIntensity = row.mixedEfforts ? !!row.mixedEfforts[index] : singleIntensity
      ? !!intensityBoxes[index] && !intensityBoxes[index].empty && intensityBoxes[index].val.trim() !== ''
      : rowIntensityPresent
    const hasWeight = !!weightRange || !!weights[index] && !weights[index].empty && weights[index].val.trim() !== ''
    if (row.topSetDrop) return !hasWeight || !!intensity && !['rpe', 'rir'].includes(intensity.mode)
    if (row.mode === 'bodyweight') return false
    return row.weightMode === 'free_weight' ? intensity != null && !hasIntensity : !hasIntensity && !hasWeight
  })
  const hasIncomplete = missingReps || missingSets || incompleteSet
  const allInvalidStrengthIndexes = [...new Set([...invalidWeightIndexes, ...invalidIntensityIndexes])]

  if (!hasIncomplete && !invalidReps && !invalidIntensity && invalidWeightIndexes.length === 0) return null

  const reasons: InputGuardReason[] = []
  if (invalidReps) reasons.push(INPUT_GUARD_REASONS.reps)
  if (invalidRowIntensity) reasons.push(INPUT_GUARD_REASONS.rpeRange)
  if (invalidWeightRange) reasons.push(INPUT_GUARD_REASONS.weightRange)
  if (invalidIntensityIndexes.length > 0 && singleIntensity) {
    const reason = intensityReason(singleIntensity.mode)
    if (reason) reasons.push(reason)
  }
  if (invalidWeightIndexes.length > 0) reasons.push(row.topSetDrop ? INPUT_GUARD_REASONS.drop : INPUT_GUARD_REASONS.kg)
  return {
    hasIncomplete,
    invalidReps,
    invalidIntensity,
    invalidIntensityIndexes,
    invalidWeightIndexes,
    invalidStrengthIndexes: allInvalidStrengthIndexes,
    reasons: [...new Set(reasons)],
  }
}

export function isBoundNoSets(row: ExerciseRow): boolean {
  return getBoundRowInputIssue(row) != null
}
