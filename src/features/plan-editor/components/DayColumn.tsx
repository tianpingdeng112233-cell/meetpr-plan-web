import { DayWarmups } from './DayWarmups'
import { TempoField } from './TempoField'
import { ReferenceContext, useReference } from './ReferenceGrid'
import { needsTarget } from '../references'
import { planOverlapMessage } from '../planOverlap'
import { activeImportDoubts } from '../import/doubts'
import { Fragment, memo, useContext, useLayoutEffect, useRef, useState } from 'react'
import { useEditorEventRef } from '../useEditorEvent'
import type { StudentVideo } from '../../../api/types'
import { VideoBadge } from './VideoMarker'
import { firstGroupVideo, type VideoGroup, type FeedbackEntry } from '../feedbackModel'
import { createPortal } from 'react-dom'
import type { DayCol, ColWidths, ColKey, ExerciseRow } from '../types'
import { missingTopSet, prescriptionRows, editSegment, COLS, hasOpaqueSetSettings, isRestDay } from '../types'
import {
  filterRepsInput,
  segmentInputIssue,
  INPUT_GUARD_REASONS,
} from '../inputGuard'
import { ActualLine, EditableIntensity, EditableWeight, GuardedInput, SetTable } from './SetTable'
import { resizeRange } from '../ranges'
import type { EmptyWeightChoice } from '../intensityModel'
import type { ActualSet, StudentAddedExercise } from '../actuals'
import { compactTonnage, summarizeDaySection, type DaySectionSummary } from '../weeklySummary'
import {
  orderRowsForDisplay,
  planCellKey,
  samePlanCell,
  type PlanCellField,
  type PlanCellSelection,
} from '../selectionModel'
import { fmt, S } from '../../../i18n/strings'
import { STABLE_ZH } from '../../../i18n/stable-zh'
import { addDays, dowLabel, mdLabel } from '../mapping'

export interface WeekBandBadge {
  label: string
  tone: 'squat' | 'bench' | 'deadlift' | 'muscle' | 'neutral'
}

export interface WeekBandDayView {
  badgeFor: (row: ExerciseRow) => WeekBandBadge | null
  /** Display-only ordinal among this week's non-empty training days. */
  trainingDayOrdinal: number | null
  weekdayLabel: string | null
}

export interface DaySkipView {
  badge: React.ReactNode
  panel: React.ReactNode
}

interface Props {
  templateMode?: boolean
  warmupBaseline?: DayCol['warmupOverrides']
  onWarmupChange?: (value: NonNullable<DayCol['warmupOverrides']> | null) => void
  editingWeights?: ReadonlyMap<string, EmptyWeightChoice>
  onWeightChoice?: (rowId: string, choice: EmptyWeightChoice) => void
  feedbackMarker?: React.ReactNode
  skipView?: DaySkipView
  videoGroups?: ReadonlyMap<string, VideoGroup>
  onOpenVideo?: (videoId: string) => void
  videoMarker?: (row: ExerciseRow) => React.ReactNode
  addedVideoMarker?: (exerciseId: string) => React.ReactNode
  highlightedExerciseId?: string | null
  flashingExerciseId?: string | null
  highlightedVideo?: FeedbackEntry | null
  blockView?: { dx: number; date: string; minDate?: string; maxDate?: string; onDate: (date: string) => void; onClose: () => void }
  weekNumber?: number
  columnLetter?: string
  day: DayCol
  colW: ColWidths
  selected: boolean
  selectedRowId?: string | null
  selectedRowIds?: ReadonlySet<string>
  cellSelection?: PlanCellSelection | null
  /** v1.3 experiment: selected-day context rendered in the dark day header. */
  headerContext?: React.ReactNode
  onSelect: (event: React.MouseEvent) => void
  onSelectRow?: (rowId: string, modifiers?: { toggle: boolean; range: boolean }) => void
  onSelectCell?: (rowId: string, field: PlanCellField, setIndex?: number, segmentIndex?: number) => void
  onSetsDraftChange?: (rowId: string, draft: string | null) => void
  readOnly?: boolean
  dayMoveState?: 'source' | 'target' | 'invalid'
  dayMoveDisabledHint?: string | null
  onDayMoveStart?: (e: React.MouseEvent) => void
  onResizeStart: (col: ColKey, e: React.MouseEvent) => void
  onNameFocus: (rowId: string, name: string, el: HTMLElement) => void
  onNameChange: (rowId: string, value: string, el: HTMLElement) => void
  onNameKeyDown?: (rowId: string, event: React.KeyboardEvent<HTMLInputElement>) => void
  onNameCompositionStart?: (rowId: string) => void
  onNameCompositionEnd?: (rowId: string) => void
  onNameBlur: (rowId: string) => void
  onAddRow: (tier: 'main' | 'aux') => void
  /** Display tier resolver (catalog exercise_type based); absent = flat legacy list. */
  rowTier?: (row: ExerciseRow) => 'main' | 'aux'
  onConfirmImport?: (rowId: string) => void
  onEditRow: (rowId: string, updater: (r: ExerciseRow) => ExerciseRow) => void
  onRowDragState?: (state: 'allowed' | 'blocked' | 'cross-section' | null) => void
  onReorderRow?: (dragRowId: string, targetRowId: string, position: 'before' | 'after') => void
  onDeleteRow: (rowId: string) => void
  /** Focused week-band presentation; omitted for the legacy standalone view/tests. */
  weekBand?: WeekBandDayView
  /** SPEC-038: 学员实际完成组(按 serverRowId 对齐);absent = 无打卡数据。 */
  actualsForRow?: (row: ExerciseRow) => ActualSet[] | null
  /** pct 目标换算实际 % 用的主项 e1RM;不可得返回 null。 */
  e1rmForRow?: (row: ExerciseRow) => number | null
  studentAdded?: StudentAddedExercise[]
  hasStudentAddedLogs?: boolean
  exerciseName?: (exerciseId: string) => string
  highlightedSet?: { planExerciseId?: string; setIndex?: number }
  shiftControl?: {
    openToken?: number
    anchorDate: string
    weekNumber: number
    dayOrdinal: number
    affectedDays: number
    completedDays: number
    periodEndDate: string
    periodEndDateAfterShift: (offsetDays: number) => string
    onShift: (offsetDays: number) => Promise<void>
  }
}

const head: React.CSSProperties = {
  fontFamily: 'var(--font-mono)', fontSize: 'var(--day-heading-size, 9px)', letterSpacing: '.06em',
  color: 'var(--mut)', textTransform: 'uppercase',
}
const stop = (e: React.MouseEvent) => e.stopPropagation()

export function ShiftBadge({ day, compact = false }: { day: DayCol; compact?: boolean }) {
  if (!day.shiftBadge) return null
  if (day.shiftBadge.coachDate) {
    const date = addDays(day.shiftBadge.coachDate, 0)
    const label = `${dowLabel(date)} ${date.getMonth() + 1}/${date.getDate()}`
    return <span className="athlete-moved" title={S.editor.athleteMovedTitle(label)}>{S.editor.athleteMoved}</span>
  }
  if (compact) return <span data-shift-badge="">{S.editor.shifted}</span>
  return (
    <span
      data-shift-badge=""
      title={S.editor.shiftBadgeTitle(
        mdLabel(addDays(day.shiftBadge.originalDate, 0)),
        day.shiftBadge.days,
      )}
      style={{
        display: 'inline-flex', alignItems: 'center', flex: 'none', padding: '1px 4px',
        border: '1px solid var(--warn)', borderRadius: 'var(--r-sm)', color: 'var(--warn)',
        fontSize: 8, fontWeight: 600, lineHeight: 1.2, cursor: 'help',
      }}
    >
      {S.editor.shifted}
    </span>
  )
}

function WeekBandCalendarLabel({ weekdayLabel, dateLabel }: {
  weekdayLabel: string | null
  dateLabel: string
}) {
  return (
    <span className="dayhead-calendar" data-day-calendar-label="">
      {weekdayLabel && <span className="dayhead-weekday">{weekdayLabel}</span>}
      <span className="dayhead-date">{dateLabel}</span>
    </span>
  )
}

export function trainingDayTheme(firstMainName: string) {
  return firstMainName.includes(STABLE_ZH.liftNameTokens.squat)
    ? S.editor.squatDay
    : firstMainName.includes(STABLE_ZH.liftNameTokens.bench)
      ? S.editor.benchDay
      : firstMainName.includes(STABLE_ZH.liftNameTokens.deadlift)
        ? S.editor.deadliftDay
        : S.editor.trainingDay
}

export function ShiftArrow() {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" fill="none">
      <path d="M2 6h7M6.5 2.5 10 6 6.5 9.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function PlanShiftControl({ control, dayName }: {
  control: NonNullable<Props['shiftControl']>
  dayName: string
}) {
  const [open, setOpen] = useState(control.openToken != null)
  const openedToken = useRef(control.openToken)
  useLayoutEffect(() => {
    if (control.openToken != null && openedToken.current !== control.openToken) {
      openedToken.current = control.openToken
      setOpen(true)
    }
  }, [control.openToken])
  const buttonRef = useRef<HTMLButtonElement>(null)
  return <>
    <button ref={buttonRef} type="button" className="day-shift-action"
      onMouseDown={event => { event.preventDefault(); event.stopPropagation() }}
      onClick={event => { event.stopPropagation(); setOpen(value => !value) }}>
      <ShiftArrow />{S.editor.shiftAction}
    </button>
    {open && <PlanShiftPanel control={control} dayName={dayName} anchor={() => buttonRef.current?.closest('.dayhead')} onClose={() => setOpen(false)} />}
  </>
}

export function PlanShiftPanel({ control, dayName, anchor, onClose }: {
  control: NonNullable<Props['shiftControl']>
  dayName: string
  anchor: Element | null | undefined | (() => Element | null | undefined)
  onClose: () => void
}) {
  const [draft, setDraft] = useState('1')
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState('')
  const [panelPosition, setPanelPosition] = useState<{ top: number; left: number } | null>(null)
  const offsetDays = Math.max(1, Math.min(30, Number.parseInt(draft, 10) || 1))
  const target = addDays(control.anchorDate, offsetDays)
  const periodEnd = addDays(control.periodEndDateAfterShift(offsetDays), 0)
  const clampDraft = () => setDraft(String(offsetDays))
  const changeBy = (delta: number) => setDraft(String(Math.max(1, Math.min(30, offsetDays + delta))))

  useLayoutEffect(() => {
    const updatePosition = () => {
      const rect = (typeof anchor === 'function' ? anchor() : anchor)?.getBoundingClientRect()
      if (!rect) return
      setPanelPosition({
        top: rect.bottom + 6,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 348)),
      })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [anchor])

  return panelPosition && createPortal((
    <>
      <span className="day-shift-dismiss" onClick={(event) => { event.stopPropagation(); onClose() }} />
      <span
        className="day-shift-panel"
        data-popover=""
        data-plan-shift-panel=""
        style={panelPosition}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        <span className="day-shift-title">
          {S.editor.shiftPanelTitle(mdLabel(addDays(control.anchorDate, 0)), control.weekNumber, control.dayOrdinal)}
        </span>
        <span className="day-shift-subtitle">{S.editor.shiftPanelSubtitle}</span>
        <span className="day-shift-stepper-row">
          <span className="day-shift-stepper">
            <button type="button" aria-label={S.editor.decreaseShiftDays} disabled={offsetDays <= 1 || applying} onClick={() => changeBy(-1)}>−</button>
            <input
              aria-label={S.editor.shiftDaysUnit}
              inputMode="numeric"
              value={draft}
              disabled={applying}
              onChange={(event) => {
                const digits = event.currentTarget.value.replace(/\D/g, '').slice(0, 2)
                setDraft(digits === '' ? '' : String(Math.max(1, Math.min(30, Number(digits)))))
              }}
              onBlur={clampDraft}
            />
            <button type="button" aria-label={S.editor.increaseShiftDays} disabled={offsetDays >= 30 || applying} onClick={() => changeBy(1)}>+</button>
            <span>{S.editor.shiftDaysUnit}</span>
          </span>
          <span className="day-shift-range">{S.editor.shiftDaysRange}</span>
        </span>
        <span className="day-shift-preview">
          <span>{S.editor.shiftPreviewDay(
            control.weekNumber,
            control.dayOrdinal,
            dayName,
            mdLabel(target),
            dowLabel(target),
          )}</span>
          <span>{S.editor.shiftAffectedDays(control.affectedDays, control.completedDays)}</span>
          <span>{S.editor.shiftPeriodEnd(mdLabel(addDays(control.periodEndDate, 0)), mdLabel(periodEnd))}</span>
        </span>
        {control.affectedDays === 0
          ? <span className="day-shift-error">{S.editor.shiftNoTargetDays}</span>
          : <span className="day-shift-note">{S.editor.shiftStudentNotice}</span>}
        {error && <span className="day-shift-error" role="alert">{error}</span>}
        <span className="day-shift-actions">
          <button type="button" disabled={applying} onClick={() => onClose()}>{S.common.cancel}</button>
          <button
            type="button"
            className="apply"
            disabled={applying || control.affectedDays === 0}
            onClick={() => {
              setApplying(true)
              setError('')
              void control.onShift(offsetDays)
                .then(() => onClose())
                .catch((caught: unknown) => {
                  const code = typeof caught === 'object' && caught !== null && 'code' in caught
                    ? String(Reflect.get(caught, 'code'))
                    : ''
                  setError(planOverlapMessage(caught) ?? (code === 'SHIFT_NO_TARGET_DAYS' ? S.editor.shiftNoTargetDays : S.editor.shiftFailed))
                })
                .finally(() => setApplying(false))
            }}
          >
            {S.editor.shiftSubmit(offsetDays)}
          </button>
        </span>
      </span>
    </>
  ), document.body)
}

const baseInput: React.CSSProperties = {
  background: 'transparent', border: '1px solid transparent', borderRadius: 3,
  color: 'var(--txt)', fontSize: 'var(--day-input-size, 11px)', fontFamily: 'var(--font-sans)', outline: 'none',
  padding: '1px 2px', boxSizing: 'border-box', fontVariantNumeric: 'tabular-nums',
}

function setBoxesLen(boxes: ExerciseRow['boxes'], n: number) {
  if (n <= boxes.length) return boxes.slice(0, n)
  // Adding a set should preserve the prescription the coach can already see;
  // an empty invisible set used to make the displayed count differ from save.
  const last = boxes[boxes.length - 1] ?? { val: '', empty: true }
  return [...boxes, ...Array.from({ length: n - boxes.length }, () => ({ ...last }))]
}

function resizeRowSets(row: ExerciseRow, n: number): ExerciseRow {
  return {
    ...row,
    boxes: setBoxesLen(row.boxes, n),
    mixedEfforts: row.mixedEfforts && Array.from({ length: n }, (_, i) =>
      row.mixedEfforts![Math.min(i, row.mixedEfforts!.length - 1)] ?? null),
    weightRange: row.weightRange && resizeRange(row.weightRange, n),
    intensity: row.intensity && resizeRange(row.intensity, n),
    intensityBoxes: row.intensityBoxes ? setBoxesLen(row.intensityBoxes, n) : row.intensityBoxes,
    aux: n > 0 ? false : row.aux,
  }
}

/** Set-count field. Backed by a local draft so the digit can be deleted: an empty
 *  field is a valid transient edit state (shown blank) that commits to 0 sets on
 *  blur, instead of snapping back to the current count. Non-empty edits still
 *  commit live so the per-set boxes track the count as the coach types. */
function SetsInput({ count, disabled, aux, onCommit, onSelect, onDraftChange }: {
  count: number
  disabled?: boolean
  aux: boolean
  onCommit: (n: number) => void
  onSelect?: () => void
  onDraftChange?: (draft: string | null) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? (count > 0 ? String(count) : '')
  const clamp = (raw: string) => Math.max(0, Math.min(12, parseInt(raw, 10) || 0))
  return (
    <input
      value={value} inputMode="numeric" disabled={disabled} placeholder={aux ? '—' : ''}
      onFocus={() => onSelect?.()}
      onClick={(event) => { stop(event); onSelect?.() }}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^0-9]/g, '')
        setDraft(raw)
        onDraftChange?.(raw)
        // Empty is a transient edit state (deferred to blur → 0); non-empty commits
        // live so the weight boxes appear/disappear as the count is typed.
        if (raw !== '') onCommit(clamp(raw))
      }}
      onBlur={() => {
        if (draft === null) return
        // Non-empty values already committed live on change; re-committing the
        // same count here would push a duplicate undo record (undo would need
        // two presses). Blur only needs to land the deferred empty→0 case.
        const next = draft.trim() === '' ? 0 : clamp(draft)
        if (next !== count) onCommit(next)
        setDraft(null)
        onDraftChange?.(null)
      }}
      style={{ ...baseInput, width: '100%', textAlign: 'center', color: 'var(--txt)', fontFamily: 'var(--font-mono)', fontSize: 'var(--day-number-size, 11px)', fontWeight: 500 }}
    />
  )
}

/** Section divider between the main-lift block and the accessory block. */
function TierHeader({ label, accent, width, summary }: { label: string; accent?: boolean; width: number; summary: DaySectionSummary }) {
  return (
    <div className={`tierhead${accent ? ' main' : ' aux'}`} style={{ width }}>
      <span className="tierhead-bar" />
      <span className="tierhead-label">{label}</span>
      <span className="tierhead-summary" aria-label={S.editor.tierSummary(summary.sets, summary.tonnage > 0 ? compactTonnage(summary.tonnage) : undefined)}>
        <span>{S.common.countSets(summary.sets)}</span>
        {summary.tonnage > 0 && <span className="tierhead-tonnage"> · {S.editor.totalWeight} {compactTonnage(summary.tonnage)}</span>}
      </span>
    </div>
  )
}

export function DayColumn({
  feedbackMarker, skipView, videoMarker, videoGroups, onOpenVideo, addedVideoMarker, highlightedVideo, highlightedExerciseId, flashingExerciseId,
  templateMode, warmupBaseline, onWarmupChange, blockView, editingWeights, onWeightChoice,
  weekNumber = 0,
  columnLetter,
  day,
  colW,
  selected,
  selectedRowId,
  selectedRowIds,
  cellSelection,
  headerContext,
  onSelect,
  onSelectRow,
  onSelectCell,
  onSetsDraftChange,
  readOnly,
  dayMoveState,
  dayMoveDisabledHint,
  onDayMoveStart,
  onResizeStart,
  onNameFocus,
  onNameChange,
  onNameKeyDown,
  onNameCompositionStart,
  onNameCompositionEnd,
  onNameBlur,
  onAddRow,
  rowTier,
  onEditRow,
  onConfirmImport,
  onReorderRow,
  onRowDragState,
  onDeleteRow,
  weekBand,
  actualsForRow,
  studentAdded,
  hasStudentAddedLogs = studentAdded?.some(exercise => exercise.sets.length),
  exerciseName,
  e1rmForRow,
  shiftControl,
  highlightedSet,
}: Props) {
  const pendingAdd = useRef<Set<string> | null>(null)
  const cardBody = useRef<HTMLDivElement>(null)
  const [dateOpen, setDateOpen] = useState(false)
  const [dragRowId, setDragRowId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ rowId: string; position: 'before' | 'after' } | null>(null)
  const hasDayLogs = day.rows.some(row => row.hasLogs) || !!(blockView && hasStudentAddedLogs)
  const dragDisabled = readOnly || !onReorderRow || hasDayLogs
  const dragCleanup = useRef<(() => void) | null>(null)
  const suppressRowClick = useRef(false)
  useLayoutEffect(() => () => dragCleanup.current?.(), [])
  const dragDisabledTitle = readOnly ? S.editor.historyReadOnlyBanner : S.editor.dayLockedForDrag
  const dayMoveClass = dayMoveState ? ` day-move-${dayMoveState}` : ''
  const dayMoveTitle = dayMoveDisabledHint ?? S.editor.moveDayHint
  const dayMoveCursor = dayMoveDisabledHint ? 'not-allowed' : 'grab'
  const resolveTier = (row: ExerciseRow) => rowTier?.(row) ?? (row.isMain ? 'main' : 'aux')
  const displayRows = orderRowsForDisplay(day.rows, rowTier)
  const mainRowsForDay = day.rows.filter((row) => resolveTier(row) === 'main')
  const auxRowsForDay = day.rows.filter((row) => resolveTier(row) === 'aux')
  const mainDaySummary = summarizeDaySection(mainRowsForDay)
  const auxDaySummary = summarizeDaySection(auxRowsForDay)
  const dayTonnage = mainDaySummary.tonnage + auxDaySummary.tonnage
  const dayTheme = trainingDayTheme(mainRowsForDay[0]?.name ?? '')
  const dayMeta = S.editor.dayMeta(mainDaySummary.sets, auxDaySummary.sets, compactTonnage(dayTonnage))
  const shiftAction = shiftControl ? <PlanShiftControl control={shiftControl} dayName={dayTheme} /> : null
  const startRowDrag = (e: React.MouseEvent, rowId: string) => {
    if (e.button !== 0 || dragDisabled
      || (e.target as HTMLElement).closest('input,textarea,select,button,a,[role="button"],[contenteditable],.rowdel,[data-video-marker]')) return
    e.preventDefault()
    e.stopPropagation()
    dragCleanup.current?.()
    const x = e.clientX, y = e.clientY
    let moved = false
    let currentDrop: { rowId: string; position: 'before' | 'after' } | null = null
    const previousUserSelect = document.body.style.userSelect
    const previousCursor = document.body.style.cursor
    const dragRow = day.rows.find(r => r.id === rowId)!

    const updateDropTarget = (clientX: number, clientY: number) => {
      const target = document.elementsFromPoint(clientX, clientY)
        .map(el => el.closest<HTMLElement>('[data-rowid],[data-student-added]'))
        .find(el => el != null)
      const targetRow = day.rows.find(r => r.id === target?.dataset.rowid)
      const crossSection = !!targetRow && resolveTier(targetRow) !== resolveTier(dragRow)
      currentDrop = null
      if (target && targetRow && targetRow.id !== rowId && !target.hasAttribute('data-student-added') && !crossSection) {
        const rect = target.getBoundingClientRect()
        currentDrop = { rowId: targetRow.id, position: clientY < rect.top + rect.height / 2 ? 'before' : 'after' }
      }
      setDropTarget(currentDrop)
      document.body.style.cursor = currentDrop ? 'grabbing' : 'not-allowed'
      onRowDragState?.(crossSection ? 'cross-section' : currentDrop ? 'allowed' : 'blocked')
    }
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', cleanup)
      document.body.style.userSelect = previousUserSelect
      document.body.style.cursor = previousCursor
      setDragRowId(null)
      setDropTarget(null)
      onRowDragState?.(null)
      dragCleanup.current = null
      if (moved) window.setTimeout(() => { suppressRowClick.current = false }, 0)
    }
    const onMove = (ev: MouseEvent) => {
      if (ev.buttons === 0) { cleanup(); return }
      if (!moved && Math.hypot(ev.clientX - x, ev.clientY - y) < 5) return
      ev.preventDefault()
      if (!moved) {
        moved = true
        suppressRowClick.current = true
        setDragRowId(rowId)
        onSelectRow?.(rowId, { toggle: false, range: false })
        document.body.style.userSelect = 'none'
      }
      updateDropTarget(ev.clientX, ev.clientY)
    }
    const onUp = (ev: MouseEvent) => {
      if (moved) {
        updateDropTarget(ev.clientX, ev.clientY)
        if (currentDrop) onReorderRow?.(rowId, currentDrop.rowId, currentDrop.position)
      }
      cleanup()
    }
    dragCleanup.current = cleanup
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', cleanup)
  }

  const rowEvents = useEditorEventRef({ onSelectRow, onNameFocus, onNameChange, onNameKeyDown, onNameCompositionStart, onNameCompositionEnd, onNameBlur, onSetsDraftChange, onWeightChoice, startRowDrag, onDeleteRow, onConfirmImport, onEditRow, onSelectCell, suppressRowClick })

  useLayoutEffect(() => {
    if (!pendingAdd.current) return
    const added = day.rows.find(row => !pendingAdd.current!.has(row.id))
    if (!added) return
    pendingAdd.current = null
    onWeightChoice?.(added.id, 'new')
    cardBody.current?.querySelector<HTMLInputElement>(`[data-rowid="${added.id}"] [data-c="name"] input`)?.focus()
  }, [day.rows, onWeightChoice])

  if (isRestDay(day) && !weekBand) {
    return (
      <div className={`day restday${selected ? ' sel' : ''}${dayMoveClass}`} data-dow={day.dow} onClick={onSelect}>
        <div className="dayhead" data-day-move-handle="" title={dayMoveTitle} onMouseDown={onDayMoveStart}
          style={{ cursor: dayMoveCursor }}>
          <span className="dayhead-primary">{!dayMoveDisabledHint && <span className="day-move-grip" aria-hidden="true">⋮ </span>}{day.dowLabel}</span>
          <span className="dayhead-date">{day.dateLabel}</span>
          <ShiftBadge day={day} />
          {shiftAction}
        </div>
        <div className="restday-body">
          <span>{S.editor.rest}</span>
        </div>
      </div>
    )
  }

  // In the week-band view, rest is presentation derived solely from whether
  // the day has action rows. The stored flag remains readable for legacy data,
  // but cannot hide rows or force a populated day into a rest presentation.
  if (weekBand && isRestDay(day) && !blockView) {
    return (
      <div className={`day restday week-band-rest-card${selected ? ' sel' : ''}${dayMoveClass}`}
        data-dow={day.dow} data-derived-rest="true" onClick={onSelect}>
        <div className="dayhead week-band-rest-line" data-day-move-handle="" title={dayMoveTitle} onMouseDown={onDayMoveStart}
          style={{ cursor: dayMoveCursor }}>
          <span className="dayhead-line">
            {!dayMoveDisabledHint && <span className="day-move-grip" aria-hidden="true">⋮</span>}
            <WeekBandCalendarLabel weekdayLabel={weekBand.weekdayLabel} dateLabel={day.dateLabel} />
            <ShiftBadge day={day} />
            {shiftAction}
            {columnLetter && <kbd className="day-column-key">{columnLetter}</kbd>}
          </span>
          <span className="week-band-rest-label">{S.editor.rest}</span>
          {headerContext}
          {!readOnly && (
            <button type="button" className="week-band-rest-add" data-add-tier="main"
              onMouseDown={stop} onClick={(event) => { stop(event); onAddRow('main') }}>
              <span aria-hidden="true">＋</span> {S.editor.addAction}
            </button>
          )}
        </div>
      </div>
    )
  }

  const frozenWidth = weekBand ? 28 : 0
  const total = COLS.reduce((s, k) => s + colW[k], 0) + frozenWidth
  let acc = frozenWidth
  const dividers = COLS.map((k) => { acc += colW[k]; return { col: k, left: acc } })

  return (
    <div className={`day${selected ? ' sel' : ''}${dayMoveClass}${weekBand ? ' week-band-day' : ''}`} data-dow={day.dow} onClick={onSelect}>
      {blockView ? <>
        <div className="block-edit-head">
          <div><strong>W{weekNumber} · D{blockView.dx + 1}</strong>{' '}
            {templateMode ? <span className="block-edit-date">{day.dowLabel}</span> : <span className="block-edit-date">
              <button type="button" aria-label={S.editor.blockDate} aria-expanded={dateOpen}
                disabled={readOnly || !!day.completedAt || hasDayLogs}
                onClick={event => { stop(event); setDateOpen(open => !open) }}>
                <span data-day-calendar-label="">{day.dowLabel} {day.dateLabel}</span>
              </button>
              <ShiftBadge day={day} />
              {dateOpen && <input autoFocus type="date" aria-label={S.editor.blockDate} value={blockView.date}
                min={blockView.minDate} max={blockView.maxDate} onClick={stop}
                onBlur={() => setDateOpen(false)}
                onChange={event => { blockView.onDate(event.target.value); setDateOpen(false) }} />}
            </span>}
          </div>
          {skipView?.badge}
          {feedbackMarker}
          <div className="block-edit-actions"><button type="button" onClick={event => { stop(event); blockView.onClose() }}>{S.editor.blockClose}</button></div>
        </div>
      </> : <>
      <div className="dayhead" data-day-move-handle="" title={dayMoveTitle} onMouseDown={onDayMoveStart}
        style={{ cursor: dayMoveCursor }}>
        <span className="dayhead-line">
          {!dayMoveDisabledHint && <span className="day-move-grip" aria-hidden="true">⋮</span>}
          <span className="dayhead-primary">{weekBand ? `D${weekBand.trainingDayOrdinal}` : day.dowLabel}</span>
          {weekBand && <WeekBandCalendarLabel weekdayLabel={weekBand.weekdayLabel} dateLabel={day.dateLabel} />}
          {!weekBand && <span className="dayhead-date">{day.dateLabel}</span>}
          <ShiftBadge day={day} />
          {shiftAction}
          {columnLetter && <kbd className="day-column-key">{columnLetter}</kbd>}
        </span>
        <span className="dayhead-theme">{dayTheme}</span>
        <span className="dayhead-meta">{dayMeta}</span>
        {headerContext}
      </div>
      </>}


      {!blockView && day.rows.some(row => activeImportDoubts(row.importDoubts).length) && <small className="import-review-hint">{S.sheetImport.reviewedHint}</small>}
      <div ref={cardBody} className={`daygrid${!blockView && day.rows.some(row => activeImportDoubts(row.importDoubts).length) ? ' has-import-doubts' : ''}`} style={{ width: total, fontVariantNumeric: 'tabular-nums' }}>
        {!templateMode && onWarmupChange && <DayWarmups day={day} baseline={warmupBaseline} readOnly={readOnly} change={onWarmupChange} />}
        {!blockView && <div className="gridhead" style={{ display: 'flex', alignItems: 'stretch', background: 'var(--card-bg)', borderBottom: '1px solid var(--line)' }}>
          {weekBand && <div className="gcell week-band-frozen week-band-index" data-c="index" style={{ width: 28, padding: '4px 3px', textAlign: 'center', ...head }}>#</div>}
          <div className={`gcell${weekBand ? ' week-band-frozen' : ''}`} data-c="name" style={{ width: colW.name, padding: '4px 6px', ...head }}>{S.common.action}</div>
          <div className="gcell" data-c="sets" style={{ width: colW.sets, padding: '4px 4px', textAlign: 'center', ...head }}>{S.common.sets}</div>
          <div className="gcell" data-c="reps" style={{ width: colW.reps, padding: '4px 4px', textAlign: 'center', ...head }}>{S.common.reps}</div>
          <div className="gcell" data-c="int" style={{ width: colW.int, padding: '4px 6px', ...head }}>{S.common.intensity}</div>
          <div className="gcell" data-c="weight" style={{ width: colW.weight, padding: '4px 6px', ...head }}>{S.common.weight}</div>
          <div className="gcell" data-c="note" style={{ width: colW.note, padding: '4px 6px', ...head }}>{S.common.notes}</div>
        </div>}

        {(() => {
        const renderRow = (row: ExerciseRow, rowNumber?: number) => {
          const group = videoGroups?.get(row.id)
          const badge = weekBand && !blockView ? weekBand.badgeFor(row) : null
          return <EditorExerciseRow missingTop={missingTopSet(day, row)} key={row.id} row={row} rowNumber={rowNumber} dow={day.dow}
            weekNumber={weekNumber} weekBand={!!weekBand} templateMode={templateMode} blockView={!!blockView} colW={colW} readOnly={!!readOnly}
            highlightedSetIndex={row.serverRowId === highlightedSet?.planExerciseId ? highlightedSet?.setIndex : undefined}
            isSelectedRow={selectedRowIds?.has(row.id) ?? selectedRowId === row.id}
            cellSelection={cellSelection?.rowId === row.id ? cellSelection : null}
            dropPosition={dropTarget?.rowId === row.id ? dropTarget.position : null}
            dragging={dragRowId === row.id} aux={resolveTier(row) === 'aux'} dragDisabled={dragDisabled} dragDisabledTitle={dragDisabledTitle}
            highlighted={!!row.serverRowId && row.serverRowId === highlightedExerciseId}
            flashing={!!row.serverRowId && row.serverRowId === flashingExerciseId} videoHighlighted={highlightedVideo?.rowId === row.id}
            badgeLabel={badge?.label} badgeTone={badge?.tone} emptyChoice={editingWeights?.get(row.id)}
            actuals={actualsForRow?.(row) ?? null} e1rm={e1rmForRow?.(row)}
            marker={videoMarker?.(row)} video={group && firstGroupVideo(group)} videoCount={group?.total ?? 0}
            pending={group?.pending ?? 0} onOpenVideo={onOpenVideo} events={rowEvents} />
        }
        const addRowEntry = (tier: 'main' | 'aux') => (
          <div className="popitem" data-add-tier={tier} onClick={(e) => { e.stopPropagation(); onAddRow(tier) }}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderTop: '1px dashed var(--bd)', color: 'var(--mut)', cursor: 'pointer', fontSize: 11 }}>
            <span style={{ color: 'var(--ink)', fontWeight: 700 }}>＋</span> {S.editor.addAction}
          </div>
        )
        const addWeekBandRowEntry = (tier: 'main' | 'aux') => !readOnly && (
          <button type="button" className="week-band-section-add" data-add-tier={tier}
            onClick={(event) => { event.stopPropagation(); if (blockView) pendingAdd.current = new Set(day.rows.map(row => row.id)); onAddRow(tier) }}>
            <span aria-hidden="true">＋</span> {tier === 'main' ? S.editor.mainOrVariation : S.common.accessoryItem}
          </button>
        )
        if (weekBand) {
          const mainRows = displayRows.filter((row) => resolveTier(row) === 'main')
          const auxRows = displayRows.filter((row) => resolveTier(row) === 'aux')
          const mainSummary = summarizeDaySection(mainRows)
          const auxSummary = summarizeDaySection(auxRows)
          let rowNumber = 0
          const renderRows = (rows: ExerciseRow[]) => rows.map((row) => {
            rowNumber += 1
            return renderRow(row, rowNumber)
          })
          return (
            <>
              {(mainRows.length > 0 || !readOnly) && <TierHeader label={S.editor.mainAndVariations} accent width={total} summary={mainSummary} />}
              {renderRows(mainRows)}
              {addWeekBandRowEntry('main')}
              {(auxRows.length > 0 || !readOnly) && <TierHeader label={S.common.accessoryItem} width={total} summary={auxSummary} />}
              {renderRows(auxRows)}
              {addWeekBandRowEntry('aux')}
            </>
          )
        }
        if (!rowTier) {
          return (
            <>
              {displayRows.map((row) => renderRow(row))}
              {selected && addRowEntry('aux')}
            </>
          )
        }
        const mainRows = displayRows.filter((r) => rowTier(r) === 'main')
        const auxRows = displayRows.filter((r) => rowTier(r) === 'aux')
        const mainSummary = summarizeDaySection(mainRows)
        const auxSummary = summarizeDaySection(auxRows)
        return (
          <>
            {(mainRows.length > 0 || selected) && <TierHeader label={S.editor.mainAndVariations} accent width={total} summary={mainSummary} />}
            {mainRows.map((row) => renderRow(row))}
            {selected && addRowEntry('main')}
            {(auxRows.length > 0 || selected) && <TierHeader label={S.common.accessoryItem} width={total} summary={auxSummary} />}
            {auxRows.map((row) => renderRow(row))}
            {selected && addRowEntry('aux')}
          </>
        )
        })()}

        {studentAdded?.map(({ exerciseId, sets }, index) => (
          <div key={exerciseId} className={`student-added-row${highlightedVideo?.dayId === day.serverDayId && highlightedVideo?.addedExerciseId === exerciseId ? ' video-highlight' : ''}`} data-student-added={exerciseId}
            onMouseDown={stop} onClick={stop}>
            {blockView ? <>
              <span className="week-band-index" data-c="index">{displayRows.length + index + 1}</span>
              <div className="exercise-fields">
                <div className="student-added-name" data-c="name"><span>{exerciseName?.(exerciseId) ?? exerciseId}</span>
                  <small className="actual-tag">{S.editor.addedByAthlete}</small>{addedVideoMarker?.(exerciseId)}</div>
                <div className="set-rep-fields"><span data-c="sets">–</span> × <span data-c="reps">–</span></div>
              </div>
              <SetTable actuals={sets} />
            </> : <>
            {weekBand && <div className="gcell week-band-frozen week-band-index" data-c="index" style={{ width: 28 }} />}
            <div className={`gcell student-added-name${weekBand ? ' week-band-frozen' : ''}`} data-c="name" style={{ width: colW.name }}>
              <span>{exerciseName?.(exerciseId) ?? exerciseId}</span>
              <small className="actual-tag">{S.editor.addedByAthlete}</small>{addedVideoMarker?.(exerciseId)}
            </div>
            <div className="gcell numeric-cell" data-c="sets" style={{ width: colW.sets }}>–</div>
            <div className="gcell numeric-cell" data-c="reps" style={{ width: colW.reps }}>–</div>
            <div className="gcell" data-c="int" style={{ width: colW.int }}><ActualLine kind="intensity" actuals={sets} /></div>
            <div className="gcell" data-c="weight" style={{ width: colW.weight }}><ActualLine kind="weight" actuals={sets} /></div>
            <div className="gcell" data-c="note" style={{ width: colW.note }} />
            </>}
          </div>
        ))}

        {skipView?.panel && <div className="edit-skip">{skipView.panel}</div>}
        {!blockView && dividers.map((d) => (
          <div key={d.col} className="coldiv" style={{ left: d.left }}
            onMouseDown={(e) => onResizeStart(d.col, e)} onClick={(e) => e.stopPropagation()} />
        ))}
      </div>
    </div>
  )
}

type RowEvents = Pick<Props, 'onSelectRow' | 'onSelectCell' | 'onEditRow' | 'onNameFocus' | 'onNameChange'
  | 'onNameKeyDown' | 'onNameCompositionStart' | 'onNameCompositionEnd' | 'onNameBlur' | 'onSetsDraftChange'
  | 'onWeightChoice' | 'onDeleteRow' | 'onConfirmImport'> & {
  startRowDrag: (event: React.MouseEvent, id: string) => void
  suppressRowClick: React.MutableRefObject<boolean>
}

interface EditorRowProps {
  missingTop: boolean
  templateMode?: boolean
  row: ExerciseRow; rowNumber?: number; dow: number; weekNumber: number; weekBand: boolean; blockView: boolean
  colW: ColWidths; readOnly: boolean; highlightedSetIndex?: number; isSelectedRow: boolean; cellSelection: PlanCellSelection | null
  dropPosition: 'before' | 'after' | null; dragging: boolean; aux: boolean; dragDisabled: boolean; dragDisabledTitle: string
  highlighted: boolean; flashing: boolean; videoHighlighted: boolean; badgeLabel?: string; badgeTone?: WeekBandBadge['tone']
  emptyChoice?: EmptyWeightChoice; actuals: ActualSet[] | null; e1rm?: number | null
  marker?: React.ReactNode; video?: StudentVideo; videoCount: number; pending: number; onOpenVideo?: Props['onOpenVideo']
  events: React.MutableRefObject<RowEvents>
}

const EditorExerciseRow = memo(function EditorExerciseRow({
  missingTop, templateMode, row, rowNumber, dow, weekNumber, weekBand, blockView, colW, readOnly, highlightedSetIndex, isSelectedRow,
  cellSelection, dropPosition, dragging, aux, dragDisabled, dragDisabledTitle, highlighted, flashing,
  videoHighlighted, badgeLabel, badgeTone, emptyChoice, actuals, e1rm, marker, video, videoCount,
  pending, onOpenVideo, events
}: EditorRowProps) {
  const RowGroup = blockView ? 'div' : Fragment
  const DeleteControl = blockView ? 'button' : 'span'
  const rowSelectionModifiers = (event: React.MouseEvent) => ({
    toggle: event.metaKey || event.ctrlKey,
    range: event.shiftKey,
  })

  const edit = (update: (row: ExerciseRow) => ExerciseRow) => events.current.onEditRow(row.id, update)
  const [choices, setChoices] = useState<EmptyWeightChoice[]>([])
  const locked = readOnly || row.hasLogs
  const parts = blockView ? prescriptionRows(row) : [row]
  const displayName = fmt.exerciseName({ name: row.name, name_en: row.nameEn, custom: row.custom })
  // Native size estimates Latin character widths when field-sizing is unavailable.
  const nameSize = Math.max(1, displayName.replace(/\p{Script=Han}/gu, 'xx').length)
  const grid = useContext(ReferenceContext)
  const missingTarget = grid && needsTarget(row, grid.locations)
  const addPicker = useReference({...row, reference:undefined}, parts.length,
    update => edit(current => editSegment(current, parts.length, update)))
  const opaque = hasOpaqueSetSettings(row)
  const sourceSets = row.opaqueSets
  let nextSet = 0
  const rowHandle = (
    <span className="rowdrag" title={dragDisabled ? dragDisabledTitle : S.editor.dragRowHint}
      onClick={event => {
        stop(event)
        if (event.detail === 0) events.current.onSelectRow?.(row.id, rowSelectionModifiers(event))
      }}
      style={{ cursor: dragDisabled ? 'not-allowed' : undefined, opacity: dragDisabled ? 0.45 : undefined }}>
      ⋮
    </span>
  )
  return (
    <div
          data-rowid={row.id} data-import-doubt={activeImportDoubts(row.importDoubts).length ? "true" : undefined}
      data-row-key={row.rowKey} data-missing-target={missingTarget || undefined}
      data-missing-top={missingTop || undefined}
      data-alert-set-index={highlightedSetIndex}
      data-card-locked={blockView && (readOnly || row.hasLogs) || undefined}
      data-locked={row.hasLogs ? 'true' : 'false'}
      data-drag-disabled={dragDisabled ? 'true' : 'false'}
      className={`exrow${highlighted ? ' exercise-note-highlight' : ''}${flashing ? ' exercise-note-flash' : ''}${videoHighlighted ? ' video-highlight' : ''}${aux ? ' aux' : ''}${row.hasLogs ? ' locked' : ''}${(actuals?.length ?? 0) > 0 ? ' has-actuals' : ''}${isSelectedRow ? ' row-sel' : ''}${dragging ? ' row-dragging' : ''}${dropPosition ? ` row-drop-${dropPosition}` : ''}`}
      onMouseDown={e => events.current.startRowDrag(e, row.id)}
      onClickCapture={e => { if (events.current.suppressRowClick.current) { e.stopPropagation(); e.preventDefault() } }}
      onMouseDownCapture={(e) => {
        if ((e.target as HTMLElement).closest('[data-video-marker], .tempo-panel')) return
        if (blockView && (e.target as HTMLElement).closest('input,select,textarea')) return
        if (e.button === 0) events.current.onSelectRow?.(row.id, rowSelectionModifiers(e))
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="exercise-row-main">
        {weekBand && (
          <div className="gcell week-band-frozen week-band-index" data-c="index" style={{ width: 28 }}>
            <span className="row-number">{rowNumber}</span>
            {blockView ? !dragDisabled && rowHandle : <span className="row-number-grip" aria-hidden="true">⋮</span>}
          </div>
        )}
        <RowGroup {...(blockView ? { className: 'prescriptions' } : {})}>
          {parts.map((part, segmentIndex) => {
            const offset = nextSet
            nextSet += part.boxes.length
            const last = segmentIndex === parts.length - 1
            // The table compares local positions. Keep sparse holes and put extra sets on the last table only.
            const logs = parts.length === 1 ? actuals : actuals?.filter(set =>
              set.set_index >= offset && (last || set.set_index < nextSet)
            ).map(set => ({ ...set, set_index: set.set_index - offset }))
            const row = parts.length === 1 ? part : { ...part,
              opaqueSets: sourceSets?.slice(offset, nextSet).map(set => ({ ...set, set_number: set.set_number - offset })),
            }
            const inputIssue = segmentInputIssue(row)
            const select = (field: PlanCellField, setIndex?: number) =>
              events.current.onSelectCell?.(row.id, field, setIndex, segmentIndex)
            const isCellSelected = (field: PlanCellField, setIndex?: number) => samePlanCell(cellSelection,
              { weekNumber, dow, rowId: row.id, field, setIndex, segmentIndex })
            const edit = (update: (part: ExerciseRow) => ExerciseRow) =>
              events.current.onEditRow(row.id, current => editSegment(current, segmentIndex, update))
            return <RowGroup key={segmentIndex} {...(blockView ? { className: 'prescription-part' } : {})}>
              <RowGroup {...(blockView ? { className: 'exercise-fields' } : {})}>
                {segmentIndex === 0 && <div
                  className={`gcell plan-cell${weekBand ? ' week-band-frozen' : ''}${isCellSelected('name') ? ' plan-cell-selected' : ''}`}
                  data-c="name"
                  data-plan-cell="name"
                  data-plan-cell-key={planCellKey({ weekNumber, dow: dow, rowId: row.id, segmentIndex, field: 'name' })}
                  style={{ width: colW.name }}
                >
                  {!blockView && rowHandle}
                  {badgeLabel && <span className={`week-band-badge ${badgeTone}`}>{badgeLabel}</span>}
                  <input
                    title={displayName} value={displayName} size={nameSize} placeholder={S.editor.exercisePlaceholder}
                    disabled={readOnly || row.hasLogs}
                    onMouseDown={stop}
                    onClick={(event) => { stop(event); events.current.onSelectCell?.(row.id, 'name') }}
                    onFocus={(e) => {
                      events.current.onSelectCell?.(row.id, 'name')
                      events.current.onNameFocus(row.id, row.name, e.currentTarget)
                    }}
                    onChange={(e) => events.current.onNameChange(row.id, e.target.value, e.currentTarget)}
                    onKeyDown={(e) => events.current.onNameKeyDown?.(row.id, e)}
                    onCompositionStart={() => events.current.onNameCompositionStart?.(row.id)}
                    onCompositionEnd={() => events.current.onNameCompositionEnd?.(row.id)}
                    onBlur={() => events.current.onNameBlur(row.id)}
                    style={{ ...baseInput, flex: blockView ? undefined : 1, minWidth: 0, color: 'var(--txt)', fontWeight: aux ? 500 : 'var(--day-name-weight, 500)' }}
                  />
                  <TempoField row={row} disabled={!!readOnly || row.hasLogs} />
                  {missingTop || missingTarget ? <span className="row-mark missing-top" title={missingTop ? S.editor.missingTopSet : undefined}>!</span>
                      : row.ku && <span className="row-mark bound">✓</span>}
                  {row.custom && <span className="row-mark custom">{S.editor.customMark}</span>}
                  {opaque && (
                    <span className="row-mark opaque-set" title={S.editor.opaqueSetSettingsHint}>≠</span>
                  )}
                  {row.hasLogs && (
                    <span className="row-mark locked" title={row.conflictMessage ?? S.editor.rowLocked}>{S.editor.lockedMark}</span>
                  )}
                  {highlightedSetIndex != null && <span className="overview-set-highlight overview-set-label">{S.workspace.overview.setNumber(highlightedSetIndex + 1)}</span>}
                  {video && onOpenVideo ? <VideoBadge first={video} total={videoCount} pending={pending} onOpen={onOpenVideo} /> : marker}
                  {row.conflictMessage && <span className="row-mark conflict" title={row.conflictMessage}>!</span>}
                </div>}

                <RowGroup {...(blockView ? { className: 'set-rep-fields' } : {})}>
                  {/* 组 — editable on aux rows too: a zero-set (note-driven) row can't publish, so
                      typing a count here is how the coach turns it into a real tracked exercise. */}
                  <div
                    className={`gcell numeric-cell plan-cell${isCellSelected('sets') ? ' plan-cell-selected' : ''}`}
                    data-c="sets"
                    data-plan-cell="sets"
                    data-plan-cell-key={planCellKey({ weekNumber, dow: dow, rowId: row.id, segmentIndex, field: 'sets' })}
                    style={{ width: colW.sets }}
                  >
                    <SetsInput count={row.boxes.length} disabled={readOnly || row.hasLogs} aux={row.aux}
                      onSelect={() => select('sets')}
                      onDraftChange={(draft) => !segmentIndex && events.current.onSetsDraftChange?.(row.id, draft)}
                      onCommit={(n) => edit((r) => resizeRowSets(r, n))} />
                    {blockView && <span>{S.common.sets}</span>}
                  </div>

                  {blockView && <span>×</span>}
                  <div
                    className={`gcell numeric-cell plan-cell${isCellSelected('reps') ? ' plan-cell-selected' : ''}`}
                    data-c="reps"
                    data-plan-cell="reps"
                    data-plan-cell-key={planCellKey({ weekNumber, dow: dow, rowId: row.id, segmentIndex, field: 'reps' })}
                    style={{ width: colW.reps, display: 'flex', alignItems: 'center', gap: 4 }}
                  >
                    <GuardedInput value={row.reps === STABLE_ZH.failureReps ? S.editor.failureReps : row.reps === '—' ? '' : row.reps} inputMode="text" placeholder="—"
                      className={inputIssue?.invalidReps ? 'guard-invalid' : undefined}
                      data-guard-field="reps" data-input-invalid={inputIssue?.invalidReps ? 'true' : undefined}
                      aria-invalid={inputIssue?.invalidReps || undefined}
                      title={inputIssue?.invalidReps ? INPUT_GUARD_REASONS.reps : undefined}
                      disabled={readOnly || row.hasLogs || row.reps === STABLE_ZH.failureReps}
                      filter={filterRepsInput}
                      onFocus={() => select('reps')}
                      onClick={(event) => { stop(event); select('reps') }}
                      onValue={(value) => {
                        edit((r) => ({ ...r, reps: value === '' ? '—' : value }))
                      }}
                      style={{ ...baseInput, width: '100%', minWidth: 0, textAlign: 'center', color: 'var(--txt)', fontFamily: 'var(--font-mono)', fontSize: 'var(--day-number-size, 11px)', fontWeight: 500 }} />
                    {blockView && <span>{S.common.reps}</span>}
                    <button type="button" className="reps-failure-toggle" aria-pressed={row.reps === STABLE_ZH.failureReps}
                      disabled={readOnly || row.hasLogs} onClick={event => {
                        stop(event); select('reps')
                        edit(r => ({ ...r, reps: r.reps === STABLE_ZH.failureReps ? '—' : STABLE_ZH.failureReps }))
                      }}>{S.editor.failureReps}</button>
                  </div>

                </RowGroup>
              </RowGroup>
              {blockView ? <SetTable segment={segmentIndex} templateMode={templateMode} row={row} edit={edit} newRow={emptyChoice === 'new' && !row.name && !row.exerciseId}
                emptyChoice={segmentIndex ? choices[segmentIndex] : emptyChoice}
                onWeightChoice={choice => {
                  if (!segmentIndex) events.current.onWeightChoice?.(row.id, choice)
                  else setChoices(prev => Object.assign([...prev], { [segmentIndex]: choice }))
                }}
                actuals={logs ?? []} showActuals={!!actuals?.length} e1rm={e1rm} readOnly={readOnly}
                setOffset={offset}
                highlightedSetIndex={highlightedSetIndex != null && highlightedSetIndex >= offset && (last || highlightedSetIndex < nextSet)
                  ? highlightedSetIndex - offset : undefined}
                selectCell={select}
                selectedCell={(field, index) => isCellSelected(field, index)}
                cellKey={(field, setIndex) => planCellKey({ weekNumber, dow: dow, rowId: row.id, segmentIndex, field, setIndex })}
              /> : <><EditableIntensity
                row={row}
                width={colW.int}
                edit={edit}
                selectedCell={(setIndex) => isCellSelected('intensity', setIndex)}
                selectCell={(setIndex) => events.current.onSelectCell?.(row.id, 'intensity', setIndex)}
                cellKey={(setIndex) => planCellKey({
                  weekNumber, dow: dow, rowId: row.id, segmentIndex, field: 'intensity', setIndex,
                })}
                readOnly={readOnly}
                highlightedSetIndex={highlightedSetIndex}
                actuals={actuals ?? null}
                e1rm={e1rm ?? null}
              />

              <EditableWeight
                row={row}
                width={colW.weight}
                edit={edit}
                selectedCell={(setIndex) => isCellSelected('weight', setIndex)}
                selectCell={(setIndex) => events.current.onSelectCell?.(row.id, 'weight', setIndex)}
                cellKey={(setIndex) => planCellKey({
                  weekNumber,
                  dow: dow,
                  rowId: row.id,
                  field: 'weight',
                  setIndex,
                })}
                readOnly={readOnly}
                highlightedSetIndex={highlightedSetIndex}
                actuals={actuals ?? null}
              />

              </>}
              {!!segmentIndex && !locked && <button type="button" className="delete-backoff" aria-label={S.editor.deleteBackoff}
                onClick={() => {
                  setChoices(prev => prev.filter((_, i) => i !== segmentIndex))
                  events.current.onEditRow(row.id, current => {
                    const remaining = current.backoffs?.filter((_, i) => i !== segmentIndex - 1)
                    return { ...current, backoffs: remaining?.length ? remaining : undefined }
                  })
                }}>✕</button>}
            </RowGroup>
          })}
          {blockView && !locked && <button type="button" className="add-backoff"
            onClick={event => {
              event.stopPropagation()
              const direct = nextSet === 1 && !!row.rowKey
              edit(current => ({ ...current, backoffs: [...(current.backoffs ?? []), {
                reps: '5', mode: 'kg', boxes: setBoxesLen([], 3), weightMode: 'uniform',
                intensity: { mode: 'pct', value: '', high: '' }, pctAnchor: 'top_set',
                reference: direct ? { rowKey:row.rowKey!, setNumber:1 } : null,
              }] }))
              addPicker.pick('intensity', direct)
            }}>{S.editor.addBackoff}</button>}
        </RowGroup>
        <div className="gcell note-cell" data-c="note" data-note={blockView ? row.note : undefined} style={{ width: colW.note }}>
          {templateMode ? null : blockView ? <textarea value={row.note} rows={2} onClick={stop} aria-label={S.editor.blockNote}
            placeholder={readOnly || row.hasLogs ? '' : S.editor.blockNote} disabled={readOnly || row.hasLogs}
            onChange={event => { const note = event.currentTarget.value; edit(current => ({ ...current, note })) }} />
            : <input value={row.note} inputMode="text" onClick={stop} placeholder=""
            disabled={readOnly || row.hasLogs}
            onChange={(e) => edit((r) => ({ ...r, note: e.target.value }))}
            style={{ ...baseInput, width: '100%', fontSize: 'var(--day-input-size, 10px)', color: 'var(--txt)', paddingRight: 14 }} />}
          {!row.hasLogs && (!blockView || !readOnly) && (
            <DeleteControl className="rowdel" title={S.editor.deleteRow}
              {...(blockView ? { type: 'button' as const, 'aria-label': S.editor.deleteRow } : {})}
              onClick={(e) => { e.stopPropagation(); events.current.onDeleteRow(row.id) }}>✕</DeleteControl>
          )}
        </div>
        {!!activeImportDoubts(row.importDoubts).length && <div className="gcell import-row-review" data-c="import-review" onClick={stop}>
          {activeImportDoubts(row.importDoubts).map(kind => <span key={kind} className="import-doubt-label" title={S.sheetImport.doubtHints[kind]}>{S.sheetImport.doubts[kind]}</span>)}
          {!templateMode && <button type="button" disabled={readOnly} onClick={() => events.current.onConfirmImport ? events.current.onConfirmImport(row.id) : edit(r => ({ ...r, importDoubts: undefined }))}>{S.sheetImport.confirm}</button>}
        </div>}
      </div>
    </div>
  )
})
