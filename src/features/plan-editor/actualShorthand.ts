import { S } from '../../i18n/strings'
import type { ActualSet } from './actuals'
import { isLegacyBodyweightSet } from './legacyBodyweight'
import type { ExerciseRow } from './types'

const compact = (values: string[]) => new Set(values).size === 1 ? values[0] : values.join('/')
const number = (value: string | null) => value == null || value.trim() === '' || !Number.isFinite(Number(value)) ? '—' : String(Number(value))

type LoadRow = Pick<ExerciseRow, 'mode'> & Partial<ExerciseRow>

function isBodyweightActual(row: LoadRow | null | undefined, index: number) {
  const target = row?.opaqueSets?.find(set => set.set_number === index + 1)
  if (target) return target.set_type !== 'warmup' && (target.load_mode === 'bodyweight' || isLegacyBodyweightSet(target))
  // Match DayColumn's local set positions, including extra sets on the last segment.
  let end = row?.boxes?.length ?? 0
  let mode = row?.mode
  for (const segment of row?.backoffs ?? []) {
    if (index < end) break
    end += segment.boxes.length
    mode = segment.mode
  }
  return mode === 'bodyweight'
}

/** Leave non-bodyweight placeholders and formatting to each view. */
export function actualBodyweight(row: LoadRow | null | undefined, set: Pick<ActualSet, 'set_index' | 'weight_kg'>) {
  return isBodyweightActual(row, set.set_index) ? bodyweightLoad([set.weight_kg]) : null
}

function bodyweightLoad(weights: (string | null)[]) {
  const loads = weights.map(weight => number(weight?.trim() || '0'))
  const added = new Set(loads.filter(load => load !== '0'))
  if (!added.size) return S.editor.cardBodyweight
  return `${S.editor.cardBodyweight}+${added.size === 1 ? [...added][0] : loads.join('/')}`
}

/** Render-only: all recorded attempts count, including failures and extra sets. */
export function actualShorthand(row: LoadRow | null, actuals: readonly ActualSet[]): string {
  const { setsAndEffort, weight } = actualShorthandParts(row, actuals)
  return setsAndEffort + (weight == null ? '' : ` · ${weight}`)
}

/** Keep the weight separately renderable without changing the compact summary text. */
export function actualShorthandParts(row: LoadRow | null, actuals: readonly ActualSet[]) {
  if (!actuals.length) return { setsAndEffort: '—', weight: null }
  const sets = [...actuals].sort((a, b) => a.set_index - b.set_index)
  const reps = compact(sets.map(set => String(set.reps)))
  const rpe = compact(sets.map(set => number(set.rpe)))
  const weight = sets.every(set => isBodyweightActual(row, set.set_index))
    ? bodyweightLoad(sets.map(set => set.weight_kg))
    : compact(sets.map(set => actualBodyweight(row, set) ?? number(set.weight_kg)))
  return {
    setsAndEffort: `${sets.length}×${reps}${rpe === '—' ? '' : ` @${rpe}`}`,
    weight: weight === '—' && !sets.some(set => set.weight_kg === null) ? null : weight,
  }
}
