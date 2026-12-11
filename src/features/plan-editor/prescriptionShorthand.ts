import { STABLE_ZH } from '../../i18n/stable-zh'
import { S } from '../../i18n/strings'
import { displayedRowIntensity, rowIntensityBoxes, rowWeightBoxes } from './intensityModel'
import type { ExerciseRow } from './types'

export function shorthand(row: ExerciseRow): string {
  const intensity = displayedRowIntensity(row)
  const values = rowIntensityBoxes(row).map((box) => (box.empty ? '—' : box.val))
  const value = values.length && new Set(values).size === 1 ? values[0] : values.join('/')
  const load =
    intensity?.mode === 'pct'
      ? `${value || intensity.value}%`
      : intensity?.mode === 'rpe'
        ? `@${value || intensity.value}`
        : intensity?.mode === 'rir'
          ? `${value || intensity.value} RIR`
          : intensity?.mode === 'rpe_range'
            ? `@${intensity.value}–${intensity.high}`
            : ''
  const weights = rowWeightBoxes(row).map((box) => (box.empty ? '—' : box.val))
  const weight =
    row.mode === 'bodyweight'
      ? S.common.bodyweight
      : row.weightMode === 'free_weight'
        ? S.editor.freeWeightShort
        : intensity?.mode === 'weight_range'
          ? `${intensity.value}–${intensity.high}`
          : weights.some((w) => w !== '—')
            ? new Set(weights).size === 1
              ? weights[0]
              : weights.join('/')
            : ''
  return [
    `${row.boxes.length || '—'}×${row.reps === STABLE_ZH.failureReps ? S.editor.failureReps : row.reps}`,
    load,
    weight ? `· ${weight}` : '',
  ]
    .filter(Boolean)
    .join(' ')
}
