import { DaySkipContext } from '../../daySkips'
import { WarmupSummary } from './DayWarmups'
import { ReferenceContext, highlightReferences } from './ReferenceGrid'
import { needsTarget, type RowLocations } from '../references'
import { rowSetCount } from '../weeklySummary'
import { tempoDisplay, tempoText } from '../tempo'
import { shorthand } from '../prescriptionShorthand'
import { activeImportDoubts } from '../import/doubts'
import { formatActualReps } from '../actualReps'
import { actualShorthand, actualShorthandParts, actualToFailure } from '../actualShorthand'
import { actualWeightTone, filledSetPrescription, splitActualSets, type ActualSet, type StudentAddedExercise } from '../actuals'
import { Fragment, memo, useContext, useMemo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { blockFillTargets, projectBlockGrid, DAY_CARD_INSET, DAY_CARD_MAX_HEIGHT, DAY_CARD_WIDTH, byDayCardFit, isBlockOccupiedDay, dayCardLeft, blockEditColumns, buildBlockGrid, blockTargetDay, blockInsertDates, type DayProgress, type BlockLayout, type BlockAddress } from '../blockGridModel'
import { missingTopSet, isRestDay, type DayCol, type ExerciseRow, type Week } from '../types'
import { addDays, isoDate, recommendedDateForDay, DOW_LABELS, mdLabel } from '../mapping'
import { fmt, S } from '../../../i18n/strings'
import { marqueeSelection, type GridSelectionItem, orderRowsForDisplay, planDayKey, type PlanDayTarget } from '../selectionModel'
import './block-grid.css'
import { createPortal } from 'react-dom'
import { VideoBadge } from './VideoMarker'
import { ShiftBadge, type DaySkipView } from './DayColumn'
import { useEditorEvent } from '../useEditorEvent'
import type { StudentVideo } from '../../../api/types'
import { firstGroupVideo, type VideoGroup, type FeedbackEntry } from '../feedbackModel'
import { useVideoPlanScroll, type PlanPlayback } from '../useVideoPlanScroll'

export interface CrossCycleFill {
  preview: (source: DayCol, target: HTMLElement | null) => boolean
  commit: (source: DayCol, target: HTMLElement) => void
  cancel: () => void
}

export interface IncomingFill {
  day: DayCol; targets: BlockAddress[]; endWeek: number
}

interface Props {
  templateMode?: boolean
  weekControl?: (week: Week) => ReactNode
  templateRange?: readonly [number, number] | null
  templateDrop?: readonly [number, number] | null
  todayIntent?: { date: string; token: number } | null
  crossCycleFill?: CrossCycleFill
  incomingFill?: IncomingFill | null
  comparisonRows?: readonly number[]
  showDayMenu?: boolean
  showRestDays?: boolean
  playback?: PlanPlayback | null
  feedbackDayMarker?: (day: DayCol) => ReactNode
  highlightedDayId?: string | null
  centerDayToken?: number
  onHoverDay?: (id: string | null) => void
  layout: BlockLayout
  onLayout: (layout: BlockLayout) => void
  dayProgress?: ReadonlyMap<string, DayProgress>
  actualsForRow?: (row: ExerciseRow) => ActualSet[] | null
  studentAddedByDay?: Map<string, StudentAddedExercise[]>
  exerciseName?: (id: string) => string
  addedVideoMarker?: (dayId: string | null | undefined, exerciseId: string) => ReactNode
  videoGroups: ReadonlyMap<string, VideoGroup>
  onOpenVideo: (videoId: string) => void
  highlightedExerciseId?: string | null
  flashingExerciseId?: string | null
  highlightedVideo?: FeedbackEntry | null
  weeks: Week[]
  startDate: string | null
  weekdays: readonly number[]
  extraWeekdays: readonly number[]
  editing: PlanDayTarget | null
  selectedDays: ReadonlySet<string>
  selectedRows: ReadonlySet<string>
  readOnly: boolean
  rowTier: (row: ExerciseRow) => 'main' | 'aux'
  renderShiftAction?: (week: Week, day: DayCol) => ReactNode
  renderDay: (week: Week, day: DayCol, dx: number, dayNumber: number, skipView?: DaySkipView) => ReactNode
  onConfirmWeekImport?: (weekNumber: number) => void
  renderCapacity: (week: Week, previous?: Week) => ReactNode
  onOpen: (week: Week, day: DayCol, event: React.MouseEvent) => void
  onClose: () => void
  onSelectRow: (week: Week, day: DayCol, rowId: string, modifiers: { toggle: boolean; range: boolean }) => void
  onRowDragState: (state: 'allowed' | 'blocked' | 'cross-section' | null) => void
  onReorderRow: (weekNumber: number, dow: number, rowId: string, targetId: string, position: 'before' | 'after') => void
  cut?: GridSelectionItem[]
  selection: GridSelectionItem[]
  highlightDays?: boolean
  onSelectRectangle: (items: GridSelectionItem[]) => void
  onInsert: (weekNumber: number, date: string) => void
  onFill: (source: BlockAddress, endWeek: number) => void
  onWeekday: (dx: number, weekday: number) => void
  canCopyWeekToNext: (week: Week) => boolean
  onCopyWeekToNext: (wnum: number) => void
  onContext: (event: React.MouseEvent, week: Week, day: DayCol) => void
}

function daySkipView(day: DayCol, props: Props, skips: React.ContextType<typeof DaySkipContext>) {
  const id = day.serverDayId
  if (!id || !skips) return
  const skip = skips.byDay.get(id)
  if (!skip || skip.status === 'declined') return
  const progress = props.dayProgress?.get(id)
  if (day.completedAt || (progress && progress.kind !== 'untrained') || props.studentAddedByDay?.get(id)?.length
    || day.rows.some(row => row.hasLogs || props.actualsForRow?.(row)?.length)) return

  const copy = S.workspace.trainingAlerts
  const pending = skip.status === 'pending'
  const busy = skips.busy.has(id)
  return {
    status: skip.status,
    badge: pending
      ? <span className="day-progress skip-pending">{copy.pendingSkip}</span>
      : <span className="day-progress untrained">{copy.skipped}</span>,
    panel: pending && <>
      <div className="skip-reason"><b>{copy.reasonFrom(skips.studentName)}</b>{skip.reason}</div>
      {!props.readOnly && <div className="skip-actions"
        onMouseDown={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
        <button type="button" disabled={busy} onClick={() => skips.decide(id, 'decline')}>{copy.decline}</button>
        <button type="button" disabled={busy} onClick={() => skips.decide(id, 'approve')}>{copy.approve}</button>
      </div>}
    </>,
  }
}

const DayProgressBadge = memo(function DayProgressBadge({ progress }: { progress: DayProgress }) {
  const text = progress.kind === 'full' ? S.editor.blockFull : progress.kind === 'partial'
    ? S.editor.blockPartial(progress.count, progress.total) : S.editor.blockUntrained
  return <span className={`day-progress ${progress.kind}`}>{text}</span>
})

function wrapActualLoad(weight: string) {
  if (!weight.includes(S.editor.cardBodyweight)) return weight
  return weight.split('/').map((load, i, parts) => <Fragment key={i}>
    <span style={{ whiteSpace: 'nowrap' }}>{load}{i < parts.length - 1 && '/'}</span>
    {i < parts.length - 1 && <wbr />}
  </Fragment>)
}

function FilledShorthand({ row, sets }: { row: ExerciseRow; sets: ActualSet[] }) {
  const count = row.opaqueSets?.length ?? rowSetCount(row)
  const filled = (set: ActualSet) => set.filled_by && set.set_index < count
  const values = sets.map(set => {
    if (filled(set)) return filledSetPrescription(row, set)
    return { load: actualShorthandParts(row, [set]).weight ?? '—', reps: formatActualReps(set, actualToFailure(row, set)),
      effort: set.rpe == null ? '—' : `@${Number(set.rpe)}` }
  })
  const compact = (parts: string[]) => new Set(parts).size === 1 ? parts[0] : parts.join('/')
  const effort = compact(values.map(value => value.effort))
  return <>{sets.length}×{compact(values.map(value => value.reps))}{effort !== '—' && ` ${effort}`} · {sets.map((set, i) =>
    <Fragment key={set.set_index}>{i > 0 && '/'}{filled(set)
      ? <span className="system-filled" title={S.editor.systemFilled}>{values[i].load}</span>
      : <span className={set.completed && actualWeightTone(row, set.set_index, set) === 'off' ? 'actual-weight-off' : undefined}>{values[i].load}</span>}
    </Fragment>)}</>
}

export function CopyToNextWeekIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9.5 2H3a1 1 0 0 0-1 1v6.5" />
    <rect x="5" y="5" width="9" height="9" rx="1.5" />
    <path d="M9.5 7v5m-2-2 2 2 2-2" />
  </svg>
}

function CopyWeekButton({ onCopy }: { onCopy: () => void }) {
  const [hovered, setHovered] = useState(false)
  return <div className="block-copy-week">
    <button type="button" aria-label={S.editor.copyToNextWeek} onClick={onCopy}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}><CopyToNextWeekIcon /></button>
    {hovered && <span role="tooltip">{S.editor.copyToNextWeek}</span>}
  </div>
}

interface BrickProps {
  row: ExerciseRow
  weekNumber: number
  day: DayCol
  actuals: ActualSet[] | null
  readOnly: boolean
  dragLocked: boolean
  cut: boolean
  target: boolean
  selected: boolean
  aux: boolean
  sectionStart: boolean
  highlighted: boolean
  flashing: boolean
  videoHighlighted: boolean
  dragging: boolean
  drop?: 'before' | 'after'
  video?: StudentVideo
  videoCount: number
  pending: number
  onOpenVideo: Props['onOpenVideo']
  onSelectRow: (weekNumber: number, day: DayCol, rowId: string, modifiers: { toggle: boolean; range: boolean }) => void
  onDrag: (event: React.MouseEvent, weekNumber: number, day: DayCol, row: ExerciseRow) => void
}

const BlockBrick = memo(function BlockBrick(props: BrickProps) {
  const {row} = props
  return row.reference !== undefined || row.pctLift === null
    || row.backoffs?.some(s => s.reference !== undefined || s.pctLift === null)
    ? <LinkedBrick {...props} /> : <BrickContent {...props} />
})

function LinkedBrick(props: BrickProps) {
  const grid = useContext(ReferenceContext)
  return <BrickContent {...props} locations={grid?.locations}/>
}

function BrickContent({ locations, row, weekNumber, day, actuals, readOnly, dragLocked,
  cut, target, selected, aux, sectionStart, highlighted, flashing, videoHighlighted, dragging, drop, video, videoCount,
  pending, onOpenVideo, onSelectRow, onDrag }: BrickProps & {locations?: RowLocations}) {
  const name = fmt.exerciseName({ name: row.name, name_en: row.nameEn, custom: row.custom }) || S.common.unnamed
  const missingTop = missingTopSet(day, row)
  const missingTarget = locations && needsTarget(row, locations)
  const keys = [row, ...row.backoffs ?? []].map(s => s.reference?.rowKey)
  // Without sets the note is all there is to read. Only the editor shows what is still missing.
  const prescription = useMemo(() => readOnly && !row.boxes.length && row.note || shorthand(row, locations), [readOnly, row, locations])
  const actual = !!actuals?.length
  // null means logs are unavailable. An empty list confirms every log was cancelled.
  const showCheck = row.hasLogs && actuals?.length !== 0
  const recorded = useMemo(() => {
    if (!actuals?.length) return null
    const { prescribed } = splitActualSets(actuals, row.opaqueSets?.length ?? rowSetCount(row))
    return {
      summary: actualShorthand(row, actuals),
      parts: actualShorthandParts(row, actuals),
      filled: prescribed.some(set => set.filled_by),
      weightOff: prescribed.some(set => set.completed && actualWeightTone(row, set.set_index, set) === 'off'),
    }
  }, [row, actuals])
  const detail = row.tempo && tempoText(row.tempo)
  const hint = [dragLocked ? S.editor.dayLockedForDrag : '', actual ? S.block.prescription(prescription) : ''].filter(Boolean).join(' · ')
  const summary = actual && recorded ? recorded.summary : prescription
  // On unlogged rows the overview toggle changes only the outer text color.
  // Reuse the prescription subtree, including its single interactive video badge.
  const labelAndSummary = useMemo(() => <>
    <span className={row.tempo && 'tempo-name'}>{(missingTop || missingTarget) && <b className="missing-top" title={missingTop ? S.editor.missingTopSet : undefined}>!</b>}{row.tempo
      ? <><span>{name}</span><small>{tempoDisplay(row.tempo)}</small></> : name}</span><div className="block-brick-summary">
      <code>{actual && recorded ? recorded.filled ? <FilledShorthand row={row} sets={actuals} />
        : <>{recorded.parts.setsAndEffort}{recorded.parts.weight != null && <> · <span className={recorded.weightOff ? 'actual-weight-off' : undefined}>{wrapActualLoad(recorded.parts.weight)}</span></>}</>
        : summary}</code>
      <span className="block-brick-status">{showCheck && <span>✓</span>}
        {video && <VideoBadge first={video} total={videoCount} pending={pending} onOpen={onOpenVideo} />}
      </span>
    </div>
  </>, [missingTop, missingTarget, name, actual, recorded, actuals, row, summary, showCheck, video, videoCount, pending, onOpenVideo])
  return <div className={`block-brick${row.backoffs?.length && !actual ? ' multi-prescription' : ''}${highlighted ? ' exercise-note-highlight' : ''}${flashing ? ' exercise-note-flash' : ''}${dragging ? ' brick-dragging' : ''}${drop ? ` brick-drop-${drop}` : ''}${actual ? ' actual-display' : ''}${videoHighlighted ? ' video-highlight' : ''}${cut ? ' cut ants' : target ? ' paste-target' : selected ? ' row-sel' : ''}${aux ? ' aux' : ''}${sectionStart ? ' section-start' : ''}`}
    data-drag-disabled={readOnly || dragLocked} onMouseDown={event => onDrag(event, weekNumber, day, row)}
    data-has-reference={!actual && keys.some(Boolean) || undefined}
    data-row-key={row.rowKey} data-missing-target={missingTarget || undefined}
    onMouseEnter={event => highlightReferences(event.currentTarget, keys, true)}
    onMouseLeave={event => highlightReferences(event.currentTarget, keys, false)}
    data-rowid={row.id} data-import-doubt={activeImportDoubts(row.importDoubts).length ? 'true' : undefined}
    data-locked={row.hasLogs} role="button" tabIndex={0} title={[hint || `${name} ${summary}${showCheck ? ' ✓' : ''}`, detail].filter(Boolean).join(' · ')}
    data-hint={hint ? [hint,detail].filter(Boolean).join(' · ') : undefined}
    onDragStart={event => event.preventDefault()}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); event.currentTarget.click() } }}
    onClick={event => { event.stopPropagation(); onSelectRow(weekNumber, day, row.id, { toggle: event.metaKey || event.ctrlKey, range: event.shiftKey }) }}>
    {labelAndSummary}
  </div>
}

type DayBrickProps = Pick<Props, 'readOnly' | 'actualsForRow' | 'rowTier' | 'videoGroups' | 'highlightedExerciseId' | 'flashingExerciseId' | 'onOpenVideo'> & {
  weekNumber: number
  day: DayCol
  draggedId?: string
  drop?: { rowId: string; position: 'before' | 'after' } | null
  highlightedVideoRow?: string
  cutRows?: string[]
  targeting: boolean
  selectedRows?: ReadonlySet<string>
  selectBrick: BrickProps['onSelectRow']
  dragBrick: BrickProps['onDrag']
}

const DayBricks = memo(function DayBricks({ weekNumber, day, actualsForRow, rowTier, videoGroups, readOnly,
  highlightedExerciseId, flashingExerciseId, draggedId, drop, highlightedVideoRow, selectedRows, cutRows, targeting, onOpenVideo,
  selectBrick, dragBrick }: DayBrickProps) {
  const rows = useMemo(() => orderRowsForDisplay(day.rows, rowTier), [day.rows, rowTier])
  const dragLocked = useMemo(() => rows.some(row => row.hasLogs), [rows])
  return <>{rows.map((row, i) => {
    const group = videoGroups.get(row.id)
    return <BlockBrick key={row.id} row={row} weekNumber={weekNumber} day={day} readOnly={readOnly}
      actuals={actualsForRow?.(row) ?? null} dragLocked={dragLocked}
      highlighted={!!row.serverRowId && row.serverRowId === highlightedExerciseId}
      flashing={!!row.serverRowId && row.serverRowId === flashingExerciseId}
      dragging={draggedId === row.id} drop={drop?.rowId === row.id ? drop.position : undefined}
      cut={!!cutRows?.includes(row.id)} target={targeting && !!selectedRows?.has(row.id)}
      videoHighlighted={highlightedVideoRow === row.id} selected={!!selectedRows?.has(row.id)}
      aux={rowTier(row) === 'aux'} sectionStart={i > 0 && rowTier(rows[i - 1]) !== rowTier(row)}
      video={group && firstGroupVideo(group)} videoCount={group?.total ?? 0} pending={group?.pending ?? 0}
      onOpenVideo={onOpenVideo} onSelectRow={selectBrick} onDrag={dragBrick} />
  })}</>
})

const WeekLabel = memo(function WeekLabel({ week, previous, index, byDay, showCopy, startDate, readOnly,
  onFocusWeek, onCopy, onConfirm, renderCapacity, control, templateMode }: Pick<Props, 'readOnly' | 'startDate' | 'renderCapacity'> & {
  control?: ReactNode; templateMode?: boolean
  week: Week; previous?: Week; index: number; byDay: boolean; showCopy: boolean
  onFocusWeek: (num: number | null) => void; onCopy: (num: number) => void; onConfirm: (num: number) => void
}) {
  return <div className={`block-week-label${showCopy ? ' shows-copy' : ''}`} tabIndex={0}
    onFocus={() => onFocusWeek(week.num)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onFocusWeek(null) }}
    style={byDay ? { gridColumn: index + 2, gridRow: 1 } : undefined}>
    {control && !templateMode ? <label className="template-week-number">{control}<b>W{week.num}</b></label> : <b>W{week.num}</b>}
    {templateMode && control}<span>{startDate ? mdLabel(addDays(startDate, (week.num - 1) * 7)) : week.range.split(/[–—~]/)[0]}</span>
    {week.isCurrent && <mark>{byDay ? S.editor.blockCurrentWeek : S.editor.currentWeek}</mark>}
    {showCopy && <CopyWeekButton onCopy={() => onCopy(week.num)} />}
    {!!activeImportDoubts(week.importDoubts).length && !week.days.some(day => day.rows.length) && <div className="import-empty-week" data-import-week={week.num}>
      {activeImportDoubts(week.importDoubts).map(kind => <span key={kind} title={S.sheetImport.doubtHints[kind]}>{S.sheetImport.doubts[kind]}</span>)}
      <button disabled={readOnly} onClick={() => onConfirm(week.num)}>{S.sheetImport.confirm}</button>
    </div>}
    {!templateMode && <div className="block-capacity">{byDay && <span className="block-capacity-range">{startDate
      ? `${mdLabel(addDays(startDate, (week.num - 1) * 7))}–${mdLabel(addDays(startDate, week.num * 7 - 1))}` : week.range} · </span>}{renderCapacity(week, previous)}</div>}
  </div>
})

export function BlockGrid(props: Props) {
  const [hoveredWeek, setHoveredWeek] = useState<number | null>(null)
  const [focusedLabel, setFocusedLabel] = useState<number | null>(null)
  const grid = useMemo(() => buildBlockGrid(props.weeks, props.startDate, props.weekdays, props.extraWeekdays, props.showRestDays),
    [props.weeks, props.startDate, props.weekdays, props.extraWeekdays, props.showRestDays])
  // Feedback joins are rebuilt when the draft changes. Publish a new row-badge
  // index only when a displayed badge changes, including its playback target.
  const [selectBadges] = useState(() => {
    let previous: Props['videoGroups'] = new Map()
    return (groups: Props['videoGroups']) => {
      if (groups.size !== previous.size || [...groups].some(([id, group]) => {
        const old = previous.get(id)
        return !old || old.total !== group.total || old.pending !== group.pending || firstGroupVideo(old) !== firstGroupVideo(group)
      })) previous = groups
      return previous
    }
  })
  const videoGroups = useMemo(() => selectBadges(props.videoGroups), [selectBadges, props.videoGroups])
  const gapsByWeek = useMemo(() => grid.rows.map(({ week, cells }) => {
    if (props.readOnly || !props.startDate || week.days.filter(isBlockOccupiedDay).length === 7) return []
    const ordered = cells.filter(cell => cell.day).sort((a, b) => a.dayNumber! - b.dayNumber!)
    return Array.from({ length: ordered.length + 1 }, (_, i) => {
      const before = ordered[i - 1], after = ordered[i]
      return { before, after, dates: blockInsertDates(week, props.startDate!, before?.day?.dow ?? null, after?.day?.dow ?? null) }
    }).filter(gap => gap.dates.length > 0)
  }), [grid, props.startDate, props.readOnly])
  const skips = useContext(DaySkipContext)
  const byDay = props.layout === 'by-day'
  const view = useMemo(() => projectBlockGrid(grid, props.layout), [grid, props.layout])
  const alignedRow = (dx: number) => {
    const weekday = grid.columns[dx].weekday
    const occurrence = grid.columns.slice(0, dx).filter(column => column.weekday === weekday).length
    return props.comparisonRows ? props.comparisonRows.indexOf(weekday) + occurrence : dx
  }
  const positions = new Map(view.rows.flatMap((cells, row) => cells.map((cell, column) => [`${cell.weekNumber}:${cell.dx}`, { row: byDay ? alignedRow(row) : row, column }] as const)))
  const editingCell = grid.rows.flatMap(row => row.cells).find(cell => cell.weekNumber === props.editing?.wnum
    && (cell.day ?? ((props.showRestDays || grid.columns[cell.dx].patternIndex !== null) ? blockTargetDay(grid, cell, props.startDate) : null))?.dow === props.editing?.dow)
  const editingPosition = editingCell ? positions.get(`${editingCell.weekNumber}:${editingCell.dx}`) : undefined
  const [columnWidth, setColumnWidth] = useState(205)
  const [cardWidth, setCardWidth] = useState(DAY_CARD_WIDTH)
  const [trackWidth, setTrackWidth] = useState(205)
  const editColumns = byDay && editingPosition
    ? blockEditColumns(editingPosition.column, view.columnHeaders.length, cardWidth, trackWidth) : null
  const totalColumns = view.columnHeaders.length + (editColumns?.extra ?? 0)
  const [hiddenWeeks, setHiddenWeeks] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!props.todayIntent) return
    const frame = requestAnimationFrame(() => {
      const selector = `[data-calendar-date="${props.todayIntent!.date}"]`
      const cell = ref.current?.querySelector<HTMLElement>(selector + '[data-block-day-id]') ?? ref.current?.querySelector<HTMLElement>(selector)
      if (!cell) return
      cell.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'smooth' })
      cell.classList.remove('today-flash')
      void cell.offsetWidth
      cell.classList.add('today-flash')
    })
    return () => cancelAnimationFrame(frame)
  }, [props.todayIntent])
  useVideoPlanScroll(ref, props.playback, totalColumns, byDay ? 84 + totalColumns * (columnWidth + 10) : undefined)
  const cleanup = useRef<(() => void) | null>(null)
  const suppressClick = useRef(false)
  const [brickDrag, setBrickDrag] = useState<{
    row: ExerciseRow; left: number; top: number; width: number
    drop: { rowId: string; position: 'before' | 'after' } | null
  } | null>(null)
  const [fill, setFill] = useState<{ source: BlockAddress; endWeek: number } | null>(null)
  const crossCycleFill = useRef(props.crossCycleFill)
  crossCycleFill.current = props.crossCycleFill
  const fillTargets = fill ? blockFillTargets(grid, fill.source, fill.endWeek) : []
  const [rectangle, setRectangle] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const [insertMenu, setInsertMenu] = useState<string | null>(null)
  const [columnEditor, setColumnEditor] = useState<number | null>(null)
  useEffect(() => () => cleanup.current?.(), [])
  const editingWeek = editingCell?.weekNumber
  const editingDx = editingCell?.dx
  const previousWeek = editingPosition && editingPosition.column > 0
    ? props.weeks[editingPosition.column - 1]?.num : undefined
  useLayoutEffect(() => {
    if (!byDay) return
    const scroller = ref.current?.closest<HTMLElement>('.scroller')
    if (!scroller) return
    const header = ref.current?.querySelector<HTMLElement>('.block-week-label')
    const cell = ref.current?.querySelector<HTMLElement>('.block-cell.is-editing')
    const previous = previousWeek === undefined ? null : ref.current?.querySelector<HTMLElement>(
      `[data-block-week="${previousWeek}"][data-dx="${editingDx}"]`)
    const measure = () => {
      if (!scroller.clientWidth) return
      if (!props.comparisonRows) {
        const visible = Math.max(1, Math.min(4, props.weeks.length))
        const nextColumnWidth = Math.max(205, (scroller.clientWidth - 84 - visible * 10) / visible)
        if (nextColumnWidth !== columnWidth) {
          setColumnWidth(nextColumnWidth)
          return // Measure the anchor after the new week tracks have been laid out.
        }
      }
      setTrackWidth(header?.getBoundingClientRect().width || columnWidth)
      if (!cell) return
      const left = scroller.getBoundingClientRect().left + scroller.clientLeft
      const right = left + scroller.clientWidth
      const anchor = previous?.getBoundingClientRect()
      const { width, scrollBy } = byDayCardFit({
        cardLeft: cell.getBoundingClientRect().left,
        previousLeft: anchor && anchor.width > 0 ? anchor.left : undefined,
        viewportLeft: left,
        viewportRight: right,
        scrollLeft: scroller.scrollLeft,
        maxScrollLeft: scroller.scrollWidth - scroller.clientWidth,
      })
      setCardWidth(width)
      scroller.scrollLeft += scrollBy
    }
    const onScroll = () => setHiddenWeeks(Math.min(props.weeks.length, Math.floor(scroller.scrollLeft / (columnWidth + 10))))
    measure(); onScroll()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(scroller)
    if (header) observer?.observe(header)
    scroller.addEventListener('scroll', onScroll)
    return () => { observer?.disconnect(); scroller.removeEventListener('scroll', onScroll) }
  }, [byDay, props.weeks.length, columnWidth, props.comparisonRows, editingWeek, editingDx, previousWeek])
  // Remember natural row heights while collapsed, including late font/data changes.
  const weekCount = props.weeks.length
  useLayoutEffect(() => {
    if (byDay || !ref.current || typeof ResizeObserver === 'undefined') return
    const weeks = ref.current.querySelectorAll<HTMLElement>('.block-week')
    const record = (bands: HTMLElement[]) => {
      // Read the whole batch before changing inherited styles. Alternating reads
      // and writes forces a layout per week when returning from by-day.
      const measurements = bands.filter(week => !week.querySelector('.is-editing'))
        .map(week => ({ week, height: week.getBoundingClientRect().height }))
      for (const { week, height } of measurements) {
        if (height && week.style.getPropertyValue('--collapsed-height') !== `${height}px`) {
          week.style.setProperty('--collapsed-height', `${height}px`)
        }
      }
    }
    const observer = new ResizeObserver(entries => record(entries.map(entry => entry.target as HTMLElement)))
    record([...weeks])
    weeks.forEach(week => observer.observe(week))
    return () => observer.disconnect()
  }, [byDay, weekCount])

  useLayoutEffect(() => {
    if (byDay || !props.editing) return
    const cell = ref.current?.querySelector<HTMLElement>('.block-cell.is-editing')
    const week = cell?.closest<HTMLElement>('.block-week')
    const scroller = week?.closest<HTMLElement>('.scroller')
    const anchor = ref.current?.querySelectorAll('.block-column')[Number(cell?.dataset.dx)]
    if (!cell || !week || !scroller || !anchor) return
    const align = () => {
      if (!scroller.clientWidth) return
      const left = scroller.getBoundingClientRect().left + scroller.clientLeft
      const width = Math.min(DAY_CARD_WIDTH, scroller.clientWidth - DAY_CARD_INSET * 2)
      const x = dayCardLeft(anchor.getBoundingClientRect(), { left, right: left + scroller.clientWidth }, width)
      cell.style.setProperty('--editor-left', `${x - week.getBoundingClientRect().left}px`)
      cell.style.setProperty('--editor-width', `${width}px`)
      cell.style.setProperty('--editor-height', `${Math.min(DAY_CARD_MAX_HEIGHT, scroller.clientHeight - DAY_CARD_INSET * 2)}px`)
    }
    align()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(align) : null
    observer?.observe(scroller)
    observer?.observe(week)
    observer?.observe(anchor)
    return () => observer?.disconnect()
  }, [byDay, props.editing?.wnum, props.editing?.dow, editingCell?.dx])
  useEffect(() => { cleanup.current?.(); setInsertMenu(null); setColumnEditor(null) }, [props.layout])
  useEffect(() => {
    if (!props.editing) return
    const cell = ref.current?.querySelector<HTMLElement>('.block-cell.is-editing')
    const scroller = byDay ? cell?.closest<HTMLElement>('.scroller') : null
    const scrollLeft = scroller?.scrollLeft
    cell?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    // By day, keep the horizontal position measured for the card and previous week.
    if (scroller && scrollLeft !== undefined) scroller.scrollLeft = scrollLeft
  }, [props.editing?.wnum, props.editing?.dow, byDay])

  useEffect(() => {
    if (props.playback) return
    const entry = props.highlightedVideo
    if (!entry?.inPlan) return
    const target = entry.rowId ? [...(ref.current?.querySelectorAll<HTMLElement>('[data-rowid]') ?? [])].find(el => el.dataset.rowid === entry.rowId)
      : [...(ref.current?.querySelectorAll<HTMLElement>('[data-block-day-id]') ?? [])].find(el => el.dataset.blockDayId === entry.dayId)
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [props.highlightedVideo])

  useEffect(() => {
    if (!props.highlightedDayId) return
    const scroll = (block: 'center' | 'nearest') => {
      const target = [...(ref.current?.querySelectorAll<HTMLElement>('[data-block-day-id]') ?? [])].find(el => el.dataset.blockDayId === props.highlightedDayId)
      target?.scrollIntoView?.({ block, inline: 'nearest' })
    }
    if (props.centerDayToken == null) {
      if (!props.playback) scroll('nearest')
      return
    }
    // Wait for the edit card to close and the target cell to include its decision buttons.
    const frame = requestAnimationFrame(() => scroll('center'))
    return () => cancelAnimationFrame(frame)
  }, [props.highlightedDayId, props.centerDayToken])
  const startFill = (event: React.MouseEvent, source: BlockAddress) => {
    if (event.button !== 0 || (props.readOnly && !props.crossCycleFill)) return
    event.preventDefault(); event.stopPropagation()
    // Expose the later weeks before hit-testing a horizontal fill gesture.
    if (byDay) props.onClose()
    const sourceDay = blockTargetDay(grid, source, props.startDate)
    let end = source.weekNumber
    let crossTarget: HTMLElement | null = null
    const move = (e: MouseEvent) => {
      const target = document.elementFromPoint?.(e.clientX, e.clientY)?.closest<HTMLElement>('[data-block-week]')
      crossTarget = sourceDay && crossCycleFill.current?.preview(sourceDay, target ?? null) ? target! : null
      end = !props.readOnly && target && ref.current?.contains(target) ? Math.max(source.weekNumber, Number(target.dataset.blockWeek)) : source.weekNumber
      setFill({ source, endWeek: end })
    }
    const finish = () => {
      cleanup.current?.()
      suppressClick.current = true
      window.setTimeout(() => { suppressClick.current = false }, 0)
      if (crossTarget && sourceDay) crossCycleFill.current?.commit(sourceDay, crossTarget)
      else if (end > source.weekNumber) props.onFill(source, end)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel() } }
    const cancel = () => { setFill(null); crossCycleFill.current?.cancel(); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', finish); window.removeEventListener('blur', cancel); window.removeEventListener('keydown', onKey, true); cleanup.current = null }
    cleanup.current?.(); cleanup.current = cancel
    setFill({ source, endWeek: end })
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', finish); window.addEventListener('blur', cancel); window.addEventListener('keydown', onKey, true)
  }

  const startBrickDrag = (event: React.MouseEvent, week: Week, day: DayCol, row: ExerciseRow) => {
    if (event.button !== 0 || props.readOnly || day.rows.some(r => r.hasLogs)
      || (event.target as HTMLElement).closest('button,input,select,a,[data-video-marker]')) return
    event.stopPropagation()
    event.preventDefault()
    cleanup.current?.()
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = event.clientX, y = event.clientY
    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect
    let moved = false
    let drop: { rowId: string; position: 'before' | 'after' } | null = null
    const update = (e: MouseEvent) => {
      const target = document.elementsFromPoint(e.clientX, e.clientY)
        .map(el => el.closest<HTMLElement>('.block-brick'))
        .find(el => el != null)
      const cell = target?.closest<HTMLElement>('[data-block-week]')
      const targetRow = day.rows.find(r => r.id === target?.dataset.rowid)
      const sameDay = !!cell && !!ref.current?.contains(cell) && Number(cell.dataset.blockWeek) === week.num && Number(cell.dataset.dow) === day.dow
      const crossSection = sameDay && !!targetRow && props.rowTier(targetRow) !== props.rowTier(row)
      drop = null
      if (target && sameDay && targetRow && targetRow.id !== row.id && !target.hasAttribute('data-student-added') && !crossSection) {
        const rect = target.getBoundingClientRect()
        drop = { rowId: targetRow.id, position: e.clientY < rect.top + rect.height / 2 ? 'before' : 'after' }
      }
      document.body.style.cursor = drop ? 'grabbing' : 'not-allowed'
      props.onRowDragState(crossSection ? 'cross-section' : drop ? 'allowed' : 'blocked')
      setBrickDrag({ row, width: bounds.width,
        left: bounds.left + e.clientX - x, top: bounds.top + e.clientY - y, drop })
    }
    const cancel = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', finish)
      window.removeEventListener('blur', cancel)
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousUserSelect
      setBrickDrag(null)
      props.onRowDragState(null)
      cleanup.current = null
      if (moved) window.setTimeout(() => { suppressClick.current = false }, 0)
    }
    const move = (e: MouseEvent) => {
      if (e.buttons === 0) { cancel(); return }
      if (!moved && Math.hypot(e.clientX - x, e.clientY - y) < 5) return
      e.preventDefault()
      if (!moved) {
        moved = true; suppressClick.current = true
        document.body.style.userSelect = 'none'
        props.onSelectRow(week, day, row.id, { toggle: false, range: false })
      }
      update(e)
    }
    const finish = (e: MouseEvent) => {
      if (moved) {
        update(e)
        if (drop) props.onReorderRow(week.num, day.dow, row.id, drop.rowId, drop.position)
      }
      cancel()
    }
    cleanup.current = cancel
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', finish)
    window.addEventListener('blur', cancel)
  }

  const copyWeek = useEditorEvent(props.onCopyWeekToNext)
  const confirmImport = useEditorEvent((num: number) => props.onConfirmWeekImport?.(num))
  const selectBrick = useEditorEvent<Parameters<BrickProps['onSelectRow']>, void>((num, day, id, modifiers) => {
    const week = props.weeks.find(item => item.num === num)
    if (week) props.onSelectRow(week, day, id, modifiers)
  })
  const dragBrick = useEditorEvent<Parameters<BrickProps['onDrag']>, void>((event, num, day, row) => {
    const week = props.weeks.find(item => item.num === num)
    if (week) startBrickDrag(event, week, day, row)
  })
  const startRectangle = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement
    if (event.button !== 0 || target.closest('input,textarea,select,button,.rowdrag,[data-student-added]')) return
    const origin = target.closest<HTMLElement>('[data-block-week]')
    const scroller = ref.current?.closest<HTMLElement>('.scroller')
    const canPan = !!props.playback && !!scroller && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey
      && !target.closest('.is-editing')
    const base = event.shiftKey || event.metaKey || event.ctrlKey ? props.selection : []
    const x = event.clientX, y = event.clientY
    const left = scroller?.scrollLeft ?? 0, top = scroller?.scrollTop ?? 0
    let moved = false, panning = false, frame = 0
    let clientX = x, clientY = y
    const draw = () => {
      const x0 = x + left - (scroller?.scrollLeft ?? 0), y0 = y + top - (scroller?.scrollTop ?? 0)
      const bounds = { left: Math.min(x0, clientX), top: Math.min(y0, clientY), right: Math.max(x0, clientX), bottom: Math.max(y0, clientY) }
      setRectangle({ left: bounds.left, top: bounds.top, width: bounds.right - bounds.left, height: bounds.bottom - bounds.top })
      const cells = origin?.classList.contains('is-editing') ? [origin] : [...(ref.current?.querySelectorAll<HTMLElement>('[data-block-week][data-dow]') ?? [])]
      props.onSelectRectangle(marqueeSelection(bounds, cells.flatMap(cell => {
        if (cell.style.visibility === 'hidden') return []
        const rect = cell.getBoundingClientRect()
        if (rect.right <= bounds.left || rect.left >= bounds.right || rect.bottom <= bounds.top || rect.top >= bounds.bottom) return []
        return [{ wnum: Number(cell.dataset.blockWeek), dow: Number(cell.dataset.dow), rect,
          bricks: [...cell.querySelectorAll<HTMLElement>('[data-rowid]')].map(el => ({ id: el.dataset.rowid!, rect: el.getBoundingClientRect() })) }]
      }), base))
    }
    const speed = (distance: number) => Math.ceil(Math.min(40, Math.max(0, 40 - distance)) / 2)
    const autoScroll = () => {
      frame = 0
      if (!scroller) return
      const edge = scroller.getBoundingClientRect()
      const beforeX = scroller.scrollLeft, beforeY = scroller.scrollTop
      scroller.scrollLeft += speed(edge.right - clientX) - speed(clientX - edge.left)
      scroller.scrollTop += speed(edge.bottom - clientY) - speed(clientY - edge.top)
      if (beforeX === scroller.scrollLeft && beforeY === scroller.scrollTop) return
      draw()
      frame = requestAnimationFrame(autoScroll)
    }
    const move = (e: MouseEvent) => {
      if (!moved && Math.hypot(e.clientX - x, e.clientY - y) < 5) return
      if (!moved) panning = canPan && Math.abs(e.clientX - x) > Math.abs(e.clientY - y)
      e.preventDefault(); moved = true; suppressClick.current = true
      clientX = e.clientX; clientY = e.clientY
      if (panning && scroller) {
        scroller.classList.add('panning')
        scroller.scrollLeft = left - (clientX - x)
        return
      }
      draw()
      if (!frame && scroller?.clientWidth) frame = requestAnimationFrame(autoScroll)
    }
    const finish = () => {
      if (moved && !panning) draw()
      cancel()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel() }
    const cancel = () => {
      if (frame) cancelAnimationFrame(frame)
      scroller?.classList.remove('panning')
      setRectangle(null)
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', finish)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', onKey, true)
      cleanup.current = null
      if (moved) window.setTimeout(() => { suppressClick.current = false }, 0)
    }
    cleanup.current?.(); cleanup.current = cancel
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', finish)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', onKey, true)
  }

  const startWeekday = props.startDate ? (addDays(props.startDate, 0).getDay() + 6) % 7 : 0
  return <div className="block-grid" data-multi-day={props.selectedDays.size > 1 || undefined} data-layout={props.layout} ref={ref} style={{ '--block-columns': totalColumns, ...(byDay ? { '--block-column-width': `${columnWidth}px`, width: `${84 + totalColumns * (columnWidth + 10)}px` } : {}) } as React.CSSProperties}
    onClick={event => {
      if (!(event.target as HTMLElement).closest('[data-block-week][data-dow],button,input,textarea,select,a,[role="button"]')) props.onSelectRectangle([])
    }}
    onMouseDown={startRectangle} onClickCapture={event => { if (suppressClick.current) { event.stopPropagation(); event.preventDefault() } }}>
    <div className="block-column-row"><div className="block-layout-switch">
      {byDay && hiddenWeeks > 0 && <span className="block-hidden-weeks">‹ W{props.weeks[hiddenWeeks - 1]?.num}</span>}
      {(['by-week', 'by-day'] as const).map(layout => <button key={layout} type="button" aria-pressed={props.layout === layout}
        aria-label={layout === 'by-week' ? S.editor.blockByWeek : S.editor.blockByDay}
        title={layout === 'by-week' ? S.editor.blockByWeek : S.editor.blockByDay} onMouseDown={event => event.preventDefault()} onClick={() => props.onLayout(layout)}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d={layout === 'by-week' ? 'M2 3h10M2 7h10M2 11h10' : 'M3 2v10M7 2v10M11 2v10'} />
        </svg>
      </button>)}
    </div>{grid.columns.map(column => {
      const label = DOW_LABELS[column.weekday]
      return <div className="block-column" key={column.dx} style={byDay ? { gridColumn: 1, gridRow: alignedRow(column.dx) + 2 } : undefined}>
        <button type="button" title={label} disabled={props.readOnly || !props.startDate} onClick={() => setColumnEditor(columnEditor === column.dx ? null : column.dx)}>
          <span>{label}</span>
        </button>

        {columnEditor === column.dx && <select autoFocus aria-label={S.editor.blockWeekday} value={column.weekday}
          onChange={event => { props.onWeekday(column.dx, Number(event.target.value)); setColumnEditor(null) }} onBlur={() => setColumnEditor(null)}>
          {Array.from({ length: 7 }, (_, weekday) => <option value={weekday} key={weekday}>{DOW_LABELS[weekday]}</option>)}
        </select>}
      </div>
    })}</div>
    {grid.rows.map(({ week, cells }, index) => {
      const editingDx = cells.findIndex(cell => (cell.day ?? ((props.showRestDays || grid.columns[cell.dx].patternIndex !== null) ? blockTargetDay(grid, cell, props.startDate) : null))?.dow === props.editing?.dow && week.num === props.editing?.wnum)
      const insertGaps = editingDx === -1 && !props.readOnly ? gapsByWeek[index] : []
      const showCopy = !props.templateMode && !props.weekControl && props.canCopyWeekToNext(week) && (hoveredWeek === week.num || focusedLabel === week.num)
      return <div key={week.num} className="block-week weekband" data-week-slot="" data-wnum={week.num} data-template-drop={props.templateDrop && week.num >= props.templateDrop[0] && week.num <= props.templateDrop[1] || undefined}
        onMouseEnter={() => setHoveredWeek(week.num)} onMouseLeave={() => setHoveredWeek(null)}>
        <WeekLabel control={props.weekControl?.(week)} templateMode={props.templateMode} week={week} previous={props.weeks[index - 1]} index={index} byDay={byDay}
          showCopy={showCopy} readOnly={props.readOnly} startDate={props.startDate} renderCapacity={props.renderCapacity}
          onFocusWeek={setFocusedLabel} onCopy={copyWeek} onConfirm={confirmImport} />
        {cells.map(cell => {
          const day = cell.day ?? ((props.showRestDays || grid.columns[cell.dx].patternIndex !== null) ? blockTargetDay(grid, cell, props.startDate) : null)
          // A shifted day can vacate its original calendar cell while retaining its storage slot.
          const calendarOffset = (grid.columns[cell.dx].weekday - startWeekday + 7) % 7
          const calendarDate = props.startDate && (day
            ? recommendedDateForDay(props.startDate, week.num, day)
            : isoDate(addDays(props.startDate, (week.num - 1) * 7 + calendarOffset)))
          const editing = editingDx === cell.dx || (!cell.day && props.editing?.wnum === week.num && props.editing?.dow === day?.dow)
          const position = positions.get(`${week.num}:${cell.dx}`)!
          const covered = !!editingPosition && !!editColumns && position.row === editingPosition.row
            && position.column >= editColumns.start && position.column < editColumns.end && !editing
          const focused = !!day && props.selectedDays.has(planDayKey({ wnum: week.num, dow: day.dow }))
          const incoming = props.incomingFill?.targets.some(target => target.weekNumber === week.num && target.dx === cell.dx) ? props.incomingFill : null
          const preview = incoming || (fill && fillTargets.some(target => target.weekNumber === week.num && target.dx === cell.dx))
          const resting = !!props.showRestDays && !!day && isRestDay(day)
          const rows = day && !resting ? day.rows : []
          const progress = day?.serverDayId && props.dayProgress?.get(day.serverDayId)
          const skip = day && !resting ? daySkipView(day, props, skips) : undefined
          const selectedCount = rows.filter(row => props.selectedRows.has(row.id)).length
          const cut = day && props.cut?.find(item => item.wnum === week.num && item.dow === day.dow)
          const selected = focused && (!selectedCount || (!props.highlightDays && !props.cut))
          const whole = selected && (props.highlightDays || props.selectedDays.size > 1)
          const fillRows = incoming ? incoming.day.rows : fill && preview ? grid.rows.find(row => row.week.num === fill.source.weekNumber)?.cells[cell.dx]?.day?.rows ?? [] : []
          const playing = props.playback?.entry.inPlan && !!day && ((!!props.playback.entry.dayId && props.playback.entry.dayId === day.serverDayId) || day.rows.some(row => row.id === props.playback?.entry.rowId))
          return <div key={cell.dx} className={`block-cell${playing ? ' video-day-selected' : ''}${day?.serverDayId && props.highlightedDayId === day.serverDayId ? ' day-feedback-highlight' : ''}${!day ? ' is-blank' : ''}${resting ? ' is-rest' : ''}${selected ? ' is-selected' : ''}${whole ? ' daysel' : ''}${cut && !cut.rowIds ? ' daycut ants' : ''}${editing ? ' is-editing' : ''}${preview ? ' fill-preview' : ''}`}
            onMouseEnter={() => props.onHoverDay?.(day?.serverDayId ?? null)} onMouseLeave={() => props.onHoverDay?.(null)}
            data-template-selected={rows.length > 0 && !!props.templateRange && week.num >= props.templateRange[0] && week.num <= props.templateRange[1] || undefined}
            data-skip={skip?.status} data-calendar-date={calendarDate}
            data-block-day-id={day?.serverDayId ?? undefined} data-block-week={week.num} data-dx={cell.dx} data-dow={day?.dow} tabIndex={day ? 0 : -1}
            aria-label={cell.dayNumber ? `W${week.num} D${cell.dayNumber}` : `W${week.num} ${DOW_LABELS[grid.columns[cell.dx].weekday]}`}
            style={{ gridColumn: editing ? (editColumns ? `${editColumns.start + 2} / ${editColumns.end + 2}` : '1 / -1') : position.column + 2,
              width: editing && byDay ? cardWidth : undefined,
              gridRow: byDay ? position.row + 2 : 1, visibility: covered ? 'hidden' : undefined }}
            onClick={event => { if (day) props.onOpen(week, day, event) }}
            onContextMenu={event => { if (day) props.onContext(event, week, day) }}
            onKeyDown={event => { if (day && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) { event.preventDefault(); const bounds = event.currentTarget.getBoundingClientRect(); props.onContext({ preventDefault() {}, clientX: bounds.left + 16, clientY: bounds.top + 24 } as React.MouseEvent, week, day); return }; if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.stopPropagation(); event.currentTarget.click() } }}>
            {editing && day ? props.renderDay(week, day, cell.dx, cell.dayNumber ?? cells.filter(c => (!props.templateMode || c.dayNumber) && c.day && c.day.dow < day.dow).length + 1, skip) : <>
              <div className="block-date">
                <span>{cell.dayNumber ? props.templateMode ? `D${cell.dayNumber}` : `D${cell.dayNumber} · ${day?.dateLabel}` : day?.dateLabel}</span>
                {day?.shiftBadge && <ShiftBadge day={day} compact />}
                {skip?.badge ?? (progress && <DayProgressBadge progress={progress} />)}
                {day && props.feedbackDayMarker?.(day)}
              </div>
              {day && props.renderShiftAction?.(week, day)}
              {(props.showRestDays || props.showDayMenu) && day && <button type="button" data-day-menu className="block-day-menu" aria-label={S.editor.dayMenu} onClick={event => { event.stopPropagation(); props.onContext(event, week, day) }}>···</button>}
              {resting && !props.templateMode && <div className="block-rest"><span aria-hidden="true">—</span><strong>{S.editor.restDay}</strong>{!!day?.rows.length && <small>{S.editor.retainedActions(day.rows.length)}</small>}</div>}
              {day && (!resting || props.templateMode) && rows.length === 0 && !props.readOnly && <span className="block-empty">
                <svg width="23" height="23" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <path d="M5 1v8M1 5h8" />
                </svg>
              </span>}
              {day && !resting && !props.templateMode && <WarmupSummary day={day} />}
              {day && !resting && <DayBricks weekNumber={week.num} day={day} readOnly={props.readOnly}
                actualsForRow={props.actualsForRow} rowTier={props.rowTier} videoGroups={videoGroups}
                highlightedExerciseId={props.highlightedExerciseId} flashingExerciseId={props.flashingExerciseId}
                draggedId={brickDrag?.row.id} drop={brickDrag?.drop} highlightedVideoRow={props.highlightedVideo?.rowId}
                cutRows={cut?.rowIds} targeting={!!props.cut}
                selectedRows={selectedCount ? props.selectedRows : undefined}
                onOpenVideo={props.onOpenVideo} selectBrick={selectBrick} dragBrick={dragBrick} />}
              {day?.serverDayId && props.studentAddedByDay?.get(day.serverDayId)?.map(added => <div key={added.exerciseId}
                className={`block-brick student-added-brick${props.highlightedVideo?.dayId === day.serverDayId && props.highlightedVideo?.addedExerciseId === added.exerciseId ? ' video-highlight' : ''}`}
                data-student-added={added.exerciseId} onMouseDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
                <span>{props.exerciseName?.(added.exerciseId) ?? added.exerciseId} <small>{S.block.added}</small></span><div className="block-brick-summary"><code>{actualShorthand(null, added.sets)}</code><span className="block-brick-status"><span>✓</span>{props.addedVideoMarker?.(day.serverDayId, added.exerciseId)}</span></div>
              </div>)}
              {skip?.panel}
            </>}
            {selected && !whole && !props.templateMode && (!props.readOnly || props.crossCycleFill) && <button type="button" className="block-fill-handle" aria-label={S.editor.blockFillHint} title={S.editor.blockFillHint}
              onMouseDown={event => startFill(event, cell)} onClick={event => event.stopPropagation()} />}
            {selectedCount > 1 && !props.highlightDays && <div className="block-selection-hint">{S.editor.blockRowsSelected(selectedCount)}</div>}
            {preview && <div className="block-fill-ghost" aria-hidden="true">{fillRows.map(row => <div key={row.id} className="block-brick">{fmt.exerciseName({ name: row.name, name_en: row.nameEn, custom: row.custom })}{row.tempo && tempoDisplay(row.tempo)} <code>{shorthand(row)}</code></div>)}<small>{S.editor.blockFillPreview(incoming ? 1 : fill!.source.weekNumber + 1, incoming?.endWeek ?? fill!.endWeek, cell.dx + 1, fillRows.length)}</small></div>}
          </div>
        })}
        {insertGaps.map(({ before, after, dates }) => {
          const id = `${week.num}:${before?.day?.dow ?? 'start'}`
          const edge = before ? before.dx + 3 : (after?.dx ?? 0) + 2
          return <div key={id} className="block-insert-gap" data-insert-week={week.num} data-insert-before={before?.day?.dow ?? 'start'}
            style={byDay ? { gridColumn: index + 2, gridRow: alignedRow(Math.min(edge - 2, grid.columns.length - 1)) + 2,
              alignSelf: edge > grid.columns.length + 1 ? 'end' : 'start', transform: edge > grid.columns.length + 1 ? 'translateY(50%)' : undefined }
              : { gridColumn: Math.min(edge, grid.columns.length + 1), gridRow: 1, justifySelf: edge > grid.columns.length + 1 ? 'end' : 'start' }}>
            <button type="button" aria-label={S.editor.blockInsertDay} aria-expanded={insertMenu === id}
              onClick={() => setInsertMenu(insertMenu === id ? null : id)}>
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M5 1v8M1 5h8" />
              </svg>
            </button>
            {insertMenu === id && <div className="block-insert-menu" role="menu" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setInsertMenu(null) } }}>
              {byDay && <p>{S.editor.blockInsertBetween(week.num, before?.dayNumber ?? null, after?.dayNumber ?? null)}</p>}
              {dates.map(date => <button type="button" role="menuitem" data-insert-date={date} key={date}
                onClick={() => { props.onInsert(week.num, date); setInsertMenu(null) }}>{DOW_LABELS[(addDays(date, 0).getDay() + 6) % 7]} {mdLabel(addDays(date, 0))}</button>)}
              {byDay && <small>{S.editor.blockInsertFootnote}</small>}
            </div>}
          </div>
        })}
      </div>
    })}
    {brickDrag && createPortal(<div aria-hidden="true" className={`block-brick brick-drag-ghost${brickDrag.drop ? '' : ' is-invalid'}`}
      style={{ left: brickDrag.left, top: brickDrag.top, width: brickDrag.width }}>
      <span>{fmt.exerciseName({ name: brickDrag.row.name, name_en: brickDrag.row.nameEn, custom: brickDrag.row.custom }) || S.common.unnamed}{brickDrag.row.tempo && tempoDisplay(brickDrag.row.tempo)}</span>
      <div className="block-brick-summary"><code>{shorthand(brickDrag.row)}</code></div>
    </div>, document.body)}
    {rectangle && <div className="block-marquee" style={rectangle} />}
  </div>
}
