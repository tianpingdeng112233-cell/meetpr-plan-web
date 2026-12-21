import { STABLE_ZH } from '../../i18n/stable-zh'
import { S } from '../../i18n/strings'
import { formatRange } from './ranges'
import { rowWeightRange, displayedRowIntensity, rowIntensityBoxes, rowWeightBoxes } from './intensityModel'
import { prescriptionRows, type ExerciseRow, type PctAnchor } from './types'

function percent(anchor?: PctAnchor) {
  return anchor === 'e1rm' ? S.editor.pctE1rm : anchor === 'top_set' ? S.editor.pctTopSet : S.editor.pctOneRm
}

export function effortSummary(row: ExerciseRow): string {
  if (row.mixedEfforts) return row.mixedEfforts.map(e => {
    if (!e) return '—'
    if (e.mode === 'pct') return e.value + percent(e.pctAnchor)
    if (e.mode === 'rir') return e.value + ' RIR'
    return '@' + (e.mode === 'rpe_range' ? formatRange(e) : e.value)
  }).join('/')
  const intensity = displayedRowIntensity(row)
  const values = rowIntensityBoxes(row).map(box => box.empty ? '—' : box.val)
  const value = (new Set(values).size === 1 ? values[0] : values.join('/')) || intensity?.value
  switch (intensity?.mode) {
    case 'pct': return `${value}${percent(row.pctAnchor)}`
    case 'rpe': return `@${value}`
    case 'rir': return `${value} RIR`
    case 'rpe_range': return '@' + formatRange(intensity)
    default: return ''
  }
}

export function shorthand(row: ExerciseRow): string {
  return prescriptionRows(row).map(segmentShorthand).join('\n')
}

function segmentShorthand(row: ExerciseRow): string {
  const load = effortSummary(row)
  const weights = rowWeightBoxes(row).map((box) => (box.empty ? '—' : box.val))
  const range = rowWeightRange(row)
  const weight =
    row.mode === 'bodyweight'
      ? S.common.bodyweight
      : row.weightMode === 'free_weight'
        ? S.editor.freeWeightShort
        : range
          ? formatRange(range)
          : weights.some((w) => w !== '—')
            ? new Set(weights).size === 1
              ? weights[0]
              : weights.join('/')
            : ''
  return [
    `${row.boxes.length || '—'}×${row.reps === STABLE_ZH.failureReps ? S.editor.failureReps : row.reps}`,
    load,
    row.topSetDrop ? S.editor.dropShort + weight : weight ? `· ${weight}` : '',
  ]
    .filter(Boolean)
    .join(' ')
}
