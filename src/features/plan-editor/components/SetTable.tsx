import { LiftSelect, SetReferenceButton, useReference, type ReferenceControl } from './ReferenceGrid'
import { useLayoutEffect, useRef } from 'react'
import { S } from '../../../i18n/strings'
import { parseTargetReps } from '../weeklySummary'
import { WeightModeSelect } from './WeightModeSelect'
import { effortSummary } from '../prescriptionShorthand'
import { editRange, toggleRange } from '../ranges'
import type { Bounds, ExerciseRow, TargetRange } from '../types'
import { filterStrengthInput, segmentInputIssue, INPUT_GUARD_REASONS, intensityReason, isValidIntensity, isValidIntensityValue, isValidDrop, isValidWeight } from '../inputGuard'
import {
  cardIntensityOption, cardIntensityOptions, cardWeightMode, selectCardIntensity, type EmptyWeightChoice,
  clearPctAnchor,
  displayedRowIntensity,
  displayedWeightMode,
  inferredIntensityMode,
  isSingleValueIntensity,
  materializeIntensityRow,
  rowIntensity,
  rowIntensityBoxes,
  rowPctAnchor,
  rowWeightBoxes, rowWeightRange,
} from '../intensityModel'
import { actualIntensityChip, actualRpe, filledSetPrescription, actualWeightTone, formatActualWeight, splitActualSets, type ActualSet } from '../actuals'
import { failedAttemptLabel } from '../actualReps'
import { actualToFailure, plannedSetAt } from '../actualShorthand'
import type { LoadMode, RowIntensity } from '../types'

const stop = (event: React.MouseEvent) => event.stopPropagation()
interface Band { start: number; end: number; planEnd: number; span: number }
/** Controlled input whose value passes through a character filter without breaking
 *  typing ergonomics: IME composition is committed (and filtered) only on
 *  compositionend so the candidate window keeps working, and when filtering drops
 *  characters mid-value the caret is restored to the end of the kept prefix instead
 *  of jumping to the end of the input. */
export function GuardedInput({ value, filter, onValue, ...rest }: {
  value: string
  filter: (raw: string) => string
  onValue: (filtered: string) => void
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'filter'>) {
  const ref = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const pendingCaret = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (pendingCaret.current != null) {
      ref.current?.setSelectionRange(pendingCaret.current, pendingCaret.current)
      pendingCaret.current = null
    }
  })
  const commit = (el: HTMLInputElement) => {
    const raw = el.value
    const filtered = filter(raw)
    if (filtered !== raw) {
      const caret = el.selectionStart ?? raw.length
      pendingCaret.current = filter(raw.slice(0, caret)).length
    }
    onValue(filtered)
  }
  return (
    <input
      {...rest} ref={ref} value={value}
      onCompositionStart={() => { composing.current = true }}
      onCompositionEnd={(e) => { composing.current = false; commit(e.currentTarget) }}
      onChange={(e) => {
        // Mid-composition the controlled value must track the IME text verbatim,
        // otherwise React snaps the DOM back and kills the candidate window.
        // The guard predicate flags the transient text; compositionend filters it.
        if (composing.current) { onValue(e.currentTarget.value); return }
        commit(e.currentTarget)
      }}
    />
  )
}

const INTENSITY_OPTIONS: { mode: LoadMode; label: string }[] = [
  { mode: 'pct', label: '%' },
  { mode: 'rpe', label: 'RPE' },
  { mode: 'rir', label: 'RIR' },
  { mode: 'rpe_range', get label() { return S.editor.rpeRange } },
]

const PCT_ANCHOR_OPTIONS = [
  { value: 'one_rm', label: '1RM' },
  { value: 'e1rm', label: 'e1RM' },
  { value: 'top_set', get label() { return S.editor.topSetToday } },
] as const

function intensityPlaceholder(intensity: RowIntensity): string {
  switch (intensity.mode) {
    case 'pct': return '72.5'
    case 'rpe': return '8'
    case 'rir': return '2'
    case 'rpe_range': return '7'
    case 'weight_range': return '165'
    case 'fixed_weight': return ''
  }
}

/** SPEC-038 §3.2: 学员实际完成 chips,渲染在目标格正下方。
 * tone-off = 偏差红,tone-ok = 达标黄,力竭强制红,未完成灰。 */
export function ActualLine({ row, actuals, kind, e1rm = null, highlightedSetIndex }: {
  row?: ExerciseRow
  actuals: ActualSet[]
  kind: 'intensity' | 'weight'
  e1rm?: number | null
  highlightedSetIndex?: number
}) {
  // opaqueSets is the original server prescription, not the editable grid count.
  // Legacy rows without provenance are locked once logged and retain that count.
  const { prescribed, extra } = splitActualSets(actuals, row ? row.opaqueSets?.length ?? row.boxes.length : 0)
  const renderChip = (set: ActualSet, added: boolean) => {
    if (set.filled_by && row && !added) {
      const { load, reps, effort } = filledSetPrescription(row, set)
      return <span key={set.set_index} className={`actual-chip system-filled${set.set_index === highlightedSetIndex ? ' overview-set-highlight' : ''}`}
        title={S.editor.systemFilled}>{kind === 'weight' ? `${load}×${reps}` : effort}</span>
    }
    const failure = failedAttemptLabel(actualToFailure(row, set))
    const rpe = actualRpe(set)
    const chip = kind === 'weight'
      ? { text: formatActualWeight(set, row), tone: row && !added ? actualWeightTone(row, set.set_index, set) : 'added' }
      : row && !added ? actualIntensityChip(row, set.set_index, set, e1rm)
        : { text: rpe == null ? '–' : `@${rpe}`, tone: 'added' }
    const tone = set.failed ? 'off' : !set.completed ? 'missed' : chip.tone
    return (
      <span key={set.set_index} className={`actual-chip tone-${tone}${set.set_index === highlightedSetIndex ? ' overview-set-highlight' : ''}`}
        title={kind === 'weight' ? set.failed ? failure : set.completed ? undefined : S.common.notCompleted : undefined}>
        {chip.text}{kind === 'weight' && set.failed ? ` ${failure}` : ''}
      </span>
    )
  }
  return (
    <span className="actual-line" data-actuals={kind} title={kind === 'intensity' ? S.editor.actualRpe : S.editor.actualWeightReps}>
      <span className="actual-tag">{S.editor.actual}</span>
      {prescribed.map(set => renderChip(set, false))}
      {extra.map((set, position) => row && position === 0 ? (
        <span key={set.set_index} className="actual-added-first"
          style={{ display: 'inline-flex', flex: 'none', flexWrap: 'nowrap', whiteSpace: 'nowrap', alignItems: 'center', gap: 3 }}>
          <span className="actual-tag">{S.editor.addedByAthlete}</span>
          {renderChip(set, true)}
        </span>
      ) : renderChip(set, true))}
    </span>
  )
}

function RangeInputs({ range, mode, band, disabled, selectCell, cellKey, onEdit }: {
  range: TargetRange
  mode: 'weight_range' | 'rpe_range'
  band?: Band
  disabled?: boolean
  selectCell: (index: number) => void
  cellKey: (index: number) => string
  onEdit: (index: number, bounds: Bounds) => void
}) {
  const weight = mode === 'weight_range'
  const kind = weight ? 'weight' : 'intensity'
  return (range.perSet ?? [range]).map(({ value, high }, index) => {
    if (band && (index < band.start || index >= band.planEnd)) return null
    const invalid = !isValidIntensity({ mode, value, high })
    const input = (upper: boolean) => {
      const label = weight ? (upper ? S.editor.weightRangeHigh : S.editor.weightRangeLow)
        : (upper ? S.editor.rpeRangeHigh : S.editor.rpeRangeLow)
      const field = weight ? (upper ? 'weight-range-high' : 'weight-range-low')
        : (upper ? 'intensity-high' : 'intensity')
      return <GuardedInput
        value={upper ? high : value} inputMode="decimal" filter={filterStrengthInput}
        placeholder={weight ? (upper ? '175' : '165') : (upper ? '8' : '7')}
        className={invalid ? 'guard-invalid' : undefined} disabled={disabled}
        data-guard-field={field} data-input-invalid={invalid || undefined} data-set-index={index}
        data-plan-cell={kind} data-plan-cell-key={upper ? undefined : cellKey(index)}
        aria-label={range.perSet ? `${label} ${index + 1}` : label}
        aria-invalid={invalid || undefined} title={invalid ? intensityReason(mode) ?? undefined : undefined}
        onFocus={() => selectCell(index)} onClick={event => { stop(event); selectCell(index) }}
        onValue={next => onEdit(index, upper ? { value, high: next } : { value: next, high })}
      />
    }
    return <span key={index} className={`${kind}-range-inputs`} data-per-set={!!range.perSet || undefined}>
      {input(false)}<span className="range-separator">–</span>{input(true)}
      {weight && !range.perSet && <span className="intensity-unit">kg</span>}
    </span>
  })
}

export function EditableIntensity({ control, templateMode, band, row, width, edit, selectedCell, selectCell, cellKey, readOnly, actuals, e1rm, highlightedSetIndex }: {
  row: ExerciseRow
  templateMode?: boolean
  control?: ReferenceControl
  band?: Band
  width?: number
  edit: (u: (r: ExerciseRow) => ExerciseRow) => void
  selectedCell: (setIndex?: number) => boolean
  selectCell: (setIndex?: number) => void
  cellKey: (setIndex?: number) => string
  readOnly?: boolean
  highlightedSetIndex?: number
  actuals?: ActualSet[] | null
  e1rm?: number | null
}) {
  const actualLine = actuals && actuals.length > 0
    ? <ActualLine highlightedSetIndex={highlightedSetIndex} kind="intensity" row={row} actuals={actuals} e1rm={e1rm ?? null} />
    : null
  if (row.aux && !band) {
    return (
      <div className="gcell" data-c="int" style={{ width, padding: '4px 5px', display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ color: 'var(--mut)', fontSize: 11 }}>—</span>
        {actualLine}
      </div>
    )
  }
  const issue = segmentInputIssue(row)
  const intensity = displayedRowIntensity(row)
  const singleValue = isSingleValueIntensity(intensity)
  const intensityMode = inferredIntensityMode(row)
  const intensityBoxes = rowIntensityBoxes(row)
  const pctAnchor = rowPctAnchor(row)
  const invalid = intensity?.mode === 'rpe_range' && (intensity.perSet ?? [intensity]).some(pair => !isValidIntensity({ ...pair, mode: 'rpe_range' }))
  const title = invalid && intensity ? intensityReason(intensity.mode) ?? undefined : undefined
  const updateIntensity = (updater: (current: RowIntensity | null) => RowIntensity | null) => {
    edit((current) => {
      const materialized = materializeIntensityRow(current)
      return { ...materialized, intensity: updater(rowIntensity(materialized)) }
    })
  }
  const editIntensityValue = (index: number, value: string) => edit((current) => {
    const materialized = materializeIntensityRow(current)
    const currentIntensity = rowIntensity(materialized)
    if (!isSingleValueIntensity(currentIntensity)) return materialized
    const mode = inferredIntensityMode(materialized)
    const boxes = rowIntensityBoxes(materialized).map((box, boxIndex) => (
      mode === 'uniform' || boxIndex === index ? { val: value, empty: value === '' } : box
    ))
    return {
      ...materialized,
      ...(currentIntensity.mode === 'pct' && current.pctAnchor !== 'top_set' && current.weightMode !== 'free_weight'
        ? { pctLift: current.pctLift ?? null } : {}),
      intensity: { ...currentIntensity, value: boxes[0]?.val ?? value },
      intensityMode: mode,
      intensityBoxes: boxes,
    }
  })
  const toggleIntensityMode = () => edit((current) => {
    if (current.intensity?.mode === 'rpe_range') return {
      ...current, intensity: toggleRange(current.intensity, current.boxes.length,
        pair => isValidIntensity({ ...pair, mode: 'rpe_range' })),
    }
    const materialized = materializeIntensityRow(current)
    const currentIntensity = rowIntensity(materialized)
    if (!isSingleValueIntensity(currentIntensity)) return materialized
    const next = inferredIntensityMode(materialized) === 'uniform' ? 'per_set' : 'uniform'
    if (next === 'per_set') return {
      ...materialized,
      intensityMode: next,
      intensityBoxes: rowIntensityBoxes(materialized).map((box) => ({ ...box })),
    }
    const first = rowIntensityBoxes(materialized).find(box => !box.empty && isValidIntensityValue(currentIntensity.mode, box.val))
      ?? { val: '', empty: true }
    return {
      ...materialized,
      intensity: { ...currentIntensity, value: first.val },
      intensityMode: next,
      intensityBoxes: materialized.boxes.map(() => ({ ...first })),
    }
  })
  const perSet = singleValue ? intensityMode === 'per_set' : !!intensity?.perSet
  if (band?.start && (!perSet || band.start >= band.planEnd)) return null
  const cardOption = cardIntensityOption(row)
  const templateOptions = ['', 'one_rm', 'top_set', 'rpe'] as const
  const controls = <>
    <select aria-label={S.editor.intensityType}
      value={row.mixedEfforts ? 'mixed' : band ? cardOption : intensity?.mode ?? ''}
      disabled={readOnly || row.hasLogs} title={row.hasLogs ? S.editor.rowLocked : title}
      onFocus={() => selectCell(singleValue || perSet ? 0 : undefined)}
      onClick={event => { stop(event); selectCell(singleValue || perSet ? 0 : undefined) }}
      onChange={event => {
        const option = event.currentTarget.value as ReturnType<typeof cardIntensityOption>
        edit(current => selectCardIntensity(current, option))
        if (option === 'top_set') control?.pick('intensity')
      }}>
      {row.mixedEfforts && <option value="mixed" disabled>{S.editor.perSet}</option>}
      {band ? (templateMode ? templateOptions : cardIntensityOptions(row)).map(option =>
        <option key={option} disabled={option === 'top_set' && !control?.available} value={option}>{intensityLabel(option)}</option>) : <>
        <option value="">{S.editor.noIntensity}</option>
        {INTENSITY_OPTIONS.filter(option => option.mode !== 'rpe_range'
          || (row.weightMode !== 'free_weight'))
          .map(option => <option value={option.mode} key={option.mode}>{option.label}</option>)}
      </>}
    </select>
    {(singleValue || (band && intensity?.mode === 'rpe_range')) && (!band || !(readOnly || row.hasLogs) || perSet) && (
      <button type="button" className="intensity-mode-toggle" aria-pressed={band ? perSet : undefined}
        disabled={readOnly || row.hasLogs || row.boxes.length === 0}
        title={perSet ? S.editor.switchUniformIntensity : S.editor.switchPerSetIntensity}
        onClick={event => { stop(event); toggleIntensityMode() }}>
        {band ? S.editor.cardPerSet : perSet ? S.editor.uniformValue : S.editor.perSet}
      </button>
    )}
  </>
  return (
    <div
      className={`gcell intcell plan-cell${selectedCell(singleValue || perSet ? 0 : undefined) ? ' plan-cell-selected' : ''}`}
      data-c="int" data-plan-cell="intensity"
      data-plan-cell-key={!singleValue && !perSet ? cellKey() : band && !row.boxes.length ? cellKey(0) : undefined}
      onClick={(event) => { stop(event); selectCell(singleValue || perSet ? 0 : undefined) }}
      style={band ? undefined : { width, padding: '4px 4px', gap: 3, display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}
    >
      <div className={`intensity-controls${perSet ? ' is-per-set' : ''}${band ? ' set-line' : ''}`}>
        {band ? <span className="set-controls" data-muted={!row.boxes.length || !intensity || undefined}>{band.start === 0 && controls}</span> : controls}
        {row.mixedEfforts && <span style={{ gridColumn: '2 / -1', overflowWrap: 'anywhere' }}>{effortSummary(row)}</span>}
        {singleValue && intensity && (
          <>
            {(intensityMode === 'uniform' ? intensityBoxes.slice(0, 1) : intensityBoxes).map((box, index) => {
              const sourceIndex = intensityMode === 'uniform' ? 0 : index
              if (band && (index < band.start || index >= band.planEnd)) return null
              const boxInvalid = intensityMode === 'uniform'
                ? (issue?.invalidIntensityIndexes.length ?? 0) > 0
                : issue?.invalidIntensityIndexes.includes(sourceIndex) ?? false
              return (
                <GuardedInput key={sourceIndex}
                  style={band && !perSet ? { gridColumn: `span ${band.span}` } : undefined}
                  data-uniform={band && !perSet && band.span > 1 && !box.empty || undefined}
                  value={box.empty ? '' : box.val} inputMode="decimal" placeholder={intensityPlaceholder(intensity)}
                  className={`${boxInvalid ? 'guard-invalid ' : ''}plan-cell${selectedCell(sourceIndex) ? ' plan-cell-selected' : ''}`}
                  data-guard-field="intensity" data-set-index={sourceIndex} data-alert-highlight={sourceIndex === highlightedSetIndex || undefined}
                  data-plan-cell="intensity" data-plan-cell-key={cellKey(sourceIndex)}
                  data-input-invalid={boxInvalid ? 'true' : undefined}
                  aria-label={intensityMode === 'uniform' ? S.editor.uniformIntensityValue : S.editor.setIntensityValue(sourceIndex + 1)}
                  aria-invalid={boxInvalid || undefined} title={boxInvalid ? intensityReason(intensity.mode) ?? undefined : undefined}
                  disabled={readOnly || row.hasLogs} filter={filterStrengthInput}
                  onFocus={() => selectCell(sourceIndex)}
                  onClick={(event) => { stop(event); selectCell(sourceIndex) }}
                  onValue={(value) => editIntensityValue(sourceIndex, value)}
                />
              )
            })}
            {control && band && (perSet ? band.planEnd === row.boxes.length : band.start === 0)
              && intensity.mode === 'pct' && cardOption !== 'pct' && <span className="target-suffix">
              <small>%</small>
              {pctAnchor === 'top_set' ?
              <SetReferenceButton row={row} control={control} field="intensity" disabled={!!(readOnly || row.hasLogs)} />
                : <LiftSelect row={row} edit={edit} disabled={!!(readOnly || row.hasLogs)} />}
            </span>}
            {!band && <span className="intensity-unit">{intensity.mode === 'pct' ? '%' : ''}</span>}
            {!band && intensity.mode === 'pct' && (readOnly || row.hasLogs) && pctAnchor !== 'one_rm' && (
              <span className="pct-anchor-label" data-pct-anchor={pctAnchor}>
                {pctAnchor === 'e1rm' ? '×e1RM' : S.editor.topSetMultiplier}
              </span>
            )}
            {!band && intensity.mode === 'pct' && row.weightMode !== 'free_weight' && !readOnly && !row.hasLogs && (
              <select
                className="pct-anchor-select"
                aria-label={S.editor.percentAnchor}
                value={pctAnchor}
                title={S.editor.percentReference}
                onClick={stop}
                onChange={(event) => {
                  const pctAnchor = event.currentTarget.value as ExerciseRow['pctAnchor']
                  edit((current) => ({ ...materializeIntensityRow(current), pctAnchor }))
                }}
              >
                {PCT_ANCHOR_OPTIONS.map((option) => (
                  <option value={option.value} key={option.value}>{option.label}</option>
                ))}
              </select>
            )}
          </>
        )}
        {intensity?.mode === 'rpe_range' && (!band || row.boxes.length > 0) && (
          <RangeInputs mode="rpe_range" range={intensity} band={band} disabled={readOnly || row.hasLogs}
            selectCell={index => selectCell(perSet ? index : undefined)}
            cellKey={index => cellKey(perSet ? index : undefined)}
            onEdit={(index, pair) => updateIntensity(current => current && editRange(current, index, pair))} />
        )}
      </div>
      {actualLine}
    </div>
  )
}

export function EditableWeight({ control, templateMode, band, emptyChoice, onWeightChoice, newRow, row, width, edit, selectedCell, selectCell, cellKey, readOnly, actuals, highlightedSetIndex }: {
  row: ExerciseRow
  templateMode?: boolean
  control?: ReferenceControl
  band?: Band
  width?: number
  edit: (u: (r: ExerciseRow) => ExerciseRow) => void
  emptyChoice?: EmptyWeightChoice
  onWeightChoice?: (choice: EmptyWeightChoice) => void
  newRow?: boolean
  selectedCell: (setIndex: number) => boolean
  selectCell: (setIndex: number) => void
  cellKey: (setIndex: number) => string
  readOnly?: boolean
  highlightedSetIndex?: number
  actuals?: ActualSet[] | null
}) {
  const actualLine = actuals && actuals.length > 0
    ? <ActualLine highlightedSetIndex={highlightedSetIndex} kind="weight" row={row} actuals={actuals} />
    : null
  if (row.aux && !band) {
    return (
      <div className="gcell" data-c="weight" style={{ width, padding: '4px 5px', display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ color: 'var(--mut)', fontSize: 11 }}>—</span>
        {actualLine}
      </div>
    )
  }
  const issue = segmentInputIssue(row)
  const weights = rowWeightBoxes(row)
  const displayMode = band ? cardWeightMode(row, emptyChoice) : displayedWeightMode(row)
  const option = row.topSetDrop ? 'top_set_drop' : displayMode === 'per_set' ? 'fixed_weight' : displayMode
  const displayed = displayMode === 'fixed_weight' ? weights.slice(0, 1)
    : displayMode === 'per_set' ? weights
      : []
  const editWeight = (index: number, value: string) => edit((current) => {
    const currentDisplayMode = band ? cardWeightMode(current, emptyChoice) : displayedWeightMode(current)
    const materialized = materializeIntensityRow(current)
    const boxes = materialized.boxes.map((box, boxIndex) => (
      currentDisplayMode === 'fixed_weight' || boxIndex === index ? { val: value, empty: value === '' } : box
    ))
    return { ...materialized, boxes, weightMode: currentDisplayMode === 'per_set' ? 'per_set' : 'uniform' }
  })
  const setWeightMode = (next: ReturnType<typeof displayedWeightMode> | 'none') => edit((current) => {
    if (!current.topSetDrop && displayedWeightMode(current) === next) return { ...current, weightModeSelected: true }
    const materialized = { ...materializeIntensityRow(current), weightModeSelected: true,
      weightRange: undefined, bodyweightIntensity: undefined, topSetDrop: undefined,
      ...(current.topSetDrop || next === 'free_weight' ? { reference: undefined, pctLift: undefined } : {}),
      ...(current.topSetDrop ? { boxes: current.boxes.map(() => ({ val: '', empty: true })) } : {}) }
    const intensity = displayedRowIntensity(current)
    if (next === 'bodyweight' || next === 'free_weight' || next === 'weight_range') return {
      ...(next === 'free_weight' ? clearPctAnchor(materialized) : materialized),
      mode: next === 'bodyweight' ? 'bodyweight' : 'kg',
      bodyweightIntensity: next === 'bodyweight',
      weightMode: next === 'free_weight' ? 'free_weight' : 'uniform',
      weightRange: next === 'weight_range' ? { value: '', high: '' } : undefined,
      intensity: next === 'free_weight' && !isSingleValueIntensity(intensity) ? null : intensity,
      boxes: materialized.boxes.map(() => ({ val: '', empty: true })),
    }
    if (next === 'none') return { ...materialized, mode: 'kg', intensity, weightMode: 'uniform',
      boxes: materialized.boxes.map(() => ({ val: '', empty: true })) }
    if (next === 'per_set') return { ...materialized, mode: 'kg', intensity, weightMode: 'per_set' }
    const first = materialized.boxes.find(box => !box.empty && isValidWeight(box.val)) ?? { val: '', empty: true }
    return {
      ...materialized,
      mode: 'kg',
      intensity,
      weightMode: 'uniform',
      boxes: materialized.boxes.map(() => ({ ...first })),
    }
  })
  const selectDrop = () => {
    onWeightChoice?.('none')
    control?.pick('weight')
    edit(current => {
      if (current.topSetDrop) return current
      const effort = displayedRowIntensity(current)?.mode
      const base = effort === 'rpe' || effort === 'rir' ? materializeIntensityRow(current) : selectCardIntensity(current, '')
      return { ...base, mode: 'kg', weightMode: 'uniform', weightModeSelected: true,
        topSetDrop: true, reference: current.reference ?? null, pctLift: undefined, weightRange: undefined, bodyweightIntensity: undefined,
        boxes: base.boxes.map(() => ({ val: '', empty: true })) }
    })
  }
  const range = rowWeightRange(row)
  const perSet = displayMode === 'per_set' || !!range?.perSet
  const updateRange = (update: (current: TargetRange, count: number) => TargetRange) => edit(current => {
    const materialized = materializeIntensityRow(current)
    const weightRange = rowWeightRange(materialized)
    return weightRange ? { ...materialized, weightRange: update(weightRange, materialized.boxes.length) } : materialized
  })
  if (band?.start && (!perSet || band.start >= band.planEnd)) return null
  const locked = !!(readOnly || row.hasLogs)
  const weightControlCell = option === 'none' || (option === 'weight_range' && !weights.length)
  return (
    <div className="gcell weightcell" data-c="weight" style={band ? undefined : { width, padding: '3px 4px', display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
      <span className={`weight-controls${perSet ? ' is-per-set' : ''}${band ? ' set-line' : ''}`}>
        {band ? <span
          className={`set-controls${weightControlCell && selectedCell(0) ? ' plan-cell-selected' : ''}`}
          data-plan-cell={weightControlCell ? 'weight' : undefined}
          data-plan-cell-key={weightControlCell ? cellKey(0) : undefined}
          onFocus={weightControlCell ? () => selectCell(0) : undefined}
          data-muted={!weights.length || option === 'none' || undefined}>
          {band.start === 0 && <>
            <WeightModeSelect card disableDrop={!control?.available} templateMode={templateMode} value={option} disabled={locked} title={row.hasLogs ? S.editor.rowLocked : undefined}
              onChange={next => {
                if (next === 'top_set_drop') return selectDrop()
                if (next === 'fixed_weight') {
                  if (option === 'none' || option === 'fixed_weight') {
                    onWeightChoice?.(displayMode === 'per_set' ? 'per_set' : 'uniform')
                    return
                  }
                  onWeightChoice?.('uniform')
                } else if (next === 'none') {
                  onWeightChoice?.('none')
                }
                setWeightMode(next)
              }} />
            {(option === 'fixed_weight' || row.topSetDrop || range) && (!locked || perSet) && (
              <button type="button" className="weight-mode-toggle" disabled={locked || !weights.length}
                aria-pressed={perSet}
                title={perSet ? S.editor.switchUniformWeight : S.editor.switchPerSetWeight}
                onClick={event => {
                  stop(event)
                  if (row.topSetDrop) {
                    edit(current => {
                      if (!perSet) return { ...current, weightMode: 'per_set' }
                      const first = current.boxes.find(b => !b.empty && isValidDrop(b.val)) ?? { val: '', empty: true }
                      return { ...current, weightMode: 'uniform', boxes: current.boxes.map(() => ({ ...first })) }
                    })
                    return
                  }
                  if (range) {
                    updateRange((current, count) => toggleRange(current, count,
                      pair => isValidIntensity({ ...pair, mode: 'weight_range' })))
                    return
                  }
                  onWeightChoice?.(displayMode === 'per_set' ? 'uniform' : 'per_set')
                  setWeightMode(displayMode === 'per_set' ? 'fixed_weight' : 'per_set')
                }}>
                {S.editor.cardPerSet}
              </button>
            )}
          </>}
        </span> : <WeightModeSelect value={displayedWeightMode(row)} disabled={locked}
          title={row.hasLogs ? S.editor.rowLocked : undefined} onChange={setWeightMode} />}
      {band && newRow && !weights.length && option === 'fixed_weight' &&
        <input disabled aria-label={S.editor.cardWeight} placeholder="kg" />}
      {!band && displayMode === 'bodyweight' && <span className="bodyweight-summary">{S.editor.eachSetBodyweight}</span>}
      {displayMode === 'weight_range' && range && (!band || weights.length > 0) && (
        <RangeInputs mode="weight_range" range={range} band={band} disabled={locked}
          selectCell={selectCell} cellKey={cellKey}
          onEdit={(index, pair) => updateRange(current => editRange(current, index, pair))} />
      )}
      {displayed.map((box, index) => {
        const sourceIndex = displayMode === 'fixed_weight' ? 0 : index
        if (band && (index < band.start || index >= band.planEnd)) return null
        const invalid = displayMode === 'fixed_weight'
          ? (issue?.invalidWeightIndexes.length ?? 0) !== 0
          : issue?.invalidWeightIndexes.includes(sourceIndex) ?? false
        const input = (
          <GuardedInput
            style={!row.topSetDrop && band && displayMode === 'fixed_weight' ? { gridColumn: `span ${band.span}` } : undefined}
            data-uniform={band && displayMode === 'fixed_weight' && band.span > 1 && !box.empty || undefined}
            key={sourceIndex} value={box.empty ? '' : box.val} inputMode="decimal" placeholder={row.topSetDrop ? '' : 'kg'}
            aria-label={row.topSetDrop ? S.editor.dropWeight : undefined}
            className={`${invalid ? 'guard-invalid ' : ''}plan-cell${selectedCell(sourceIndex) ? ' plan-cell-selected' : ''}`}
            data-guard-field="weight" data-input-invalid={invalid ? 'true' : undefined}
            data-plan-cell="weight" data-set-index={sourceIndex} data-alert-highlight={sourceIndex === highlightedSetIndex || undefined} data-plan-cell-key={cellKey(sourceIndex)}
            aria-invalid={invalid || undefined} title={invalid ? row.topSetDrop ? INPUT_GUARD_REASONS.drop : INPUT_GUARD_REASONS.kg : undefined}
            disabled={readOnly || row.hasLogs} filter={filterStrengthInput}
            onFocus={() => selectCell(sourceIndex)} onClick={(event) => { stop(event); selectCell(sourceIndex) }}
            onValue={(value) => editWeight(sourceIndex, value)}
          />
        )
        return row.topSetDrop ? <span key={index} className="drop-weight"
          style={band && !perSet ? { gridColumn: `span ${band.span}` } : undefined}>
          <span aria-hidden="true">−</span>{input}{!locked && (!perSet || index === displayed.length - 1) && <small>kg</small>}
        </span> : input
      })}
      {row.topSetDrop && control && band && (perSet ? band.planEnd === row.boxes.length : band.start === 0) &&
        <SetReferenceButton row={row} control={control} field="weight" disabled={locked} />}
      {!band && row.boxes.length === 0 && <span style={{ color: 'var(--mut)', fontSize: 10 }}>{S.editor.enterSets}</span>}
      </span>
      {actualLine}
    </div>
  )
}


function intensityLabel(option: ReturnType<typeof cardIntensityOption>) {
  switch (option) {
    case '': return S.editor.cardNoIntensity
    case 'one_rm': return S.editor.pctOneRm
    case 'e1rm': return S.editor.pctE1rm
    case 'top_set': return S.editor.pctReference
    case 'pct': return '%'
    case 'rpe_range': return S.editor.rpeRange
    default: return option.toUpperCase()
  }
}

type PrescriptionField = 'intensity' | 'weight'
interface SetTableProps {
  segment?: number
  setOffset?: number
  showActuals?: boolean
  templateMode?: boolean
  row?: ExerciseRow
  newRow?: boolean
  emptyChoice?: EmptyWeightChoice
  onWeightChoice?: (choice: EmptyWeightChoice) => void
  actuals: ActualSet[]
  e1rm?: number | null
  highlightedSetIndex?: number
  readOnly?: boolean
  edit?: (update: (row: ExerciseRow) => ExerciseRow) => void
  selectedCell?: (field: PrescriptionField, index?: number) => boolean
  selectCell?: (field: PrescriptionField, index?: number) => void
  cellKey?: (field: PrescriptionField, index?: number) => string
}

function effortSuffix(text: string) {
  return /^[—–]$/.test(text) ? '' : '@' + text.replace(/^@|^RIR /, '')
}

function ActualCell({ row: source, added, set, e1rm, highlighted }: {
  row?: ExerciseRow; added: boolean; set: ActualSet; e1rm?: number | null; highlighted: boolean
}) {
  const row = added ? undefined : source
  const toFailure = actualToFailure(source, set)
  const highlight = highlighted ? ' overview-set-highlight' : ''
  if (row && set.filled_by) {
    const { load, reps, effort } = filledSetPrescription(row, set)
    return <span data-actual-to-failure={toFailure || undefined} className={`actual-chip system-filled${highlight}`} title={S.editor.systemFilled}>
      {load === '—' ? '' : load}×{reps}{effortSuffix(effort)}
    </span>
  }
  const weightReps = formatActualWeight(set, source)
  const failure = failedAttemptLabel(toFailure)
  const effort = row ? actualIntensityChip(row, set.set_index, { ...set, coach_rpe: null }, e1rm ?? null)
    : { text: String(set.actual_rir ?? (set.rpe == null ? '—' : Number(set.rpe))), tone: 'added' }
  const weight = row ? actualWeightTone(row, set.set_index, set) : 'added'
  const target = plannedSetAt(row, set.set_index)
  const minimumReps = toFailure ? null : target?.target_reps ?? (row && parseTargetReps(row.reps))
  const short = minimumReps != null && set.reps < minimumReps
  const tone = set.failed ? 'off' : !set.completed ? 'missed' : short ? 'off'
    : effort.tone === 'off' || weight === 'na' ? effort.tone : weight
  return <span data-actual-to-failure={toFailure || undefined} className={`actual-chip tone-${tone}${highlight}`}
    title={set.failed ? failure : set.completed ? undefined : S.common.notCompleted}>
    {weightReps.replace(/^—/, '')}{effortSuffix(effort.text)}{set.failed && ` ${failure}`}
  </span>
}

export function SetTable({ segment: segmentIndex = 0, setOffset = 0, showActuals, templateMode, row, newRow = false, emptyChoice, onWeightChoice, actuals, e1rm, highlightedSetIndex,
  readOnly, edit, selectedCell, selectCell, cellKey }: SetTableProps) {
  const picker = useReference(row, segmentIndex, edit)
  const control = {...picker, segment:segmentIndex, offset:setOffset}
  const withActuals = showActuals ?? actuals.length > 0
  const count = row?.boxes.length ?? 0
  const prescribed = row?.opaqueSets?.length ?? count
  const { prescribed: logged, extra } = splitActualSets(actuals, prescribed)
  const extraSlots: ActualSet[] = []
  extra.forEach((set, index) => { extraSlots[set.extraColumn ?? index] = set })
  const wide = row && !!(rowWeightRange(row)?.perSet || displayedRowIntensity(row)?.perSet)
  const bandSize = wide ? 3 : 6
  const perSet = wide || row && ((isSingleValueIntensity(displayedRowIntensity(row)) && inferredIntensityMode(row) === 'per_set')
    || cardWeightMode(row, emptyChoice) === 'per_set')
  const plannedColumns = withActuals ? prescribed : count
  const columns = Math.max(1, perSet || highlightedSetIndex != null ? plannedColumns : 0, withActuals ? prescribed + extraSlots.length : 0)
  const fieldProps = (field: PrescriptionField) => ({
    selectedCell: (index?: number) => selectedCell?.(field, index) ?? false,
    selectCell: (index?: number) => selectCell?.(field, index),
    cellKey: (index?: number) => cellKey?.(field, index) ?? '',
    control, readOnly, highlightedSetIndex,
  })
  return <div className="set-table" data-wide={wide || undefined}>
    {Array.from({ length: Math.ceil(columns / bandSize) }, (_, segment) => {
      const start = segment * bandSize
      const end = Math.min(start + bandSize, columns)
      const planEnd = Math.min(end, plannedColumns)
      const band = { start, end, planEnd, span: Math.max(1, planEnd - start) }
      return <div key={segment} className="set-band" style={withActuals ? { gridTemplateColumns: `minmax(48px, 144px) repeat(${end - start}, min-content)` } : undefined}>
        {(columns > 1 || withActuals || !row) && <div className="set-numbers set-line"><span />
          {Array.from({ length: band.end - start }, (_, offset) => {
            const index = start + offset
            return <span key={index} data-alert-highlight={index === highlightedSetIndex || undefined}>{row && index >= plannedColumns ? `+${index - plannedColumns + 1}` : setOffset + index + 1}</span>
          })}
        </div>}
        {row && edit && <>
          {(!row.hasLogs || row.mixedEfforts || cardIntensityOption(row)) && <EditableIntensity templateMode={templateMode} row={row} band={band} edit={edit} {...fieldProps('intensity')} />}
          {(!row.hasLogs || cardWeightMode(row, emptyChoice) !== 'none') && <EditableWeight templateMode={templateMode} row={row} band={band} edit={edit} newRow={newRow} emptyChoice={emptyChoice}
            onWeightChoice={onWeightChoice} {...fieldProps('weight')} />}
        </>}
        {withActuals && <div className="actual-line set-line" data-actuals="combined" title={`${S.editor.actualWeightReps} · ${S.editor.actualRpe}`}>
          <span className="actual-tag">{S.editor.actual}</span>
          {Array.from({ length: end - start }, (_, offset) => {
            const index = start + offset
            const added = index >= prescribed
            const set = added ? extraSlots[index - prescribed] : logged.find(item => item.set_index === index)
            return set ? <ActualCell key={index} row={row} added={added} set={set} e1rm={e1rm}
              highlighted={set.set_index === highlightedSetIndex} /> : <span key={index} />
          })}
        </div>}
      </div>
    })}
  </div>
}
