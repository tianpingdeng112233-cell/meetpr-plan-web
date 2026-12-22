import { STABLE_ZH } from '../../i18n/stable-zh'
import { resolveReference, type RowLocations } from './references'
import { fmt, S } from '../../i18n/strings'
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
    case 'pct':
      if (row.reference !== undefined && row.pctAnchor === 'top_set') return value + '%'
      if (row.pctLift) return value + '%' + S.common.liftFamily[row.pctLift] + (row.pctAnchor === 'e1rm' ? 'e1RM' : '1RM')
      return `${value}${percent(row.pctAnchor)}`
    case 'rpe': return `@${value}`
    case 'rir': return `${value} RIR`
    case 'rpe_range': return '@' + formatRange(intensity)
    default: return ''
  }
}

export function shorthand(row: ExerciseRow, locations?: RowLocations, label?: (target:ExerciseRow) => string): string {
  let offset = 0
  return prescriptionRows(row).map(part => {
    const target = locations && resolveReference(locations, row, offset, part.reference)
    offset += part.boxes.length
    if (!target || !part.reference) return segmentShorthand(part)
    const self = target.row.rowKey === row.rowKey
    const name = self ? '' : label?.(target.row) ?? fmt.exerciseName({ name: target.row.name, name_en: target.row.nameEn, custom: target.row.custom })
    const group = self || target.count > 1 ? S.editor.referenceNumber(part.reference.setNumber) : ''
    return segmentShorthand(part, [name, group].filter(Boolean).join(' '))
  }).join('\n')
}

function segmentShorthand(row: ExerciseRow, source = ''): string {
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
    !row.topSetDrop && source,
    row.topSetDrop ? (row.reference === undefined ? S.editor.dropShort : '−') + weight : weight ? `· ${weight}` : '',
    row.topSetDrop && source,
  ]
    .filter(Boolean)
    .join(' ')
}
