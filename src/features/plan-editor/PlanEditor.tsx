import { WarmupProvider } from './components/WarmupProvider'
import { normalizeOverrides, sameOverrides, warmupReceipt } from './warmups'
import { editorHits, splitTempoName, tempoKind, tempoMovement } from './tempo'
import { TempoContext, useTempoEditor } from './components/TempoField'
import { requiresEditorUpdate } from './saveFailure'
import { rowSetCount } from './weeklySummary'
import { usePromptDialog } from '../../components/PromptDialog'
import { useCoachToast } from '../workspace/useCoachToast'
import { usePlanObservation, useProgressShown, type PlanObservation } from './planObservation'
import { editTemplateWeek } from './planTemplates'
import { useTemplatePlacement } from './components/useTemplatePlacement'
import type { EditTemplate } from './components/TemplateShelf'
import { useVip, blockPlan, blockVideo } from '../vip/context'
import { planOverlapMessage } from './planOverlap'
import { createPortal } from 'react-dom'
import { PreviousCycle } from './components/PreviousCycle'
import { CycleHeading, CycleComparison } from './components/CycleHeading'
import type { CommunicationContext } from '../chat/EditorChat'
import type { PreparedAnnotation } from '../chat/CommunicationComposer'
import type { ChatExerciseRefV1 } from '../../api/types'
import { clearEditedDoubts, activeImportDoubts, countImportDoubts } from './import/doubts'
import { useCallback, useEffect, useMemo, useRef, useState, useImperativeHandle, useLayoutEffect, type Ref } from 'react'
import type { ColKey, ColWidths, Week, DayCol, ExerciseRow } from './types'
import { ReferenceGrid } from './components/ReferenceGrid'
import { liftChoice, copyToWeeks, copyTargets, newRowKey, withRowKeys, locateRows, needsTarget, followSetEdits } from './references'
import { prescriptionRows, missingTopSet, editSegment, COL_DEFAULTS, COL_MIN, isContentfulUnbound, isRestDay } from './types'
import { isValidReps, isValidIntensityValue, getBoundRowInputIssue, type BoundRowInputIssue } from './inputGuard'
import { groupActualsByExercise, groupStudentAddedByDay, planDisplayActuals, type ActualSet, type StudentAddedExercise } from './actuals'
import { getStudentSetLogs } from '../../api/coach'
import { getPlan, shiftPlan, undoPlanShift } from '../../api/plans'
import {
  rowWeightRange, type EmptyWeightChoice, freeWeightEnabled, materializeIntensityRow, isSingleValueIntensity, rowIntensity, rowIntensityBoxes, rowWeightBoxes,
} from './intensityModel'
import { ACCOUNT_SUSPENDED_EVENT, ApiException } from '../../api/client'
import { clearDayDeletionIntent, loadDayDeletionIntent, saveDayDeletionIntent, type ExplicitDayDeletion } from './dayDeletionIntent'
import { useBlockLayout } from './blockLayout'
import { BlockGrid, CopyToNextWeekIcon, type CrossCycleFill, type IncomingFill } from './components/BlockGrid'
import { blockDayProgress, switchBlockDayType, isBlockOccupiedDay, blockFillTargets, insertBlockDay, deleteBlockDay, blockDayDeletionLocked, isBlockTrainingDay, buildBlockGrid, inferTrainingColumns, changeBlockPattern, blockTargetDay, fillBlockDays, fillBlockDaysFromSource, changeBlockDate, changeBlockWeekday, type BlockAddress } from './blockGridModel'
import { NewPlanDialog } from '../workspace/PlanDialogs'
import { loadBlockExtraWeekdays, saveBlockExtraWeekdays, loadBlockWeekdays, saveBlockWeekdays } from '../workspace/blockPlanSettings'
import { deriveDayFeedback, deriveVideoFeedback, type FeedbackDay, type FeedbackEntry } from './feedbackModel'
import type { EditorFeedbackHandle, FeedbackSession } from './feedbackSession'
import { useStudentFeedback } from './useStudentFeedback'
import { DayFeedbackMarker } from './components/DayFeedback'
import { VideoMarker } from './components/VideoMarker'
import { BlockHistory, canLeaveAnnotation } from './components/BlockHistory'
import './components/block-history.css'
import { TopBar, PlanShiftNotice, type PlanAction } from './components/TopBar'
import { DayColumn, PlanShiftPanel, ShiftArrow, trainingDayTheme } from './components/DayColumn'
import { ExercisePopover } from './components/ExercisePopover'
import { CustomExerciseDialog } from './components/CustomExerciseDialog'
import type { ExerciseIndex, ExerciseHit } from './exerciseIndex'
import type { CreateCustomExerciseInput } from '../../api/exercises'
import type {
  ExerciseResponse,
  ExerciseStatsOverview,
  PlanShiftSummary,
  PlanStatus,
  PlanWithChildren,
  CoachStudent, StudentOnboardingProfile, StudentVideo, StudentSetLog,
} from '../../api/types'
import {
  LockedRowMutationError, ReconcileConflict, ReconciliationError, type SaveResult,
} from './reconcile'
import { createSaveController } from './autosave'
import { classifySaveFailure } from './saveFailure'
import { PasteConfirmation, type PastePrompt } from './components/PasteConfirmation'
import { clipboardStore, type EditorClipboard, type ClipboardDay } from './clipboardStore'
import { cloneRows, formatTranslatedDaysPasteStatus, encodeGridClipboard, parseClipboardRows, pasteBricks, removeCutRows, removeSelectedRows } from './clipboard'
import {
  addDays,
  resizeWeeksForCount,
  applyShiftedDaysToWeeks,
  isoDate,
  mdLabel,
  recommendedDateForDay,
  coachDateForDay,
  removedAthleteMoves,
  projectWeekSchedule,
  relabelWeeksForStartDate,
  syncPlanScheduleToWeeks,
  type StudentPlanCursor,
} from './mapping'
import { dayMoveDisabledReason, moveDayInWeek } from './dayMove'
import { useEditorEvent } from './useEditorEvent'
import { WeekCapacity } from './components/WeekCapacitySummary'
import {
  needsReviewMirror, restoreMirrorContent, restoreReviewMetadata, treeContentHash,
  clearDraftMirror, clearDraftMirrorIfHash, createDraftMirrorWriter, draftContentHash, editorMirrorContent as mirrorContent,
  loadDraftMirror, parseDraftMirror, saveDraftMirror, type DraftMirror, type DraftMirrorContent,
} from './draftMirror'
import { createRemoteMirrorWriter, type RemoteMirrorState, type RemoteMirrorWriter } from './remoteMirror'
import { getPendingRevision, type PendingRevisionResponse } from '../../api/pendingRevision'
import { DraftMirrorBanner } from './components/DraftMirrorBanner'
import {
  absoluteDayIndex, selectBrick, type GridSelectionItem,
  applyPlanDayPlacements,
  movePlanCell,
  orderRowsForDisplay,
  planDayKey,
  planDaysInRange,
  placePlanDayOffsets,
  planCellKey,
  resolvePlanCell,
  samePlanRow,
  type PlanDayTarget,
  type PlanCellField,
  type PlanCellMove,
  type PlanCellSelection,
} from './selectionModel'
import { useGlobalKeyboardHandler } from '../workspace/globalKeyboard'
import { S, fmt, resolveLocale } from '../../i18n/strings'
import { registerReloadBlocker } from '../../reloadSafety'
import { MUSCLE_LABEL } from '../catalog/catalogModel'
import {
  reorderRowsInWeek,
  trainingDayOrdinal,
} from './weekBandModel'
import type { WeekBandBadge } from './components/DayColumn'

// Runtime identity follows snapshots and save clones; a replacement day gets
// its own identity. It is never serialized into the plan or pending revision.
type TrackedDayDeletion = ExplicitDayDeletion & { sourceToken?: object }
type Sel = PlanDayTarget
interface PopState { visible: boolean; x: number; y: number; wnum: number; dow: number; rowId: string; query: string }
interface RowTarget { wnum: number; dow: number; rowId: string }
interface RowSelection { anchor: RowTarget | null; rowIds: Set<string> }
interface DaySelection { anchor: Sel | null; days: Set<string>; grid?: boolean }
interface RowSelectionModifiers { toggle: boolean; range: boolean }
interface CreateExerciseState { open: boolean; initialName: string; bindTarget: RowTarget | null }
interface DayMoveVisual {
  fromWnum: number
  fromDow: number
  targetWnum: number | null
  targetDow: number | null
  targetValid: boolean
}

const DAY_MOVE_THRESHOLD = 5
// One automatic retry for a failed「更新计划」before the modal error (David 2026-08-23).
export const UPDATE_RETRY_DELAY = 1500

interface Switcher { id: string; label: string; tag?: string; status?: PlanStatus; startDate?: string }
interface RecoveryMirror { mirror: DraftMirror & { storedHash?: string }; source: 'local' | 'remote' }

export interface PlanDayIntent {
  token: number
  planDayId: string
  planExerciseId?: string
  /** Backend set_index matches the zero-based set-log index. */
  setIndex?: number
  openShift?: boolean
  incompleteAlert?: boolean
  highlightOnly?: boolean
}
export interface ExerciseNoteHandle {
  hover: (target: ChatExerciseRefV1 | null) => void
  open: (target: ChatExerciseRefV1) => boolean
}
export interface PlanEditorProps {
  creation?: PlanObservation
  templateMode?: boolean
  onTemplateChange?: (weeks: Week[]) => void
  onEditTemplate?: EditTemplate
  initialTemplates?: boolean
  onRecoveryChecked?: (blocked:boolean) => void
  /** Set when the loaded plan is known to have a cloud copy. */
  pendingRevisionSavedAt?: string | null
  previousCycle?: { pastPlan?: boolean; plan: import('../../api/types').PlanResponse; weeks?: Week[]; restDaysEnabled?: boolean; failed?: boolean; onRetry: () => void; onSave?: PlanEditorProps['onSave']; onPlanRefreshed?: PlanEditorProps['onPlanRefreshed']; onPendingRevisionSavedAtChange?: PlanEditorProps['onPendingRevisionSavedAtChange'] }
  /** A separate plan session, embedded in the comparison's presentation only. */
  embedded?: {
    crossCycleFill?: CrossCycleFill
    pendingRevisionSavedAt?: string | null
    active: boolean; shown: number; collapsed: boolean
    layout: ReturnType<typeof useBlockLayout>[0]; onLayout: ReturnType<typeof useBlockLayout>[1]
    comparisonRows?: number[]
    header: (state: { dirty: boolean; saving: boolean; readOnly: boolean; shiftNotice?: React.ReactNode; update: () => void }) => React.ReactNode
    setLogs: StudentSetLog[]; studentFeedback: ReturnType<typeof useStudentFeedback>
    logsReady: boolean; logsFailed: boolean; retryLogs: () => void
    historyTarget: HTMLElement | null
    onDirtyChange: (dirty: boolean) => void
    onSavingChange: (saving: boolean) => void
    otherSaving: boolean
    runWrite: <T>(write: () => Promise<T>) => Promise<T>
  }
  restDaysEnabled?: boolean
  renderCommunication?: (context: CommunicationContext) => React.ReactNode
  showCommunication?: boolean
  communicationOpen?: boolean
  onCommunicationOpenChange?: (open: boolean) => void
  onAnnotationPrepared?: (videoId: string | null, image: PreparedAnnotation) => void

  exerciseNoteRef?: Ref<ExerciseNoteHandle>
  todayIntent?: { date: string; token: number } | null
  dayIntent?: PlanDayIntent | null
  reminderNavigation?: number
  trainingAlertBanners?: React.ReactNode
  coachId?: string
  videos?: StudentVideo[] | null
  onRefreshVideos?: (studentId: string) => Promise<void>
  onVideoViewed?: (id: string) => Promise<void>
  feedbackRef?: Ref<EditorFeedbackHandle>
  feedbackSession?: FeedbackSession | null
  onFeedbackSessionChange?: (session: FeedbackSession | null) => void

  initialWeeks: Week[]
  /** Persisted tree baseline when imported editor content includes snapshot-only fields. */
  initialServerWeeks?: Week[]
  weeksCount: number
  studentName: string
  studentId?: string
  student?: CoachStudent
  onboardingProfile?: StudentOnboardingProfile | null
  /** Already-cached one-request overview; the editor never fans out per exercise. */
  exerciseStatsOverview?: ExerciseStatsOverview | null
  planName: string
  initialPublished?: boolean
  planStatus?: PlanStatus
  totalShiftDays?: number
  latestShift?: PlanShiftSummary | null
  /** Keeps the parent-owned server snapshot current after shift/undo refreshes. */
  onPlanRefreshed?: (plan: PlanWithChildren) => void
  /** Read-only athlete progress cursor derived from the active published plan. */
  studentPlanCursor?: StudentPlanCursor | null
  /** Completed/paused historical plans render as a true non-persisting viewer. */
  readOnly?: boolean
  samplePreview?: boolean
  /** Real publish call; when omitted the button just toggles locally (sample mode). */
  onPublish?: () => Promise<string | void>
  onBackfillAfterPublish?: () => Promise<void>
  /** Save current edits back to the backend; resolves with how many contentful rows were skipped. */
  onSave?: (
    weeks: Week[],
    importStart?: string | null,
    /** Coach explicitly chose to mark past imported sessions as assumed completion. */
    markPastAsAssumedComplete?: boolean,
    onProgress?: (done: number, total: number) => void,
    deletedDayIds?: readonly string[],
  ) => Promise<SaveResult>
  /** Rename the current plan (backend PATCH); parent also refreshes its plan list. */
  onRename?: (name: string) => Promise<void> | void
  /** Exercise catalog + alias index for name-cell binding. */
  exerciseIndex?: ExerciseIndex | null
  /** Create a custom exercise and return its id+name (adds to the index). */
  onCreateExercise?: (input: CreateCustomExerciseInput) => Promise<{ id: string; name: string }>
  // top-bar switchers (connected mode)
  students?: Switcher[]
  currentStudentId?: string
  onSwitchStudent?: (id: string) => void | Promise<void>
  plans?: Switcher[]
  onOpenStudentCurrent?: () => Promise<void>
  pastPlan?: boolean
  handoffLabel?: string
  onRetryHandoff?: () => void
  currentPlanId?: string
  onSwitchPlan?: (id: string) => void | Promise<void>
  onPlanAction?: (id: string, action: PlanAction) => void | Promise<void>
  openSettingsRequest?: boolean
  onSettingsRequestHandled?: () => void
  onNewPlan?: () => void | Promise<void>
  onImportPlan?: () => void | Promise<void>
  onDeleteCurrentDraft?: () => void | Promise<void>
  onMarkComplete?: () => void | Promise<void>
  /** Backfill the current plan's past, unlogged sessions as assumed-complete（补记历史）. */
  onBackfillHistory?: () => void | Promise<void>
  onOpenVideos?: () => void
  onBackToBoard?: () => void | Promise<void>
  /** Registers the guarded-leave path used by workspace navigation and account controls. */
  onLeaveGuardChange?: (guard: (() => Promise<boolean>) | null) => void
  withEditorFrozen?: (leave: () => Promise<void>) => Promise<void>
  /** Keeps the parent-owned plan switcher tag synchronized with remote mirror writes/deletes. */
  onPendingRevisionSavedAtChange?: (savedAt: string | null) => void
  /** While true (guarded view switch in flight) global shortcuts must not mutate weeks. */
  suspended?: boolean
  /** Current plan start date; enables xlsx import date remapping. */
  planStartDate?: string
  /** Server plan-tree timestamp used to arbitrate draft pending revisions on load. */
  planUpdatedAt?: string
  onChangeStartDate?: (startDate: string) => Promise<void>
  onChangePlanWeeks?: (planWeeks: number) => Promise<void>
}

function pendingResponseMirror(planId: string, response: PendingRevisionResponse): DraftMirror | null {
  return parseDraftMirror({
    version: response.version,
    planId: response.plan_id,
    savedAt: response.saved_at,
    contentHash: response.content_hash,
    content: response.content,
  }, planId)
}

function savedClock(iso: string): string {
  try {
    return new Intl.DateTimeFormat(resolveLocale() !== 'en' ? 'zh-CN' : 'en-US', {
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export interface IssueRow {
  rowId: string
  kind: 'tempo' | 'unbound' | 'noSets' | 'importDoubt' | 'missingTopSet' | 'target'
}

interface DetailedIssueRow extends IssueRow {
  inputIssue?: BoundRowInputIssue
}

// The editor replaces changed weeks. Scope the cache to one editor and its
// catalog so undo can reuse previous projections without retaining history.
function perWeek<T>(derive: (week: Week) => T): (week: Week) => T {
  const cache = new WeakMap<Week, T>()
  return week => {
    if (cache.has(week)) return cache.get(week)!
    const result = derive(week)
    cache.set(week, result)
    return result
  }
}

function exerciseIssues(wk: Week): DetailedIssueRow[] {
  const issues: DetailedIssueRow[] = []
  for (const d of wk.days) {
    if (isRestDay(d)) continue
    for (const r of d.rows) {
      if (r.hasLogs) {
        if (missingTopSet(d, r)) issues.push({ rowId: r.id, kind: 'missingTopSet' })
        else if (activeImportDoubts(r.importDoubts).length) issues.push({ rowId: r.id, kind: 'importDoubt' })
        continue
      }
      if (isContentfulUnbound(r)) issues.push({ rowId: r.id, kind: 'unbound' })
      else {
        const inputIssue = getBoundRowInputIssue(r)
        if (inputIssue) issues.push({ rowId: r.id, kind: 'noSets', inputIssue })
        else if (r.tempoRaw) issues.push({ rowId: r.id, kind: 'tempo' })
        else if (missingTopSet(d, r)) issues.push({ rowId: r.id, kind: 'missingTopSet' })
        else if (activeImportDoubts(r.importDoubts).length) issues.push({ rowId: r.id, kind: 'importDoubt' })
      }
    }
  }
  return issues
}

function findDetailedIssueRows(wks: Week[], issuesForWeek = exerciseIssues, locations = locateRows(wks)): DetailedIssueRow[] {
  const issues = wks.flatMap(issuesForWeek)
  const listed = new Set(issues.map(issue => issue.rowId))
  for (const {row} of locations.values()) {
    if (!listed.has(row.id) && needsTarget(row, locations)) issues.push({rowId:row.id,kind:'target'})
  }
  for (const week of wks) if (activeImportDoubts(week.importDoubts).length && !week.days.some(day => day.rows.length)) issues.push({ rowId: `import-week-${week.num}`, kind: 'importDoubt' })
  return issues
}

/** Grid-order issue list used by both the chip count and its cycling cursor. */
export function findIssueRows(wks: Week[]): IssueRow[] {
  return findDetailedIssueRows(wks).map(({ rowId, kind }) => ({ rowId, kind }))
}

type WeeksUpdate = Week[] | ((prev: Week[]) => Week[])
type DayClipboard = Pick<DayCol, 'rows' | 'dayType' | 'warmupOverrides'>
interface DayPlacementSource extends DayClipboard { offset: number; unused?: boolean }

function cloneDayClipboard(day: DayCol): DayClipboard {
  return { warmupOverrides: normalizeOverrides(day.warmupOverrides), rows: cloneRows(day.rows, 'clip', row => row), dayType: day.dayType }
}

function dayDisplay(week: Week, day: DayCol): string {
  const ordinal = trainingDayOrdinal(week, day.dow)
  return `${ordinal == null ? '' : `D${ordinal} · `}${day.dowLabel} ${day.dateLabel}`
}

function singleRowSelection(anchor: RowTarget | null): RowSelection {
  return { anchor, rowIds: new Set(anchor ? [anchor.rowId] : []) }
}

function singleDaySelection(anchor: Sel | null): DaySelection {
  return { anchor, days: new Set(anchor ? [planDayKey(anchor)] : []) }
}

function convergeDaySelection(selection: DaySelection, weeks: Week[]): DaySelection {
  const { anchor } = selection
  if (!anchor) return selection.days.size === 0 ? selection : singleDaySelection(null)
  const validKeys = new Set(weeks.flatMap((week) => (
    week.days.map((day) => planDayKey({ wnum: week.num, dow: day.dow }))
  )))
  if (!validKeys.has(planDayKey(anchor))) return singleDaySelection(null)
  // A visible-week change can hide a single selected day while retaining its
  // Shift anchor. Week relabels/resizes must not make that hidden day reappear.
  if (selection.days.size === 0) return selection
  const days = new Set([...selection.days].filter((key) => validKeys.has(key)))
  days.add(planDayKey(anchor))
  const unchanged = days.size === selection.days.size
    && [...days].every((key) => selection.days.has(key))
  return unchanged ? selection : { ...selection, days }
}

function convergeRowSelection(
  selection: RowSelection,
  weeks: Week[],
  resolveTier: (row: ExerciseRow) => 'main' | 'aux',
): RowSelection {
  const { anchor } = selection
  if (!anchor) return selection.rowIds.size === 0 ? selection : singleRowSelection(null)
  const remaining = weeks.flatMap(week => week.days.flatMap(day =>
    orderRowsForDisplay(day.rows.filter(row => selection.rowIds.has(row.id)), resolveTier)
      .map(row => ({ wnum: week.num, dow: day.dow, rowId: row.id }))))
  if (!remaining.length) return singleRowSelection(null)
  const next = remaining.find(row => row.rowId === anchor.rowId) ?? remaining[0]
  return remaining.length === selection.rowIds.size && next.rowId === anchor.rowId
    ? selection
    : { anchor: next, rowIds: new Set(remaining.map(row => row.rowId)) }
}

/** Whole-day paste keeps immutable rows in place, replaces only editable slots,
 * and appends overflow at the visible tail. */
export function replaceUnlockedRows(day: DayCol, sourceRows: ExerciseRow[], prefix = 'paste', copy = copyTargets(sourceRows)): DayCol {
  const replacements = cloneRows(sourceRows, prefix, copy)
  const unlocked = day.rows.filter((row) => !row.hasLogs)
  const replacementCount = Math.min(replacements.length, unlocked.length)
  for (let index = 0; index < replacementCount; index++) {
    replacements[index].serverSortOrder = unlocked[index].serverSortOrder
  }

  let nextReplacement = 0
  const rows = day.rows.flatMap((row) => {
    if (row.hasLogs) return [row]
    if (nextReplacement >= replacementCount) return []
    return [replacements[nextReplacement++]]
  })
  rows.push(...replacements.slice(replacementCount))

  const released = new Set(day.releasedSortOrders ?? [])
  for (const row of unlocked.slice(replacementCount)) {
    if (row.serverSortOrder != null) released.add(row.serverSortOrder)
  }
  return {
    ...day,
    rest: rows.length === 0,
    rows,
    releasedSortOrders: [...released].sort((a, b) => a - b),
  }
}

function findPlanCell(grid: HTMLElement | null, selection: PlanCellSelection) {
  const key = planCellKey(selection)
  return [...(grid?.querySelectorAll<HTMLElement>('[data-plan-cell-key]') ?? [])]
    .find(cell => cell.dataset.planCellKey === key)
}

function focusNameEnd(input: HTMLInputElement) {
  input.focus()
  input.setSelectionRange(input.value.length, input.value.length)
}

function rowTabStops(row: Element, origin?: HTMLElement) {
  // Set bands interleave intensity and weight in the DOM. Read each field
  // across all bands before advancing, including both ends of a range.
  const parts = [...row.querySelectorAll('.prescription-part')]
  return (parts.length ? parts : [row]).flatMap(part => ['name', 'sets', 'reps', 'int', 'weight'].flatMap(field =>
    [...part.querySelectorAll<HTMLElement>(`[data-c="${field}"] :is(input, select, button)`)]
      .filter(control => control === origin || control.matches('[data-target-control]:enabled')
        || (field === 'name' && origin?.matches('[data-c="name"] input') && control.matches('input:enabled'))
        || (field !== 'name' && control instanceof HTMLInputElement && !control.disabled))))
}

function adjacentRowInput(cell: HTMLElement, direction: 1 | -1) {
  const row = cell.closest('.exrow')
  if (!row) return
  // ArrowDown can select a disabled reps cell and leave focus on the document.
  // A disabled input or mode selector can be the origin, never a destination.
  const target = cell.matches('input, select, button') ? cell : cell.querySelector('input, select')
  if (!(target instanceof HTMLElement)) return
  // An empty sets draft commits on blur, removing the intensity and weight inputs.
  if (direction === 1 && target instanceof HTMLInputElement && target.value === '' && target.closest('[data-c="sets"]')) {
    return (target.closest('.prescription-part') ?? row).querySelector<HTMLInputElement>('[data-c="reps"] input:enabled')
  }
  const inputs = rowTabStops(row, target)
  const index = inputs.indexOf(target)
  return index < 0 ? undefined : inputs[index + direction]
}

export function PlanEditor(props: PlanEditorProps) {
  const { confirm: ask, alert, dialog } = usePromptDialog()
  const vip = useVip()
  const { initialWeeks, weeksCount, studentName, planName, initialPublished = false, onPublish } = props
  const studentEnded = props.student?.bond_status === 'ended'
  const readOnly = studentEnded || (props.readOnly ?? (props.planStatus === 'completed' || props.planStatus === 'paused'))
  const observation = usePlanObservation(props.studentId, props.currentPlanId, !initialPublished,
    props.creation, !readOnly && !props.templateMode)
  const { observation: measured, copied, pasted } = observation
  /** Display tier for a row: catalog exercise_type is authoritative (main lift +
   *  variations vs accessories); unbound/unknown rows fall back to is_main_lift. */
  const rowTier = useCallback((row: ExerciseRow): 'main' | 'aux' => {
    if (row.exerciseId && props.exerciseIndex) {
      const t = props.exerciseIndex.typeById(row.exerciseId)
      if (t) return t === 'accessory' ? 'aux' : 'main'
    }
    return row.isMain ? 'main' : 'aux'
  }, [props.exerciseIndex])
  const [weeks, setWeeks] = useState<Week[]>(() => withRowKeys(initialWeeks))
  const [prescribedWeeks, setPrescribedWeeks] = useState(props.initialServerWeeks ?? initialWeeks)
  useLayoutEffect(() => {props.onTemplateChange?.(weeks)}, [weeks, props.onTemplateChange])
  const mutation = useRef(0)
  const latestWeeks = useRef(weeks)
  latestWeeks.current = weeks
  const sortedWeek = useMemo(() => perWeek(week => ({
    ...week,
    days: week.days.map(day => ({ ...day, rows: orderRowsForDisplay(day.rows, rowTier) })),
  })), [rowTier])
  const displayWeeks = useMemo(() => weeks.map(sortedWeek), [weeks, sortedWeek])
  const locations = useMemo(() => locateRows(displayWeeks), [displayWeeks])
  const latestDisplayWeeks = useRef(displayWeeks)
  latestDisplayWeeks.current = displayWeeks
  const mirrorPlanId = props.currentPlanId
  const [initialServerMirrorContent] = useState(() => {
    const serverWeeks = props.initialServerWeeks ?? initialWeeks
    return mirrorContent(serverWeeks, props.planStartDate ?? null, serverWeeks.length || weeksCount)
  })
  const lastSavedDraftContent = useRef(initialServerMirrorContent)
  // Hash the server baseline and read the local mirror once at mount. `useRef(compute())`
  // would redo both on every render; the values must still exist during the first render.
  const [mountedMirrorState] = useState(() => ({
    serverHash: draftContentHash(initialServerMirrorContent),
    local: readOnly ? null : restoreMirrorContent(loadDraftMirror(mirrorPlanId), initialServerMirrorContent.weeks),
  }))
  const serverMirrorHash = useRef(mountedMirrorState.serverHash)
  const mountedMirror = useRef<DraftMirror | null>(mountedMirrorState.local)
  // Opening the embedded plan must keep card A's read budget. Known cloud
  // recovery is opt-in; until checked, protect it from background mirror writes.
  const embeddedRemotePending = useRef(!!props.embedded?.pendingRevisionSavedAt && !readOnly)
  const [embeddedRecoveryRequested, setEmbeddedRecoveryRequested] = useState(false)
  const waitsForRemoteRecovery = !!mirrorPlanId && !readOnly && (props.embedded
    ? embeddedRecoveryRequested : initialPublished || !!props.planUpdatedAt)
  const [recoveryMirror, setRecoveryMirror] = useState<RecoveryMirror | null>(() => {
    const local = mountedMirrorState.local
    if (waitsForRemoteRecovery || embeddedRemotePending.current || !local) return null
    return local.contentHash !== mountedMirrorState.serverHash ? { mirror: local, source: 'local' } : null
  })
  const [recoveryReady, setRecoveryReady] = useState(!waitsForRemoteRecovery && !embeddedRemotePending.current)
  // Spec 066 §3.7: a known cloud copy may hold the only review prescriptions.
  // Nothing is edited, saved or published until it has been read.
  const knownRemote = useRef(!!props.pendingRevisionSavedAt)
  const [remoteRead, setRemoteRead] = useState(false)
  const readingRemote = knownRemote.current && waitsForRemoteRecovery && !remoteRead
  const [slowRemote, setSlowRemote] = useState(false)
  // Someone else may edit the plan while it is read-only here; read again after.
  useEffect(() => { if (readOnly) setRemoteRead(false) }, [readOnly])
  useEffect(() => {
    if (recoveryReady) props.onRecoveryChecked?.(!!recoveryMirror)
  }, [recoveryReady,recoveryMirror,props.onRecoveryChecked])
  const [remoteMirrorState, setRemoteMirrorState] = useState<RemoteMirrorState>({ status: 'idle' })
  const remoteMirrorStateRef = useRef(remoteMirrorState)
  remoteMirrorStateRef.current = remoteMirrorState
  // Flipped on unmount so a delayed「更新计划」retry never fires against a plan the
  // coach already left (PlanEditor is keyed per plan, so switching plans unmounts).
  const aliveRef = useRef(true)
  useEffect(() => {
    aliveRef.current = true
    return () => { aliveRef.current = false }
  }, [])
  const remoteHasDirtyContent = useRef(false)
  const pendingRevisionChangeRef = useRef(props.onPendingRevisionSavedAtChange)
  pendingRevisionChangeRef.current = props.onPendingRevisionSavedAtChange
  const remoteWriter = useRef<RemoteMirrorWriter | null>(null)
  useEffect(() => {
    if (readOnly) remoteWriter.current?.cancel()
  }, [readOnly])
  const closeWarmup = useRef<(() => Promise<boolean>) | null>(null)
  const previousLeaveGuard = useRef<(() => Promise<boolean>) | null>(null)
  const setPreviousLeaveGuard = useCallback((guard: (() => Promise<boolean>) | null) => { previousLeaveGuard.current = guard }, [])
  // A transport mutex only: each editor keeps its own save controller and retries.
  const writeTail = useRef<Promise<unknown> | null>(null)
  const runOwnWrite = useCallback(<T,>(write: () => Promise<T>): Promise<T> => {
    const result = writeTail.current ? writeTail.current.then(write, write) : Promise.resolve(write())
    const tail = result.catch(() => {})
    writeTail.current = tail
    void tail.then(() => { if (writeTail.current === tail) writeTail.current = null })
    return result
  }, [])
  const runWrite = props.embedded?.runWrite ?? runOwnWrite
  const [previousSaving, setPreviousSaving] = useState(false)
  const otherSaving = props.embedded?.otherSaving ?? previousSaving
  const [previousDirty, setPreviousDirty] = useState(false)
  const [currentDeliveryOpen, setCurrentDeliveryOpen] = useState(false)
  const [publishedDirty, setPublishedDirty] = useState(false)
  const embeddedDirtyChange = props.embedded?.onDirtyChange
  useEffect(() => { embeddedDirtyChange?.(publishedDirty) }, [embeddedDirtyChange, publishedDirty])
  const publishedDirtyRef = useRef(publishedDirty)
  publishedDirtyRef.current = publishedDirty
  const mirrorWriter = useRef(createDraftMirrorWriter({ planId: mirrorPlanId }))

  useEffect(() => {
    if (!mirrorPlanId) return
    const writer = createRemoteMirrorWriter({
      planId: mirrorPlanId,
      // PlanEditor owns the single beforeunload hook so local and remote
      // mirrors flush together without issuing duplicate keepalive PUTs.
      eventTarget: null,
      onState: (state) => {
        if (state.status === 'local-only') measured.current?.saveFailed()
        setRemoteMirrorState(state)
        if (state.status === 'saved') pendingRevisionChangeRef.current?.(state.savedAt)
      },
    })
    remoteWriter.current = writer
    return () => {
      writer.dispose()
      if (remoteWriter.current === writer) remoteWriter.current = null
    }
  }, [mirrorPlanId])

  useEffect(() => {
    const local = mountedMirror.current
    if (!waitsForRemoteRecovery || !mirrorPlanId) {
      if (local && local.contentHash === serverMirrorHash.current && !needsReviewMirror(local.content.weeks)) clearDraftMirror(mirrorPlanId)
      return
    }
    // Our own saves advance planUpdatedAt. Reading again would pit the cloud
    // copy against edits made since the plan was opened.
    if (remoteRead) return
    let cancelled = false
    const slow = setTimeout(() => setSlowRemote(true), 1500)
    const read = async (delay = 1000): ReturnType<typeof getPendingRevision> => {
      try { return await getPendingRevision(mirrorPlanId) } catch (error) {
        const refused = error instanceof ApiException && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status)
        if (!knownRemote.current || cancelled || refused) throw error
        const directed = error instanceof ApiException ? error.retryAfterMs ?? 0 : 0
        await new Promise(resolve => setTimeout(resolve, Math.max(delay, directed)))
        return cancelled ? null : read(Math.min(delay * 2, 15000))
      }
    }
    void read()
      .then((response) => {
        if (cancelled) return
        setRemoteRead(true)
        let remote = response ? restoreMirrorContent(pendingResponseMirror(mirrorPlanId, response), initialServerMirrorContent.weeks) : null
        // Metadata-only snapshots survive tree saves and publication timestamps. Restore only
        // review flags onto the current tree; never roll back server identity, logs or dates.
        const metadata = [remote, local].filter((m): m is DraftMirror => !!m)
          .sort((a,b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))[0]
        if (metadata && needsReviewMirror(metadata.content.weeks)
          && treeContentHash(metadata.content) === treeContentHash(initialServerMirrorContent)
          && latestWeeks.current === prevWeeksRef.current && !mutation.current) {
          skipNextAutosave.current = true
          setWeeks(prev => restoreReviewMetadata(prev,metadata.content.weeks))
          serverMirrorHash.current = metadata.contentHash
          setRecoveryMirror(null); setRecoveryReady(true)
          return
        }
        if (response && (!remote || remote.contentHash === serverMirrorHash.current)) {
          remote = null
          remoteWriter.current?.clear()
          pendingRevisionChangeRef.current?.(null)
        } else if (remote) {
          pendingRevisionChangeRef.current?.(remote.savedAt)
        }
        const localCandidate = local && local.contentHash !== serverMirrorHash.current ? local : null
        if (local && !localCandidate) clearDraftMirror(mirrorPlanId)
        if (!initialPublished) {
          const treeSavedAt = Date.parse(props.planUpdatedAt ?? '')
          const remoteSavedAt = remote ? Date.parse(remote.savedAt) : Number.NEGATIVE_INFINITY
          const localSavedAt = localCandidate ? Date.parse(localCandidate.savedAt) : Number.NEGATIVE_INFINITY
          const validTreeSavedAt = Number.isFinite(treeSavedAt) ? treeSavedAt : Number.NEGATIVE_INFINITY
          const localIsNewest = !!localCandidate
            && localSavedAt > validTreeSavedAt
            && localSavedAt > remoteSavedAt

          if (localIsNewest) {
            setRecoveryMirror({ mirror: localCandidate, source: 'local' })
            setRecoveryReady(true)
            return
          }
          if (localCandidate) clearDraftMirror(mirrorPlanId)
          if (remote && remoteSavedAt > validTreeSavedAt) {
            const { content } = remote
            measured.current?.recover()
            setWeeks(withRowKeys(content.weeks))
            const metadataChanged = content.planStartDate !== persistedPlanStart.current
              || content.weeksCount !== initialServerMirrorContent.weeksCount
            currentPlanStart.current = content.planStartDate
            setPlanStartDate(content.planStartDate)
            pendingPlanStart.current = metadataChanged ? content.planStartDate : null
            saveDraftMirror(mirrorPlanId, content)
            setRecoveryMirror(null)
            setRecoveryReady(true)
            return
          }
          if (remote) {
            remoteWriter.current?.clear()
            pendingRevisionChangeRef.current?.(null)
          }
          setRecoveryMirror(null)
          setRecoveryReady(true)
          return
        }
        const candidates: RecoveryMirror[] = [
          ...(localCandidate ? [{ mirror: localCandidate, source: 'local' as const }] : []),
          ...(remote ? [{ mirror: remote, source: 'remote' as const }] : []),
        ]
        candidates.sort((a, b) => Date.parse(b.mirror.savedAt) - Date.parse(a.mirror.savedAt))
        setRecoveryMirror(candidates[0] ?? null)
        setRecoveryReady(true)
      })
      .catch(() => {
        if (cancelled) return
        setRemoteRead(true)
        let localCandidate = local && local.contentHash !== serverMirrorHash.current ? local : null
        // Draft arbitration is timestamp-based (spec 039 §2.3). When the remote
        // GET fails we can't see the snapshot, but the tree timestamp is still
        // known: never offer a local stash older than the tree — restoring it
        // would let autosave overwrite newer server content.
        if (localCandidate && !initialPublished) {
          const treeSavedAt = Date.parse(props.planUpdatedAt ?? '')
          if (Number.isFinite(treeSavedAt) && Date.parse(localCandidate.savedAt) <= treeSavedAt) {
            localCandidate = null
          }
        }
        setRecoveryMirror(localCandidate ? { mirror: localCandidate, source: 'local' } : null)
        setRecoveryReady(true)
      })
    return () => { cancelled = true; clearTimeout(slow) }
  }, [initialPublished, mirrorPlanId, props.planUpdatedAt, waitsForRemoteRecovery])
  const suspendedRef = useRef(false)
  suspendedRef.current = !!props.suspended
  // Keep the displayed start date separate from the metadata change waiting to
  // be persisted. Clearing a pending save must never make a second date shift
  // calculate from the old parent prop, and undo/redo needs the real date too.
  const currentPlanStart = useRef<string | null>(props.planStartDate ?? null)
  const persistedPlanStart = useRef<string | null>(props.planStartDate ?? null)
  const pendingPlanStart = useRef<string | null>(null)
  const [planStartDate, setPlanStartDate] = useState<string | null>(props.planStartDate ?? null)
  // Presentation-only fallback keeps cleared Dx targets available during this edit session.
  const showRestDays = useMemo(() => {
    if (props.templateMode || props.restDaysEnabled || weeks.some(week => week.days.some(day => day.dayType === 'rest'))) return true
    const date = props.todayIntent?.date
    if (!date || !planStartDate) return false
    // Legacy blocks can omit rest columns. Reveal them when today falls in one.
    return !weeks.some(week => week.days.some(day =>
      isBlockOccupiedDay(day) && recommendedDateForDay(planStartDate, week.num, day) === date))
  }, [weeks, props.templateMode, props.restDaysEnabled, props.todayIntent, planStartDate])
  const [initialColumns] = useState(() => inferTrainingColumns(initialWeeks, props.planStartDate))
  const lastBlockWeekdays = useRef(initialColumns.filter(column => column.patternIndex !== null).map(column => column.weekday))
  const [columnWeekdays, setColumnWeekdays] = useState<Record<number, number>>(() => Object.fromEntries((loadBlockWeekdays(props.currentPlanId) ?? []).map((day, dx) => [dx, day])))
  const [settingsOpen, setSettingsOpen] = useState(false)
  useEffect(() => { if (props.openSettingsRequest) { setSettingsOpen(true); props.onSettingsRequestHandled?.() } }, [props.openSettingsRequest])
  const [setsDraft, setSetsDraft] = useState<{ rowId: string; value: string | null } | null>(null)
  const [extraWeekdays, setExtraWeekdays] = useState<number[]>(() => [...new Set([...loadBlockExtraWeekdays(props.currentPlanId),
    ...initialColumns.filter(column => column.patternIndex === null).map(column => column.weekday)])])
  const observedColumns = useMemo(() => inferTrainingColumns(weeks, planStartDate, extraWeekdays).filter(column => column.patternIndex !== null), [weeks, planStartDate, extraWeekdays])
  const blockWeekdays = useMemo(() => showRestDays && Object.keys(columnWeekdays).length ? Object.values(columnWeekdays) : Array.from({ length: Math.max(Object.keys(columnWeekdays).length, lastBlockWeekdays.current.length, observedColumns.length) }, (_, dx) => (
    columnWeekdays[dx] ?? observedColumns[dx]?.weekday ?? lastBlockWeekdays.current[dx] ?? 0
  )), [columnWeekdays, observedColumns, showRestDays])
  lastBlockWeekdays.current = blockWeekdays


  // Share presentation rows only; each grid retains its own storage coordinates.
  const comparisonPattern = useMemo(() => {
    if (!props.previousCycle || props.embedded?.comparisonRows) return undefined
    const current = buildBlockGrid(weeks, planStartDate, blockWeekdays, extraWeekdays, showRestDays)
    const previous = buildBlockGrid(props.previousCycle.weeks ?? [], props.previousCycle.plan.start_date)
    return Array.from({ length: 7 }, (_, weekday) => Array.from({ length: Math.max(1,
      current.columns.filter(column => column.weekday === weekday).length,
      previous.columns.filter(column => column.weekday === weekday).length) }, () => weekday)).flat()
  }, [props.previousCycle, props.embedded?.comparisonRows, weeks, planStartDate, blockWeekdays, extraWeekdays, showRestDays])
  const comparisonKey = (props.embedded?.comparisonRows ?? comparisonPattern)?.join(',')
  const comparisonRows = useMemo(() => comparisonKey === undefined ? undefined
    : comparisonKey === '' ? [] : comparisonKey.split(',').map(Number), [comparisonKey])

  // Kept with the import token so an autosave retry reuses the coach's explicit
  // answer rather than prompting again or silently changing historical data.
  const [colW, setColW] = useState<ColWidths[]>(() => Array.from({ length: 7 }, () => ({ ...COL_DEFAULTS })))
  const [ownBlockLayout, setOwnBlockLayout] = useBlockLayout()
  const blockLayout = props.embedded?.layout ?? ownBlockLayout
  const setBlockLayout = props.embedded?.onLayout ?? setOwnBlockLayout
  const [historyTarget, setHistoryTarget] = useState<HTMLDivElement | null>(null)
  const [previousActive, setPreviousActive] = useState(false)
  const [incomingFill, setIncomingFill] = useState<IncomingFill | null>(null)
  useEffect(() => { setIncomingFill(null) }, [readOnly, props.previousCycle?.plan.id])
  const [editingDay, setEditingDay] = useState<Sel | null>(null)
  const [editingWeights, setEditingWeights] = useState<ReadonlyMap<string, EmptyWeightChoice>>(() => new Map())
  useEffect(() => {
    setEditingWeights(current => current.size ? new Map() : current)
  }, [editingDay?.wnum, editingDay?.dow])
  const chooseEmptyWeight = (rowId: string, choice: EmptyWeightChoice) => {
    setEditingWeights(current => new Map(current).set(rowId, choice))
  }
  const [shiftTarget, setShiftTarget] = useState<{ dayId: string; anchor: Element | (() => Element | null | undefined) } | null>(null)
  const [blockMenu, setBlockMenu] = useState<{ x: number; y: number } | null>(null)
  const [sel, setSel] = useState<Sel | null>(null)
  // SPEC-038:学员实际完成组,serverRowId → sets。失败静默(编排主流程不受影响)。
  const [setLogsRetry, setSetLogsRetry] = useState(0)
  const [setLogsFailed, setSetLogsFailed] = useState(false)
  const [ownLogsReady, setLogsReady] = useState(false)
  const [ownSetLogs, setSetLogs] = useState<StudentSetLog[]>([])
  const setLogs = props.embedded?.setLogs ?? ownSetLogs
  const [ownActualsByExercise, setActualsByExercise] = useState<Map<string, ActualSet[]>>(() => new Map())
  const [ownStudentAddedByDay, setStudentAddedByDay] = useState<Map<string, StudentAddedExercise[]>>(() => new Map())
  const isEmbedded = !!props.embedded
  const actualsByExercise = useMemo(() => isEmbedded ? groupActualsByExercise(setLogs) : ownActualsByExercise, [isEmbedded, setLogs, ownActualsByExercise])
  const studentAddedByDay = useMemo(() => isEmbedded ? groupStudentAddedByDay(setLogs) : ownStudentAddedByDay, [isEmbedded, setLogs, ownStudentAddedByDay])
  const hasServerDay = weeks.some((week) => week.days.some((day) => !!day.serverDayId))
  const anyRowHasLogs = weeks.some((week) => week.days.some((day) => day.rows.some((row) => row.hasLogs)))
  const logsToday = isoDate(new Date())
  const hasCompletedDay = weeks.some(week => week.days.some(day => day.completedAt))
  const currentLogsFrom = (hasCompletedDay || anyRowHasLogs || props.pastPlan) && planStartDate && planStartDate > logsToday ? logsToday : planStartDate
  const currentNeedsLogs = !!currentLogsFrom && currentLogsFrom <= logsToday && (anyRowHasLogs || hasServerDay)
  // Reuse the current request with a wider range. A future, untouched block
  // must not add a logs request merely by opening the read-only comparison.
  const previousLogsStart = props.previousCycle ? [props.previousCycle.plan.start_date,
    ...(props.previousCycle.weeks ?? []).flatMap(week => week.days.flatMap(day => day.completedAt ? [isoDate(new Date(day.completedAt))] : [])),
  ].sort()[0] : null
  const waitingPrevious = props.previousCycle && !props.previousCycle.weeks && !props.previousCycle.failed
  const logsFrom = !waitingPrevious && (currentNeedsLogs || props.previousCycle?.weeks)
    ? props.previousCycle ? [previousLogsStart!, currentLogsFrom ?? logsToday].sort()[0] : currentLogsFrom
    : null
  useEffect(() => {
    const studentId = props.studentId
    const from = logsFrom, today = logsToday
    setLogsReady(false)
    if (props.embedded || !studentId || !from || from > today) return
    let cancelled = false
    setSetLogsFailed(false)
    const applyLogs = (logs: StudentSetLog[]) => {
      setSetLogs(logs)
      const grouped = groupActualsByExercise(logs)
      setActualsByExercise(grouped)
      setStudentAddedByDay(groupStudentAddedByDay(logs))
      return grouped
    }
    void getStudentSetLogs(studentId, from, isoDate(addDays(today, 1)))
      .then(async (logs) => {
        if (cancelled) return
        const grouped = applyLogs(logs)
        const missingDate = prescribedWeeks.some(week => week.days.some(day => day.completedAt && day.serverDayId
          && !logs.some(log => log.plan_day_id === day.serverDayId || day.rows.some(row => row.serverRowId && row.serverRowId === log.plan_exercise_id))))
        // A recommendation is not a lower bound for training: a student can train early.
        const missingRow = [...prescribedWeeks, ...(props.previousCycle?.weeks ?? [])].some(week => week.days.some(day =>
          day.rows.some(row => {
            if (!row.serverRowId) return false
            const sets = grouped.get(row.serverRowId)
            if (!sets?.length) return row.hasLogs
            const total = row.opaqueSets?.length ?? rowSetCount(row)
            return sets.filter(set => set.set_index >= 0 && set.set_index < total).length < total
          })))
        if (missingDate || missingRow) {
          const earlier = await getStudentSetLogs(studentId, '1970-01-01', from)
          if (cancelled) return
          applyLogs([...earlier.filter(log => log.logged_date < from), ...logs])
        }
        setLogsReady(true)
      })
      .catch(() => { if (!cancelled) setSetLogsFailed(true) })
    return () => { cancelled = true }
  }, [props.studentId, planStartDate, anyRowHasLogs, hasServerDay, logsFrom, logsToday, setLogsRetry, prescribedWeeks, props.previousCycle?.weeks])
  const ownStudentFeedback = useStudentFeedback(props.embedded ? undefined : props.studentId)
  const studentFeedback = props.embedded?.studentFeedback ?? ownStudentFeedback
  const dayFeedback = useMemo(() => deriveDayFeedback(displayWeeks, setLogs, studentFeedback.items ?? [], props.videos ?? [], planStartDate), [displayWeeks, setLogs, studentFeedback.items, studentFeedback.failed, props.videos, planStartDate])
  const videoFeedback = useMemo(() => deriveVideoFeedback(displayWeeks, props.videos ?? [], setLogs, planStartDate), [displayWeeks, props.videos, setLogs, planStartDate])
  const [localFeedback, setLocalFeedback] = useState<FeedbackSession | null>(null)
  const feedback = props.feedbackSession === undefined ? localFeedback : props.feedbackSession
  const [videoAlignmentRequest, setVideoAlignmentRequest] = useState(0)
  const chatAnnotationEditing = useRef(false)
  const changeFeedback = (next: FeedbackSession | null, reposition = true) => {
    if (next && !canLeaveAnnotation(chatAnnotationEditing.current)) return
    if (next?.playerOpen && reposition) {
      setVideoAlignmentRequest(request => request + 1)
      const target = videoFeedback.entries.find(entry => entry.video.id === next.videoId && entry.inPlan)
      if (target && editingDay) {
        const editing = displayWeeks.find(week => week.num === editingDay.wnum)?.days.find(day => day.dow === editingDay.dow)
        const sameDay = (target.dayId && target.dayId === editing?.serverDayId) || editing?.rows.some(row => row.id === target.rowId)
        if (!sameDay) {
          // Commit the covered editor's input; keep queue focus and same-day editing intact.
          if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.block-cell.is-editing')) document.activeElement.blur()
          setEditingDay(null)
          setPop(current => ({ ...current, visible: false }))
        }
      }
    }
    setHoveredFeedbackDay(null); setLocalFeedback(next); props.onFeedbackSessionChange?.(next)
  }
  const [hoveredFeedbackDay, setHoveredFeedbackDay] = useState<string | null>(null)
  const [highlightedVideo, setHighlightedVideo] = useState<FeedbackEntry | null>(null)
  const playingEntry = feedback?.playerOpen ? videoFeedback.entries.find(entry => entry.video.id === feedback.videoId) : undefined
  const openFeedbackVideo = useEditorEvent((videoId?: string) => {
    const id = videoId ?? videoFeedback.entries.find(entry => entry.video.viewed_at == null)?.video.id ?? null
    if (vip.enforced && blockVideo(videoFeedback.entries.find(entry => entry.video.id === id)?.video)) return
    changeFeedback({ videoId: id, pinnedVideoId: videoFeedback.entries.find(entry => entry.video.id === id)?.video.viewed_at != null ? id : null, playerOpen: !!id, includeViewed: feedback?.includeViewed ?? false })
  })
  const openFeedbackDay = useEditorEvent((day: FeedbackDay) => {
    setHighlightedVideo(null)
    changeFeedback({ dayId: day.dayId, videoId: null, playerOpen: false, includeViewed: feedback?.includeViewed ?? false })
  })
  const feedbackDayMarker = (day: DayCol) => {
    const detail = day.serverDayId ? dayFeedback.byDay.get(day.serverDayId) : undefined
    return detail?.feedback.length ? <DayFeedbackMarker day={detail} onOpen={openFeedbackDay} /> : null
  }
  useImperativeHandle(props.feedbackRef, () => ({ openFeedbackVideo }))
  const addedVideoMarker = (dayId: string | null | undefined, exerciseId: string) => <VideoMarker group={dayId ? videoFeedback.studentAdded.get(dayId)?.get(exerciseId) : undefined} onOpen={openFeedbackVideo} />
  // Shifts refresh completion independently of the saved prescription. Keep the lookup
  // stable across keystrokes so unrelated days can skip rendering.
  const completedDayKey = useMemo(() => weeks.flatMap(week => week.days.flatMap(day =>
    day.serverDayId && day.completedAt ? [day.serverDayId] : [])).join(','), [weeks])
  const { actualsForRow, visibleAddedByDay } = useMemo(
    () => planDisplayActuals(prescribedWeeks, actualsByExercise, studentAddedByDay, new Set(completedDayKey.split(','))),
    [prescribedWeeks, actualsByExercise, studentAddedByDay, completedDayKey])
  const logsReady = props.embedded?.logsReady ?? ownLogsReady
  const dayProgress = useMemo(() => logsReady
    ? blockDayProgress(prescribedWeeks, actualsForRow, visibleAddedByDay, !!props.pastPlan) : undefined,
  [logsReady, prescribedWeeks, actualsForRow, visibleAddedByDay, props.pastPlan])
  const activeDay = editingDay && displayWeeks.find(week => week.num === editingDay.wnum)
    ?.days.find(day => day.dow === editingDay.dow)
  const viewedDay = activeDay?.serverDayId
  useProgressShown(props.studentId, props.currentPlanId, viewedDay, viewedDay ? dayProgress?.get(viewedDay) : undefined,
    props.dayIntent?.incompleteAlert && props.dayIntent.planDayId === viewedDay ? props.dayIntent.token : undefined)
  const e1rmForRow = useCallback((row: ExerciseRow): number | null => {
    const metadata = row.exerciseId ? props.exerciseIndex?.bandMetadataById(row.exerciseId) : null
    const family = metadata && metadata.exercise_type !== 'accessory' ? metadata.main_lift_family : null
    const value = family ? props.exerciseStatsOverview?.e1rm?.[family]?.value : null
    const parsed = value == null ? NaN : Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  }, [props.exerciseIndex, props.exerciseStatsOverview])
  const [daySelection, setDaySelection] = useState<DaySelection>(() => singleDaySelection(null))
  const daySelectionRef = useRef(daySelection)
  daySelectionRef.current = daySelection
  const [rowSelection, setRowSelection] = useState<RowSelection>(() => singleRowSelection(null))
  const [noteHighlight, setNoteHighlight] = useState<string | null>(null)
  const [noteFlash, setNoteFlash] = useState<string | null>(null)
  const noteTimer = useRef<ReturnType<typeof setTimeout>>()
  const noteScrollTimer = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => () => { clearTimeout(noteTimer.current); clearTimeout(noteScrollTimer.current) }, [])
  useImperativeHandle(props.exerciseNoteRef, () => ({
    hover(target) { setNoteHighlight(target?.plan_exercise_id ?? null) },
    open(target) {
      const locations = weeks.flatMap(week => week.days.map(day => ({ week, day })))
      const location = locations.find(({ day }) => target.plan_exercise_id != null && day.rows.some(row => row.serverRowId === target.plan_exercise_id))
        ?? locations.find(({ day }) => target.plan_day_id != null && day.serverDayId === target.plan_day_id)
      if (!location) return false
      const { week, day } = location
      const row = day.rows.find(row => target.plan_exercise_id != null && row.serverRowId === target.plan_exercise_id)
      setSel({ wnum: week.num, dow: day.dow })
      setVisibleWeek(week.num)
      setEditingDay({ wnum: week.num, dow: day.dow })
      setDaySelection(singleDaySelection({ wnum: week.num, dow: day.dow }))
      setCellSelection(null)
      setBlockMenu(null)
      setPop(current => ({ ...current, visible: false }))
      setRowSelection(singleRowSelection(row ? { wnum: week.num, dow: day.dow, rowId: row.id } : null))
      setNoteFlash(row?.serverRowId ?? null)
      clearTimeout(noteTimer.current)
      noteTimer.current = setTimeout(() => setNoteFlash(null), 900)
      clearTimeout(noteScrollTimer.current)
      noteScrollTimer.current = setTimeout(() => {
        const elements = weeksRef.current?.querySelectorAll<HTMLElement>(row ? '[data-rowid]' : '[data-block-day-id]')
        const element = [...(elements ?? [])].find(el => row ? el.dataset.rowid === row.id : el.dataset.blockDayId === day.serverDayId)
        element?.scrollIntoView?.({ block: 'center', inline: 'nearest' })
      }, 0)
      return true
    },
  }), [weeks])
  const selectedRow = rowSelection.anchor
  const selectedRowIds = rowSelection.rowIds
  const [cellSelection, setCellSelection] = useState<PlanCellSelection | null>(null)
  // Authoritative published state, initialized from the backend plan status. Monotonic:
  // set true on a real publish and never cleared — there is no backend unpublish, so 发布后不可撤回.
  // Published plans remain editable, but only through explicit updates;
  // rows with server-authoritative history are locked individually.
  const [published, setPublished] = useState(initialPublished)
  const [rowDragState, setRowDragState] = useState<'allowed' | 'blocked' | 'cross-section' | null>(null)
  const [statusText, setStatusText] = useState(readOnly
    ? (studentEnded ? S.workspace.studentRail.readOnly : S.editor.readOnlyStatus(props.planStatus === 'completed' ? S.common.completed : S.common.paused))
    : initialPublished ? S.editor.publishedTo(studentName) : S.editor.draftSavedInitial)
  const [deliveryNotice, setDeliveryNotice] = useState<string | null>(null)
  const [toast, showToast, clearToast] = useCoachToast<
    { kind: 'copy' } | { kind: 'message'; text: string } | { kind: 'paste'; revision: number; text: string }
  >(2000)
  const notify = useCallback((text: string) => {
    showToast({ kind: 'message', text }, Array.from(text).length > 12 ? 3500 : 2000)
  }, [showToast])
  const undoShiftInFlight = useRef(false)
  const [undoingShift, setUndoingShift] = useState(false)
  const [undoNeedsRefresh, setUndoNeedsRefresh] = useState(false)
  const [totalShiftDays, setTotalShiftDays] = useState(props.totalShiftDays ?? 0)
  const [latestShift, setLatestShift] = useState<PlanShiftSummary | null>(props.latestShift ?? null)
  const [degradedSaveStatus, setDegradedSaveStatus] = useState<{ base: string; count: number } | null>(null)
  // W1 calendar/delete controls are draft-only. Keep this separate from main's
  // `published` flag, which drives explicit in-place updates for spec 004.
  const statusCalendarLocked = props.planStatus != null ? props.planStatus !== 'draft' : published
  // Day dragging is allowed on live plans too (David 2026-07-18): a published
  // plan never autosaves, so a move only reaches the student after the
  // explicit「更新计划」confirm. Logged days stay frozen via dayMoveDisabledReason.
  const dayMoveLocked = props.planStatus != null
    ? props.planStatus !== 'draft' && props.planStatus !== 'published'
    : false
  const [pop, setPop] = useState<PopState>({ visible: false, x: 0, y: 0, wnum: 0, dow: 0, rowId: '', query: '' })
  const [activeIndex, setActiveIndex] = useState(0)
  const [createExercise, setCreateExercise] = useState<CreateExerciseState>({ open: false, initialName: '', bindTarget: null })
  const [creatingExercise, setCreatingExercise] = useState(false)
  const [createExerciseError, setCreateExerciseError] = useState('')
  const [dayMoveVisual, setDayMoveVisual] = useState<DayMoveVisual | null>(null)
  const initialVisibleWeekIndex = Math.max(0, initialWeeks.findIndex((week) => week.isCurrent))
  const [visibleWeekIndex, setVisibleWeekIndex] = useState(initialVisibleWeekIndex)

  useEffect(() => { setTotalShiftDays(props.totalShiftDays ?? 0) }, [props.totalShiftDays])
  useEffect(() => { setLatestShift(props.latestShift ?? null) }, [props.latestShift])

  const rootRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const weeksRef = useRef<HTMLDivElement>(null)
  const referenceGrid = useMemo(() => ({
    locations, index:props.exerciseIndex, stats:props.exerciseStatsOverview, template:props.templateMode,
    actuals:actualsForRow, root:weeksRef,
  }), [locations, props.exerciseIndex, props.exerciseStatsOverview, props.templateMode, actualsForRow])
  const dragRef = useRef<{ dow: number; col: ColKey; startX: number; startW: number; el: HTMLElement } | null>(null)
  const panRef = useRef<{ x: number; y: number; sl: number; st: number } | null>(null)
  const historyRef = useRef<Week[][]>([])
  const redoRef = useRef<Week[][]>([])
  const historyStartRef = useRef<(string | null)[]>([])
  const redoStartRef = useRef<(string | null)[]>([])
  // Session-only edit intent follows the same undo/redo boundary as content.
  const daySourceTokens = useRef(new WeakMap<ExerciseRow[], object>())
  const daySourceToken = useCallback((rows: ExerciseRow[]) => {
    let token = daySourceTokens.current.get(rows)
    if (!token) { token = {}; daySourceTokens.current.set(rows, token) }
    return token
  }, [])
  const deletedDaysRef = useRef<TrackedDayDeletion[]>([])
  const historyDeletedDaysRef = useRef<TrackedDayDeletion[][]>([])
  const redoDeletedDaysRef = useRef<TrackedDayDeletion[][]>([])
  const requestedDeletedDayIds = (snapshot: Week[]) => deletedDaysRef.current.filter(deleted => {
    const day = snapshot.find(week => week.num === deleted.weekNumber)?.days.find(day => day.dow === deleted.dow)
    return !day || (!day.dayType && day.rest && !day.rows.length)
  }).flatMap(deleted => deleted.id ? [deleted.id] : [])
  const nameComposingRef = useRef(false)
  const suppressDayClickRef = useRef(false)
  const dayMoveCleanupRef = useRef<((updateVisual?: boolean) => void) | null>(null)
  const visibleWeekRef = useRef<number | null>(null)
  const skipNextScheduleAutosave = useRef(false)
  useEffect(() => () => dayMoveCleanupRef.current?.(false), [])

  useEffect(() => {
    setDaySelection((current) => convergeDaySelection(current, weeks))
    setSel((current) => current && !weeks.some((week) => (
      week.num === current.wnum && week.days.some((day) => day.dow === current.dow)
    )) ? null : current)
    setRowSelection((current) => convergeRowSelection(current, displayWeeks, rowTier))
    setCellSelection((current) => current && !resolvePlanCell(displayWeeks, current) ? null : current)
  }, [displayWeeks, rowTier, weeks])

  useEffect(() => {
    // Parent metadata is authoritative after loading/saving. Do not overwrite a
    // local date while it is still waiting to be reconciled.
    if (pendingPlanStart.current === null) {
      currentPlanStart.current = props.planStartDate ?? null
      persistedPlanStart.current = props.planStartDate ?? null
      setPlanStartDate(props.planStartDate ?? null)
    }
  }, [props.planStartDate])

  const updateScheduleHistory = useCallback((update: (snapshot: Week[]) => Week[]) => {
    historyRef.current = historyRef.current.map(update)
    redoRef.current = redoRef.current.map(update)
  }, [])

  const applyScheduleUpdate = useCallback((
    update: (snapshot: Week[]) => Week[],
    options?: { currentWeeks: Week[] },
  ) => {
    if (!options) skipNextScheduleAutosave.current = true
    setWeeks((current) => {
      // Prescription history must not roll back the backend-owned schedule.
      updateScheduleHistory(update)
      return options?.currentWeeks ?? update(current)
    })
  }, [updateScheduleHistory])

  const applyRefreshedShiftPlan = useCallback((plan: PlanWithChildren) => {
    applyScheduleUpdate((snapshot) => syncPlanScheduleToWeeks(snapshot, plan))
    setTotalShiftDays(plan.total_shift_days)
    setLatestShift(plan.latest_shift)
    setUndoNeedsRefresh(false)
    props.onPlanRefreshed?.(plan)
  }, [applyScheduleUpdate, props.onPlanRefreshed])

  const refreshShiftPlan = useCallback(async () => {
    if (!props.currentPlanId) return null
    const plan = await getPlan(props.currentPlanId)
    applyRefreshedShiftPlan(plan)
    return plan
  }, [applyRefreshedShiftPlan, props.currentPlanId])

  const handlePlanShift = useCallback(async (anchorDate: string, offsetDays: number) => {
    const id = props.currentPlanId
    const startDate = currentPlanStart.current
    if (!id || !startDate) throw new Error('PLAN_SHIFT_CONTEXT_MISSING')
    let response
    try {
      response = await shiftPlan(id, { anchor_date: anchorDate, offset_days: offsetDays })
    } catch (caught) {
      if (caught instanceof ApiException && caught.status === 409 && caught.code === 'SHIFT_NO_TARGET_DAYS') {
        await refreshShiftPlan().catch(() => null)
        notify(S.editor.shiftNoTargetDays)
      } else notify(planOverlapMessage(caught) ?? S.editor.shiftFailed)
      throw caught
    }
    applyScheduleUpdate((snapshot) => applyShiftedDaysToWeeks(
      snapshot, startDate, response.shifted_days, response.skipped_completed_day_ids,
    ))
    setTotalShiftDays(response.total_shift_days)
    setLatestShift({
      batch_id: response.batch_id,
      actor_role: 'coach',
      anchor_date: response.anchor_date,
      offset_days: response.offset_days,
      created_at: new Date().toISOString(),
    })
    await refreshShiftPlan().catch(() => null)
    notify(S.editor.shiftSucceeded(offsetDays))
  }, [applyScheduleUpdate, notify, props.currentPlanId, refreshShiftPlan])

  const handleUndoPlanShift = useCallback(async () => {
    const id = props.currentPlanId
    const batch = latestShift
    if (!id || !batch || readOnly || props.planStatus !== 'published' || undoShiftInFlight.current) return
    if (!undoNeedsRefresh && !await ask(S.editor.undoShiftConfirm(
      mdLabel(addDays(batch.anchor_date, 0)),
      batch.offset_days,
    ), S.editor.undoShift)) return
    undoShiftInFlight.current = true
    setUndoingShift(true)
    let undone = undoNeedsRefresh
    try {
      if (!undone) {
        try {
          await undoPlanShift(id)
        } catch (caught) {
          if (!(caught instanceof ApiException && caught.status === 409 && caught.code === 'NO_ACTIVE_SHIFT')) throw caught
        }
        // DELETE has already consumed the latest batch. A failed GET must never
        // turn a refresh retry into another DELETE against the previous batch.
        undone = true
        setUndoNeedsRefresh(true)
      }
      await refreshShiftPlan()
      notify(S.editor.undoShiftSucceeded)
    } catch (error) {
      const overlap = planOverlapMessage(error)
      if (overlap) await alert(overlap)
      notify(overlap ?? (undone ? S.editor.undoShiftRefreshFailed : S.editor.undoShiftFailed))
    } finally {
      undoShiftInFlight.current = false
      setUndoingShift(false)
    }
  }, [alert, ask, latestShift, notify, props.currentPlanId, props.planStatus, readOnly, refreshShiftPlan, undoNeedsRefresh])

  const setWeeksWithHistory = useCallback((update: WeeksUpdate, deleted: TrackedDayDeletion[] = [], tempoSource?: string) => {
    if (readOnly) return
    if (measured.current) observation.pending.current = true
    mutation.current++
    const startSnapshot = currentPlanStart.current
    setWeeks((prev) => {
      const updated = typeof update === 'function' ? update(prev) : update
      if (updated === prev) return prev
      const next = withRowKeys(props.templateMode ? updated : clearEditedDoubts(prev, updated, tempoSource))
      historyRef.current = [...historyRef.current.slice(-49), prev]
      historyStartRef.current = [...historyStartRef.current.slice(-49), startSnapshot]
      historyDeletedDaysRef.current = [...historyDeletedDaysRef.current.slice(-49), deletedDaysRef.current]
      deletedDaysRef.current = [...deletedDaysRef.current, ...deleted].filter(removal => {
        const day = next.find(week => week.num === removal.weekNumber)?.days.find(day => day.dow === removal.dow)
        return !day || (!day.dayType && day.rest && !day.rows.length)
      })
      redoDeletedDaysRef.current = []
      redoRef.current = []
      redoStartRef.current = []
      return next
    })
  }, [readOnly, props.templateMode])

  const needsTempoHistory = !readOnly && !props.samplePreview && !!activeDay?.rows.some(row =>
    !row.hasLogs && tempoKind(tempoMovement(row, props.exerciseIndex)))
  const editTempo = useCallback((update: WeeksUpdate, source: string) => {
    setWeeksWithHistory(update, [], source)
  }, [setWeeksWithHistory])
  const tempoEditor = useTempoEditor(weeks, props.exerciseIndex, editTempo, needsTempoHistory, setWeeks)

  const markMirrorCovered = useCallback((content: DraftMirrorContent, savedWeeks = latestWeeks.current) => {
    const hash = draftContentHash(content)
    serverMirrorHash.current = hash
    mirrorWriter.current.dropPendingIfHash(hash)
    if (needsReviewMirror(content.weeks)) {
      // The response advances the baseline, but only the latest edit belongs in recovery.
      const current = latestWeeks.current === savedWeeks ? content
        : mirrorContent(latestWeeks.current, currentPlanStart.current, latestWeeks.current.length || props.weeksCount)
      saveDraftMirror(mirrorPlanId, current)
      // The tree is now newer than the cloud copy; refresh it without the debounce.
      remoteWriter.current?.schedule(current)
      remoteWriter.current?.flush({ keepBackoff: true })
      remoteHasDirtyContent.current = true
      if (published) setPublishedDirty(draftContentHash(mirrorContent(latestWeeks.current, currentPlanStart.current)) !== hash)
      return
    }
    clearDraftMirrorIfHash(mirrorPlanId, hash)
    clearDayDeletionIntent(mirrorPlanId, hash)
    remoteWriter.current?.markCovered(hash)
    pendingRevisionChangeRef.current?.(null)
    if (published) {
      const current = mirrorContent(
        latestWeeks.current,
        currentPlanStart.current,
        latestWeeks.current.length || props.weeksCount,
      )
      const stillDirty = draftContentHash(current) !== hash
      remoteHasDirtyContent.current = stillDirty
      setPublishedDirty(stillDirty)
    }
  }, [mirrorPlanId, props.weeksCount, published])

  useEffect(() => {
    // The writer keeps running while the recovery banner is open: the banner's
    // candidate lives in React state, so edits typed before the coach decides
    // still reach storage instead of going unprotected.
    if (readOnly) return
    const content = mirrorContent(
      weeks,
      currentPlanStart.current,
      weeks.length || props.weeksCount,
    )
    const hash = draftContentHash(content)
    if (mirrorPlanId && hash !== serverMirrorHash.current) {
      saveDayDeletionIntent(mirrorPlanId, hash, deletedDaysRef.current)
    }
    // Undo must cancel a queued edit even when the baseline itself needs a mirror.
    if (hash === serverMirrorHash.current) mirrorWriter.current.cancel()
    if (!recoveryReady) {
      // Do not overwrite/delete an unread remote candidate. Fresh edits still
      // reach the fast local mirror while the GET is in flight.
      if (hash !== serverMirrorHash.current) {
        setPublishedDirty(true)
        if (mirrorPlanId) mirrorWriter.current.schedule(content)
      }
      return
    }
    if (hash === serverMirrorHash.current) {
      if (published) setPublishedDirty(false)
      if (!mirrorPlanId) return
      if (needsReviewMirror(content.weeks)) {
        if (recoveryMirror) return
        saveDraftMirror(mirrorPlanId, content)
        remoteWriter.current?.schedule(content)
        return
      }
      // Content is back at the server baseline (e.g. undo): there is no draft
      // left to protect, so drop ANY pending write and wipe the stored mirror
      // outright — a hash-conditional clean would leave the undone draft to
      // resurrect on reload. An open banner still owns its stored candidate.
      if (!recoveryMirror) {
        clearDraftMirror(mirrorPlanId)
        clearDayDeletionIntent(mirrorPlanId)
        if (remoteHasDirtyContent.current) {
          remoteWriter.current?.clear()
          remoteHasDirtyContent.current = false
          pendingRevisionChangeRef.current?.(null)
        }
      }
      return
    }
    if (published) setPublishedDirty(true)
    if (!mirrorPlanId) return
    remoteHasDirtyContent.current = true
    remoteWriter.current?.schedule(content)
    mirrorWriter.current.schedule(content)
  }, [mirrorPlanId, props.weeksCount, published, readOnly, recoveryMirror, recoveryReady, waitsForRemoteRecovery, weeks])

  useEffect(() => {
    const writer = mirrorWriter.current
    const onSuspended = () => {
      writer.flush()
      remoteWriter.current?.cancel()
    }
    window.addEventListener(ACCOUNT_SUSPENDED_EVENT, onSuspended)
    return () => {
      window.removeEventListener(ACCOUNT_SUSPENDED_EVENT, onSuspended)
      writer.cancel()
    }
  }, [])

  const restoreDraftMirror = useCallback(() => {
    if (!recoveryMirror || readOnly) return
    measured.current?.recover()
    const { content } = recoveryMirror.mirror
    const restoredDeletions: TrackedDayDeletion[] = (mirrorPlanId ? loadDayDeletionIntent(mirrorPlanId, recoveryMirror.mirror.storedHash ?? recoveryMirror.mirror.contentHash) : [])
      .map(deleted => {
        const day = latestWeeks.current.find(week => week.num === deleted.weekNumber)?.days.find(day => day.dow === deleted.dow && day.serverDayId === deleted.id)
        return { ...deleted, sourceToken: day ? daySourceToken(day.rows) : undefined }
      })
    clearDraftMirror(mirrorPlanId)
    remoteWriter.current?.clear()
    remoteHasDirtyContent.current = false
    pendingRevisionChangeRef.current?.(null)
    // Restoring means the coach chose this candidate as THE current draft, so
    // it synchronously takes over the single storage slot — replacing even a
    // newer mirror written while the banner was open. An immediate save then
    // cleans exactly this content; a crash right after restore recovers it.
    if (published) {
      // Keep the live calendar and every existing server week. Extend its shell
      // for staged weeks, then restore their prescriptions on the current dates.
      const liveWeeks = latestWeeks.current
      const calendar = content.weeksCount > liveWeeks.length
        ? resizeWeeksForCount(liveWeeks, content.weeksCount, currentPlanStart.current ?? isoDate(new Date()))
        : liveWeeks
      const merged = calendar.map((wk) => {
        const mirroredWeek = content.weeks.find((mirrored) => mirrored.num === wk.num)
        if (!mirroredWeek) return wk
        return {
          ...wk,
          days: wk.days.map((day) => {
            const mirroredDay = mirroredWeek.days.find((candidate) => candidate.dow === day.dow)
            if (!mirroredDay) return day
            const locked = blockDayDeletionLocked(day) || !!(day.serverDayId && studentAddedByDay.get(day.serverDayId)?.length)
            // Old v3 snapshots normalized existing empty days to rest:true but
            // retained their identity. New explicit deletions have no identity.
            const keepLegacyEmpty = !day.rows.length && !!day.serverDayId && !!mirroredDay.serverDayId
            const removing = !mirroredDay.dayType && mirroredDay.rest && !mirroredDay.rows.length
            const explicitlyDeleted = removing && restoredDeletions.some(deleted => deleted.id === day.serverDayId)
            const restoredType = explicitlyDeleted ? undefined : mirroredDay.dayType ?? day.dayType
            if (locked && (removing || restoredType !== day.dayType)) return day
            // A mirror alone is not proof of an explicit Delete action. Without
            // this device's matching intent, keep a server empty day for review.
            if (removing && !day.rows.length && day.serverDayId
              && !restoredDeletions.some(deleted => deleted.id === day.serverDayId)) return day
            return {
              ...day,
              dayType: restoredType,
              warmupOverrides: day.warmupFrozen ? day.warmupOverrides : mirroredDay.warmupOverrides,
              rows: mirroredDay.rows,
              releasedSortOrders: mirroredDay.releasedSortOrders,
              rest: restoredType ? restoredType === 'rest' : keepLegacyEmpty && removing ? false : mirroredDay.rest,
              // An empty/rest snapshot explicitly removes this day. Live history
              // remains authoritative and cannot be deleted by restoring a mirror.
              serverDayId: removing && !keepLegacyEmpty ? null : day.serverDayId,
            }
          }),
        }
      })
      setWeeksWithHistory(merged, restoredDeletions)
      observation.pending.current = false
      saveDraftMirror(mirrorPlanId, mirrorContent(
        merged, currentPlanStart.current, merged.length || props.weeksCount,
      ))
      setRecoveryMirror(null)
      return
    }
    // History first: setWeeksWithHistory snapshots currentPlanStart at call
    // time, so undo must capture the pre-restore date, not the mirror's.
    setWeeksWithHistory(content.weeks, restoredDeletions)
    observation.pending.current = false
    const metadataChanged = content.planStartDate !== persistedPlanStart.current
      || content.weeksCount !== initialServerMirrorContent.weeksCount
    currentPlanStart.current = content.planStartDate
    setPlanStartDate(content.planStartDate)
    pendingPlanStart.current = metadataChanged ? content.planStartDate : null
    saveDraftMirror(mirrorPlanId, content)
    setRecoveryMirror(null)
  }, [mirrorPlanId, props.weeksCount, published, readOnly, recoveryMirror, setWeeksWithHistory, studentAddedByDay, daySourceToken])

  const discardDraftMirror = useCallback(() => {
    clearDraftMirror(mirrorPlanId)
    clearDayDeletionIntent(mirrorPlanId)
    remoteWriter.current?.clear()
    remoteHasDirtyContent.current = false
    pendingRevisionChangeRef.current?.(null)
    setRecoveryMirror(null)
  }, [mirrorPlanId])

  const setVisibleWeek = useCallback((weekNumber: number) => {
    const index = latestWeeks.current.findIndex((week) => week.num === weekNumber)
    if (index >= 0) setVisibleWeekIndex(index)
    if (visibleWeekRef.current === weekNumber) return
    visibleWeekRef.current = weekNumber

    // Once the horizontal week anchor changes, selections from another
    // week are cleared so day/row/cell context and the formula bar cannot keep
    // describing a week that the toolbar no longer identifies as visible.
    setSel((current) => daySelectionRef.current.grid || daySelectionRef.current.days.size > 1 || current?.wnum === weekNumber ? current : null)
    setDaySelection((current) => {
      if (current.grid || current.anchor?.wnum === weekNumber || current.days.size > 1) return current
      // Keep a hidden range anchor so scrolling to another week can be followed
      // by Shift-click, while retaining the old single-day visible cleanup.
      return current.anchor ? { anchor: current.anchor, days: new Set() } : current
    })
    setRowSelection((current) => daySelectionRef.current.grid || current.anchor?.wnum === weekNumber ? current : singleRowSelection(null))
    setCellSelection((current) => current?.weekNumber === weekNumber ? current : null)
    setPop((current) => (
      current.visible && current.wnum !== weekNumber
        ? { ...current, visible: false }
        : current
    ))
  }, [])

  useEffect(() => {
    if (props.todayIntent) setEditingDay(null)
  }, [props.todayIntent])

  const [dayFlash, setDayFlash] = useState<PlanDayIntent | null>(null)
  useEffect(() => {
    if (!dayFlash) return
    const timer = window.setTimeout(() => setDayFlash(null), 1500)
    return () => window.clearTimeout(timer)
  }, [dayFlash])
  const handledDayIntent = useRef<number | null>(null)
  useEffect(() => {
    const intent = props.dayIntent
    if (!intent || handledDayIntent.current === intent.token) return
    const week = weeks.find(week => week.days.some(day => day.serverDayId === intent.planDayId))
    const day = week?.days.find(day => day.serverDayId === intent.planDayId)
    if (!week || !day) return
    handledDayIntent.current = intent.token
    if (intent.highlightOnly) {
      setEditingDay(null)
      setVisibleWeek(week.num)
      setDayFlash(intent)
      return
    }
    if (intent.openShift) {
      setShiftTarget({ dayId: intent.planDayId, anchor: () => weeksRef.current?.querySelector('.block-cell.is-editing .block-edit-head') })
    }
    const row = day.rows.find(r => intent.planExerciseId != null && r.serverRowId === intent.planExerciseId)
    setVisibleWeek(week.num)
    setDaySelection(singleDaySelection({ wnum: week.num, dow: day.dow }))
    setRowSelection(singleRowSelection(row ? { wnum: week.num, dow: day.dow, rowId: row.id } : null))
    setCellSelection(null)
    setEditingDay({ wnum: week.num, dow: day.dow })
    setSel({ wnum: week.num, dow: day.dow })
    const timer = window.setTimeout(() => {
      const element = row
        ? [...(weeksRef.current?.querySelectorAll<HTMLElement>('[data-rowid]') ?? [])].find(el => el.dataset.rowid === row.id)
        : weeksRef.current?.querySelector(`[data-block-day-id="${intent.planDayId}"]`)
      element?.scrollIntoView?.({ block: 'center', inline: 'nearest' })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [props.dayIntent, weeks, setVisibleWeek])

  // ---- global drag (column resize) + pan ----
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current
      if (d) {
        const dx = e.clientX - d.startX
        const w = Math.max(COL_MIN[d.col], Math.round(d.startW + dx))
        setColW((prev) => {
          const next = prev.map((c) => ({ ...c }))
          next[d.dow][d.col] = w
          return next
        })
        return
      }
      const p = panRef.current, sc = scrollerRef.current
      if (p && sc) { sc.scrollLeft = p.sl - (e.clientX - p.x); sc.scrollTop = p.st - (e.clientY - p.y) }
    }
    const onUp = () => {
      if (dragRef.current) { dragRef.current.el.classList.remove('dragging'); dragRef.current = null; document.body.style.cursor = '' }
      if (panRef.current) {
        panRef.current = null
        const scroller = scrollerRef.current
        scroller?.classList.remove('panning')
        if (scroller) {
          scroller.style.scrollSnapType = 'none'
        }
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
  }, [])

  // ---- horizontal wheel/trackpad + middle-mouse pan ----
  useEffect(() => {
    const sc = scrollerRef.current
    if (!sc) return
    const onWheel = (e: WheelEvent) => {
      if (!e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      e.preventDefault()
      sc.scrollLeft += e.deltaY
    }
    const onDown = (e: MouseEvent) => {
      if (e.button !== 1) return
      e.preventDefault()
      panRef.current = { x: e.clientX, y: e.clientY, sl: sc.scrollLeft, st: sc.scrollTop }
      sc.classList.add('panning')
      sc.style.scrollSnapType = 'none'
    }
    sc.addEventListener('wheel', onWheel, { passive: false })
    sc.addEventListener('mousedown', onDown)
    return () => {
      sc.removeEventListener('wheel', onWheel)
      sc.removeEventListener('mousedown', onDown)
    }
  }, [])

  // ---- handlers ----
  const handleResizeStart = (dow: number, col: ColKey, e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    el.classList.add('dragging')
    dragRef.current = { dow, col, startX: e.clientX, startW: colW[dow][col], el }
    document.body.style.cursor = 'col-resize'
  }

  const handleSelect = (wnum: number, dow: number) => {
    const target = { wnum, dow }
    setSel(target)
    setDaySelection(singleDaySelection(target))
    setRowSelection(singleRowSelection(null))
    setCellSelection(null)
    setPop((p) => ({ ...p, visible: false }))
  }
  const gridItems = useMemo<GridSelectionItem[]>(() => displayWeeks.flatMap(week => week.days.flatMap(day => {
    const target = { wnum: week.num, dow: day.dow }
    if (!daySelection.days.has(planDayKey(target))) return []
    const rowIds = day.rows.filter(row => selectedRowIds.has(row.id)).map(row => row.id)
    return [rowIds.length ? { ...target, rowIds } : target]
  })), [displayWeeks, daySelection.days, selectedRowIds])

  const latestGridItems = useRef(gridItems)
  latestGridItems.current = gridItems
  const selectGrid = (items: GridSelectionItem[], keepEditor = false) => {
    latestGridItems.current = items
    const anchor = items.length ? { wnum: items[0].wnum, dow: items[0].dow } : null
    const first = items.find(item => item.rowIds?.length)
    setSel(anchor)
    setDaySelection({ anchor, days: new Set(items.map(planDayKey)), grid: !!anchor })
    setRowSelection(first ? {
      anchor: { wnum: first.wnum, dow: first.dow, rowId: first.rowIds![0] },
      rowIds: new Set(items.flatMap(item => item.rowIds ?? [])),
    } : singleRowSelection(null))
    setCellSelection(null)
    setPop(current => ({ ...current, visible: false }))
    if (!keepEditor && (!anchor || items.length !== 1 || !editingDay || planDayKey(editingDay) !== planDayKey(anchor))) setEditingDay(null)
  }

  const handleDayClick = (wnum: number, dow: number, event: React.MouseEvent) => {
    if (suppressDayClickRef.current) return
    const target = { wnum, dow }
    const toggle = event.metaKey || event.ctrlKey
    if (!toggle && !event.shiftKey) {
      handleSelect(wnum, dow)
      return
    }

    const items = new Map(gridItems.map(item => [planDayKey(item), item]))
    if (event.shiftKey && daySelection.anchor) {
      for (const day of planDaysInRange(latestWeeks.current, daySelection.anchor, target)) items.set(planDayKey(day), day)
    } else {
      const key = planDayKey(target)
      if (toggle && items.has(key) && !items.get(key)?.rowIds) items.delete(key)
      else items.set(key, target)
    }
    const anchor = daySelection.anchor && items.get(planDayKey(daySelection.anchor))
    if (anchor) items.delete(planDayKey(anchor))
    selectGrid(anchor ? [anchor, ...items.values()] : [...items.values()])
  }
  const handleDayMoveStart = (wnum: number, day: DayCol, e: React.MouseEvent) => {
    if (e.button !== 0 || dayMoveDisabledReason(day, dayMoveLocked)) return
    if ((e.target as HTMLElement).closest('button')) return

    dayMoveCleanupRef.current?.()
    const startX = e.clientX
    const startY = e.clientY
    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect
    let active = false
    let currentTarget: { wnum: number; dow: number; valid: boolean } | null = null

    const resolveTarget = (clientX: number, clientY: number) => {
      const targetEl = document.elementsFromPoint(clientX, clientY)
        .map((element) => element.closest<HTMLElement>('.day[data-dow]'))
        .find((element): element is HTMLElement => element != null)
      const weekEl = targetEl?.closest<HTMLElement>('.weekband[data-wnum]')
      const targetWnum = Number(weekEl?.dataset.wnum)
      const targetDow = Number(targetEl?.dataset.dow)
      if (!targetEl || !weeksRef.current?.contains(targetEl) || !Number.isInteger(targetWnum) || !Number.isInteger(targetDow)) return null
      const targetDay = latestWeeks.current.find((week) => week.num === targetWnum)
        ?.days.find((candidate) => candidate.dow === targetDow)
      const sourceRows = latestWeeks.current.find((week) => week.num === wnum)
        ?.days.find((candidate) => candidate.dow === day.dow)?.rows.length ?? 0
      const valid = targetWnum === wnum && targetDow !== day.dow
        && !!targetDay && !dayMoveDisabledReason(targetDay, false)
        && (sourceRows > 0 || targetDay.rows.length > 0)
      return { wnum: targetWnum, dow: targetDow, valid }
    }

    const syncTarget = (clientX: number, clientY: number) => {
      currentTarget = resolveTarget(clientX, clientY)
      setDayMoveVisual({
        fromWnum: wnum,
        fromDow: day.dow,
        targetWnum: currentTarget?.wnum ?? null,
        targetDow: currentTarget?.dow ?? null,
        targetValid: currentTarget?.valid ?? false,
      })
      document.body.style.cursor = currentTarget?.valid ? 'grabbing' : 'not-allowed'
    }

    const cleanup = (updateVisual = true) => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onBlur)
      if (active) {
        document.body.style.cursor = previousCursor
        document.body.style.userSelect = previousUserSelect
      }
      if (updateVisual) setDayMoveVisual(null)
      if (dayMoveCleanupRef.current === cleanup) dayMoveCleanupRef.current = null
    }

    const onMove = (event: MouseEvent) => {
      // A mouseup outside the browser window never reaches us; the next move
      // with no pressed button means the drag is already over — abort cleanly.
      if (event.buttons === 0) {
        cleanup()
        if (active) window.setTimeout(() => { suppressDayClickRef.current = false }, 0)
        return
      }
      if (!active) {
        if (Math.hypot(event.clientX - startX, event.clientY - startY) < DAY_MOVE_THRESHOLD) return
        active = true
        suppressDayClickRef.current = true
        document.body.style.userSelect = 'none'
      }
      event.preventDefault()
      syncTarget(event.clientX, event.clientY)
    }

    const onUp = async (event: MouseEvent) => {
      if (active) {
        event.preventDefault()
        syncTarget(event.clientX, event.clientY)
      }
      cleanup()
      if (active) window.setTimeout(() => { suppressDayClickRef.current = false }, 0)
      if (active && currentTarget?.valid) {
        const sourceWeek = latestWeeks.current.find((week) => week.num === wnum)
        const sourceDay = sourceWeek?.days.find((candidate) => candidate.dow === day.dow)
        const targetDay = sourceWeek?.days.find((candidate) => candidate.dow === currentTarget!.dow)
        if (sourceWeek && sourceDay && targetDay && !dayMoveDisabledReason(sourceDay, false)) {
          const confirmed = (!sourceDay.shiftBadge && !targetDay.shiftBadge)
            || await confirmDateMove()
          if (confirmed) {
            const swapped = !isRestDay(targetDay)
            const displayedMovedWeek = moveDayInWeek(sourceWeek, day.dow, currentTarget.dow)
            setWeeksWithHistory((previous) => {
              const index = previous.findIndex((week) => week.num === wnum)
              if (index < 0) return previous
              const movedWeek = moveDayInWeek(previous[index], day.dow, currentTarget!.dow)
              if (movedWeek === previous[index]) return previous
              const next = [...previous]
              next[index] = movedWeek
              return next
            })
            handleSelect(wnum, currentTarget.dow)
            const movedTarget = displayedMovedWeek.days.find((candidate) => candidate.dow === currentTarget!.dow)!
            notify(swapped
              ? S.editor.swappedDays(dayDisplay(sourceWeek, sourceDay), dayDisplay(sourceWeek, targetDay))
              : S.editor.movedDay(dayDisplay(sourceWeek, sourceDay), dayDisplay(displayedMovedWeek, movedTarget)))
          }
        }
      }
    }

    const onBlur = () => {
      cleanup()
      if (active) window.setTimeout(() => { suppressDayClickRef.current = false }, 0)
    }

    dayMoveCleanupRef.current = cleanup
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onBlur)
  }
  const handleSelectRow = (
    wnum: number,
    dow: number,
    rowId: string,
    modifiers: RowSelectionModifiers = { toggle: false, range: false },
  ) => {
    setSel({ wnum, dow })
    setDaySelection(singleDaySelection({ wnum, dow }))
    const target = { wnum, dow, rowId }
    setRowSelection((current) => {
      const anchor = current.anchor
      const sameDay = anchor?.wnum === wnum && anchor.dow === dow
      if (!sameDay || (!modifiers.toggle && !modifiers.range)) return singleRowSelection(target)

      const day = latestDisplayWeeks.current.find((week) => week.num === wnum)?.days.find((item) => item.dow === dow)
      if (!day) return singleRowSelection(target)
      const displayRows = orderRowsForDisplay(day.rows, rowTier)
      if (modifiers.range && anchor) {
        const anchorIndex = displayRows.findIndex((row) => row.id === anchor.rowId)
        const targetIndex = displayRows.findIndex((row) => row.id === rowId)
        if (anchorIndex < 0 || targetIndex < 0) return singleRowSelection(target)
        const [start, end] = anchorIndex <= targetIndex
          ? [anchorIndex, targetIndex]
          : [targetIndex, anchorIndex]
        return { anchor, rowIds: new Set(displayRows.slice(start, end + 1).map((row) => row.id)) }
      }

      const rowIds = new Set(current.rowIds)
      if (rowIds.has(rowId)) rowIds.delete(rowId)
      else rowIds.add(rowId)
      if (rowIds.size === 0) return singleRowSelection(null)
      if (rowId !== anchor?.rowId || rowIds.has(rowId)) return { anchor, rowIds }
      const nextAnchor = displayRows.find((row) => rowIds.has(row.id))
      return nextAnchor
        ? { anchor: { wnum, dow, rowId: nextAnchor.id }, rowIds }
        : singleRowSelection(null)
    })
    setCellSelection((current) => (
      current?.weekNumber === wnum && current.dow === dow && current.rowId === rowId
        ? current
        : null
    ))
    setPop((p) => ({ ...p, visible: false }))
  }
  const handleSelectCell = (
    wnum: number,
    dow: number,
    rowId: string,
    field: PlanCellField,
    setIndex?: number, segmentIndex?: number,
  ) => {
    const selection = { weekNumber: wnum, dow, rowId, field, setIndex, segmentIndex }
    setSel({ wnum, dow })
    setDaySelection(singleDaySelection({ wnum, dow }))
    setRowSelection((current) => (
      current.anchor?.wnum === wnum
      && current.anchor.dow === dow
      && current.rowIds.has(rowId)
        ? current
        : singleRowSelection({ wnum, dow, rowId })
    ))
    setCellSelection(selection)
  }
  const positionPopAt = (el: HTMLElement, wnum: number, dow: number, rowId: string, query: string) => {
    const root = props.embedded ? rootRef.current?.closest<HTMLElement>('.plan-editor') : rootRef.current
    if (!root) return
    const r = el.getBoundingClientRect(), rr = root.getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left - rr.left, root.clientWidth - 256))
    let top = r.bottom - rr.top + 2
    if (top + 260 > root.clientHeight) top = r.top - rr.top - 260
    setPop({ visible: true, x: left, y: top, wnum, dow, rowId, query })
  }
  // Pending blur timers keyed per row: resuming edit on the same row must cancel its
  // pending auto-bind/hide, or the stale callback races the new editing session.
  // A name edit temporarily unbinds the row. Keep the previous exercise for same-lift phases.
  const editedNames = useRef(new Map<string, string | null>())
  const blurTimersRef = useRef(new Map<string, number>())
  const blurTimerKey = (wnum: number, dow: number, rowId: string) => `${wnum}:${dow}:${rowId}`
  const cancelPendingBlur = (wnum: number, dow: number, rowId: string) => {
    const key = blurTimerKey(wnum, dow, rowId)
    const pending = blurTimersRef.current.get(key)
    if (pending !== undefined) {
      window.clearTimeout(pending)
      blurTimersRef.current.delete(key)
    }
  }
  useEffect(() => {
    const timers = blurTimersRef.current
    return () => timers.forEach((id) => window.clearTimeout(id))
  }, [])
  const handleNameFocus = (wnum: number, dow: number, rowId: string, name: string, el: HTMLElement) => {
    cancelPendingBlur(wnum, dow, rowId)
    setActiveIndex(0)
    // The picker drops over the sets × reps line right below the name, so it opens only once the coach
    // types (David 2026-12-08). An empty name never rendered it anyway: the popover needs a query.
    if (name.trim()) return
    positionPopAt(el, wnum, dow, rowId, name)
  }
  const handleNameChange = (wnum: number, dow: number, rowId: string, value: string, el: HTMLElement) => {
    cancelPendingBlur(wnum, dow, rowId)
    const key = blurTimerKey(wnum, dow, rowId)
    if (!editedNames.current.has(key)) {
      const row = latestWeeks.current.find(w => w.num === wnum)?.days.find(d => d.dow === dow)?.rows.find(r => r.id === rowId)
      editedNames.current.set(key, row?.exerciseId ?? null)
    }
    editRow(wnum, dow, rowId, (r) => ({ ...r, name: value, nameEn: null, exerciseId: null, ku: false, custom: false }))
    setActiveIndex(0)
    positionPopAt(el, wnum, dow, rowId, value)
  }

  // Editor edits/bindings opt into Q7; sheet import applies the same gate when binding rows.
  const classifyEditedRow = (row: ExerciseRow): ExerciseRow => {
    const weightChoice = editingWeights.get(row.id)
    if (row.topSetDrop || row.pctAnchor === 'top_set' || row.pctAnchor === 'e1rm') return row
    if (props.templateMode || !freeWeightEnabled() || (weightChoice && weightChoice !== 'new') || row.weightModeSelected
      || (!row.autoLoadMode && (row.mode === 'bodyweight' || row.weightMode === 'free_weight'))
      || row.aux || !row.exerciseId
      || row.boxes.length === 0 || !isValidReps(row.reps)
      || row.weightRange || rowWeightBoxes(row).some(box => !box.empty && box.val.trim() !== '')) return row
    const intensity = rowIntensity(row)
    if (intensity && !isSingleValueIntensity(intensity)) return row
    const bodyweight = !intensity && props.exerciseIndex?.equipmentById(row.exerciseId).includes('bodyweight')
    return bodyweight ? { ...row, mode: 'bodyweight', weightMode: 'uniform', autoLoadMode: true, bodyweightIntensity: true }
      : { ...row, mode: 'kg', weightMode: 'free_weight', autoLoadMode: true }
  }

  function normalizeLift(row: ExerciseRow, previous: ExerciseRow) {
    const choice = liftChoice(props.exerciseIndex, row)
    for (const [i, part] of prescriptionRows(row).entries()) {
      if (choice !== 'select' && part.pctLift !== undefined) {
        row = editSegment(row, i, current => ({ ...current, pctLift: undefined }))
      } else if (choice === 'select' && row.exerciseId !== previous.exerciseId && part.pctLift === undefined
        && part.pctAnchor !== 'top_set' && rowIntensity(part)?.mode === 'pct' && part.weightMode !== 'free_weight') {
        row = editSegment(row, i, current => ({ ...current, pctLift: null }))
      }
    }
    return row
  }

  const bindRowAt = (
    target: { wnum: number; dow: number; rowId: string },
    exerciseId: string,
    name: string,
    custom: boolean,
    knownType: ExerciseResponse['exercise_type'] | null = null,
    nameEn?: string | null,
  ) => {
    // Backfill is_main_lift from the catalog tier so manually picked rows persist
    // the same flag the xlsx-import path infers (main lift or variation → true).
    // knownType covers just-created customs the index hasn't picked up yet.
    const key = blurTimerKey(target.wnum, target.dow, target.rowId)
    const previousId = editedNames.current.get(key)
    editedNames.current.delete(key)
    const tier = knownType ?? props.exerciseIndex?.typeById(exerciseId) ?? null
    setWeeksWithHistory((prev) => prev.map((wk) => wk.num !== target.wnum ? wk : {
      ...wk,
      days: wk.days.map((d) => d.dow !== target.dow ? d : {
        ...d, rows: d.rows.map((r) => r.id === target.rowId && !r.hasLogs
          ? normalizeLift(classifyEditedRow({
              ...r, ...(r.exerciseId !== exerciseId ? {planTarget:undefined} : {}),
              ...tempoEditor.bind({ ...r, exerciseId: r.exerciseId ?? previousId ?? null },
                { id:exerciseId, name, nameEn }),
              exerciseId, name, nameEn, ku: !custom, custom, isMain: tier ? tier !== 'accessory' : r.isMain,
            }), r)
          : r),
      }),
    }))
  }
  const handleNameBlur = (wnum: number, dow: number, rowId: string) => {
    cancelPendingBlur(wnum, dow, rowId)
    const key = blurTimerKey(wnum, dow, rowId)
    const id = window.setTimeout(() => {
      blurTimersRef.current.delete(key)
      const row = latestWeeks.current.find((wk) => wk.num === wnum)
        ?.days.find((day) => day.dow === dow)
        ?.rows.find((item) => item.id === rowId)
      if (editedNames.current.has(key) && row && !row.exerciseId && row.name.trim()) {
        // Strict resolver only: fuzzy inference is for import/paste, never for silent auto-bind.
        const resolved = props.exerciseIndex && splitTempoName(row.name,props.exerciseIndex)?.exercise
        if (resolved) {
          props.exerciseIndex?.bump(resolved.id)
          bindRowAt({ wnum, dow, rowId }, resolved.id, resolved.name, resolved.created_by_coach_id != null, null, resolved.name_en)
        }
      }
      setPop((current) => current.wnum === wnum && current.dow === dow && current.rowId === rowId
        ? { ...current, visible: false }
        : current)
    }, 160)
    blurTimersRef.current.set(key, id)
  }
  const editRow = (wnum: number, dow: number, rowId: string, updater: (r: ExerciseRow) => ExerciseRow) => {
    if (measured.current) observation.row.current = rowId
    setWeeksWithHistory(prev => {
      const find = (weeks: Week[]) => weeks.find(w => w.num === wnum)?.days.find(d => d.dow === dow)?.rows.find(r => r.id === rowId)
      const before = find(prev)
      const updated = prev.map((wk) => wk.num !== wnum ? wk : {
        ...wk,
        days: wk.days.map((d) => d.dow !== dow ? d : {
          ...d,
          rows: d.rows.map((r) => {
            if (r.id !== rowId || r.hasLogs) return r
            const edited = normalizeLift(updater(materializeIntensityRow(r)), r)
            const next = edited.backoffs !== r.backoffs || edited.note !== r.note ? edited : classifyEditedRow(edited)
            // Templates carry a single review flag per exercise, without a set index.
            if (props.templateMode && next.importDoubts?.length && prescriptionRows(next).every(part => {
              const mode = rowIntensity(part)?.mode
              return (mode === 'pct' || mode === 'rpe') && part.boxes.length > 0
                && rowIntensityBoxes(part).every(b => !b.empty && isValidIntensityValue(mode, b.val))
            })) {
              return {...next,importDoubts:undefined}
            }
            return next
          }),
        }),
      })
      const after = find(updated)
      return before && after ? followSetEdits(before, after, updated) : updated
    })
  }
  const deleteRow = (wnum: number, dow: number, rowId: string) => {
    setWeeksWithHistory((prev) => prev.map((wk) => wk.num !== wnum ? wk : {
      ...wk,
      days: wk.days.map((d) => {
        if (d.dow !== dow) return d
        const removed = d.rows.find((r) => r.id === rowId && !r.hasLogs)
        if (!removed) return d
        const released = new Set(d.releasedSortOrders ?? [])
        if (removed.serverSortOrder != null) released.add(removed.serverSortOrder)
        return {
          ...d,
          ...(props.restDaysEnabled ? { dayType: d.dayType ?? 'training' as const, rest: d.dayType === 'rest' } : {}),
          ...(props.templateMode && d.rows.length === 1 ? {dayType: undefined, rest: true} : {}),
          releasedSortOrders: [...released].sort((a, b) => a - b),
          rows: d.rows.filter((r) => r.id !== rowId),
        }
      }),
    }))
    setPop((p) => (p.rowId === rowId ? { ...p, visible: false } : p))
    setCellSelection((cell) => (
      cell?.weekNumber === wnum && cell.dow === dow && cell.rowId === rowId ? null : cell
    ))
  }
  const classifyExercise = useCallback((id: string) => props.exerciseIndex?.classificationById(id) ?? null, [props.exerciseIndex])
  const renderCapacity = useCallback((week: Week, previous?: Week) => isEmbedded ? null
    : <WeekCapacity week={week} previous={previous} classify={classifyExercise} />, [classifyExercise, isEmbedded])

  const weekBandBadge = useCallback((row: ExerciseRow): WeekBandBadge | null => {
    const metadata = row.exerciseId ? props.exerciseIndex?.bandMetadataById(row.exerciseId) : null
    if (metadata && metadata.exercise_type !== 'accessory' && metadata.main_lift_family) {
      const labels = S.editor.liftBadges
      return { label: labels[metadata.main_lift_family], tone: metadata.main_lift_family }
    }
    const primaryMuscle = metadata?.muscle_groups[0]
    if (metadata?.exercise_type === 'accessory' && primaryMuscle) {
      return { label: MUSCLE_LABEL[primaryMuscle], tone: 'muscle' }
    }
    return null
  }, [props.exerciseIndex])

  const reorderRow = (
    wnum: number,
    dow: number,
    dragRowId: string,
    targetRowId: string,
    position: 'before' | 'after',
  ) => {
    if (dragRowId === targetRowId) return
    setWeeksWithHistory((prev) => (
      reorderRowsInWeek(prev, rowTier, wnum, dow, dragRowId, targetRowId, position) ?? prev
    ))
    setSel({ wnum, dow })
    setDaySelection(singleDaySelection({ wnum, dow }))
    setRowSelection(singleRowSelection({ wnum, dow, rowId: dragRowId }))
    setPop((p) => ({ ...p, visible: false }))
  }

  // Changing tier can remount the row. Consume the pick when the popover
  // closes, even if the binding didn't change weeks.
  const pickedName = useRef<PlanCellSelection | null>(null)
  useLayoutEffect(() => {
    if (!pickedName.current) return
    const input = findPlanCell(weeksRef.current, pickedName.current)?.querySelector('input')
    pickedName.current = null
    if (input) focusNameEnd(input)
  }, [pop.visible])

  const onPickHit = (hit: ExerciseHit) => {
    pickedName.current = { weekNumber: pop.wnum, dow: pop.dow, rowId: pop.rowId, field: 'name' }
    props.exerciseIndex?.bump(hit.id)
    bindRowAt({ wnum: pop.wnum, dow: pop.dow, rowId: pop.rowId }, hit.id, hit.name, !!hit.custom, null, hit.name_en)
    setPop((p) => ({ ...p, visible: false }))
  }
  // Seed the create dialog's 分类 from the section the blank row lives in, so a
  // row added under 主项及变式 defaults to a main-lift variation.
  const tierOfTarget = (target: RowTarget | null): 'main' | 'aux' | undefined => {
    if (!target) return undefined
    const row = weeks.find((wk) => wk.num === target.wnum)
      ?.days.find((d) => d.dow === target.dow)
      ?.rows.find((r) => r.id === target.rowId)
    return row ? rowTier(row) : undefined
  }
  const openCreateExercise = (initialName = '', bindTarget: RowTarget | null = null) => {
    if (!props.onCreateExercise) return
    setCreateExerciseError('')
    setCreateExercise({ open: true, initialName, bindTarget })
  }
  const closeCreateExercise = () => {
    if (creatingExercise) return
    setCreateExercise((s) => ({ ...s, open: false }))
    setCreateExerciseError('')
  }
  const onCreateCustom = async (name: string) => {
    const target = { wnum: pop.wnum, dow: pop.dow, rowId: pop.rowId }
    setPop((p) => ({ ...p, visible: false }))
    openCreateExercise(name, target)
  }
  const submitCreateExercise = async (input: CreateCustomExerciseInput) => {
    if (!props.onCreateExercise || creatingExercise) return
    setCreatingExercise(true)
    setCreateExerciseError('')
    try {
      const e = await props.onCreateExercise(input)
      // Only a create that actually lands in a plan row counts as usage — the toolbar
      // "new exercise" flow (bindTarget null) just adds to the catalog.
      if (createExercise.bindTarget) {
        const createdType = input.exerciseType === 'main_lift_variation' && input.mainLiftFamily != null
          ? 'main_lift_variation' as const
          : 'accessory' as const
        bindRowAt(createExercise.bindTarget, e.id, e.name, true, createdType)
        props.exerciseIndex?.bump(e.id)
      }
      notify(S.editor.exerciseCreated(e.name))
      setCreateExercise({ open: false, initialName: '', bindTarget: null })
    } catch (e) {
      const code = e instanceof ApiException ? e.code : ''
      setCreateExerciseError(code ? S.editor.createFailedCode(code) : S.editor.createFailedRetry)
    } finally {
      setCreatingExercise(false)
    }
  }

  const useExistingFromCreate = (hit: ExerciseHit) => {
    props.exerciseIndex?.bump(hit.id)
    if (createExercise.bindTarget) {
      bindRowAt(createExercise.bindTarget, hit.id, hit.name, !!hit.custom, null, hit.name_en)
    }
    setCreateExercise({ open: false, initialName: '', bindTarget: null })
    setCreateExerciseError('')
  }

  // Only a Tab from tempo to sets may retrace that step. A cross-row landing
  // on sets must still reverse straight to the previous prescription.
  const fromTempo = useRef<HTMLElement | null>(null)
  const historyVideoOpen = useRef(false)
  const handleNameKeyDown = (
    wnum: number,
    dow: number,
    rowId: string,
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    // The video layer owns Escape before the name picker while it is open.
    if (event.key === 'Escape' && historyVideoOpen.current) return
    if (event.nativeEvent.isComposing || event.keyCode === 229 || nameComposingRef.current) return
    if (!pop.visible || pop.wnum !== wnum || pop.dow !== dow || pop.rowId !== rowId || !pop.query.trim()) return
    const hits = editorHits(props.exerciseIndex,pop.query)
    const selectableCount = hits.length + (props.onCreateExercise ? 1 : 0)
    if (event.key === 'Escape') {
      event.preventDefault()
      setPop((current) => ({ ...current, visible: false }))
      return
    }
    if (selectableCount === 0) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const direction = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((current) => (current + direction + selectableCount) % selectableCount)
      return
    }
    if (event.key !== 'Enter' && (event.key !== 'Tab' || event.shiftKey)) return
    event.preventDefault()
    const selectedIndex = Math.min(activeIndex, selectableCount - 1)
    const hit = hits[selectedIndex]
    if (hit) onPickHit(hit)
    else if (props.onCreateExercise && selectedIndex === hits.length) void onCreateCustom(pop.query.trim())
  }

  const patchSelDay = (updater: (d: DayCol) => DayCol) => {
    if (!sel) return
    setWeeksWithHistory((prev) => prev.map((wk) => wk.num !== sel.wnum ? wk : {
      ...wk, days: wk.days.map((d) => d.dow !== sel.dow ? d : updater(d)),
    }))
  }

  const selectedDaysValue = useCallback(() => weeks.flatMap((week) => (
    week.days
      .filter((day) => daySelection.days.has(planDayKey({ wnum: week.num, dow: day.dow })))
      .map((day) => ({ wnum: week.num, weekNum2: week.num2, day }))
  )).sort((left, right) => (
    absoluteDayIndex({ wnum: left.wnum, dow: left.day.dow })
      - absoluteDayIndex({ wnum: right.wnum, dow: right.day.dow })
  )), [daySelection.days, weeks])

  const [cut, setCut] = useState<{
    content: EditorClipboard; sources: GridSelectionItem[]; revision: number
    plan?: string | null; student?: string | null
  } | null>(null)
  const [pastePrompt, setPastePrompt] = useState<PastePrompt | null>(null)
  const pendingCut = cut && cut.revision === mutation.current && cut.content === clipboardStore.read()
    && cut.plan === props.currentPlanId && cut.student === props.studentId ? cut : null

  // Moving between the two concurrently mounted cycles demotes a cut to a copy.
  useEffect(() => {
    if (props.embedded ? !props.embedded.active : previousActive) setCut(null)
  }, [props.embedded?.active, previousActive])
  const pasteRequest = useRef(0)
  useLayoutEffect(() => () => { pasteRequest.current++ },
    [props.currentPlanId, props.studentId, props.embedded?.active, previousActive, readOnly, daySelection, rowSelection])

  const [sessionKey] = useState(newRowKey)
  const clipboardScope = JSON.stringify([props.studentId, props.currentPlanId ?? sessionKey, props.templateMode])
  const copyGrid = (moving: boolean, items = gridItems) => {
    pasteRequest.current++
    setCut(null)
    const encoded = encodeGridClipboard(weeks, items, moving, rowTier, showRestDays)
    if (!encoded) return
    const { content } = encoded
    content.scope = clipboardScope
    clipboardStore.write(content)
    copied(content)
    if (!moving) showToast({ kind: 'copy' })
    else {
      if (toast?.kind === 'copy') clearToast()
      setCut({ ...encoded, revision: mutation.current, plan: props.currentPlanId, student: props.studentId })
      selectGrid([])
    }
    try { void navigator.clipboard?.writeText(content.text).catch(() => {}) } catch { /* internal clipboard still works */ }
  }

  const pasteDay = useCallback((day: DayCol, source: DayClipboard, prefix: string, copy: (row: ExerciseRow) => ExerciseRow): DayCol => {
    if (blockDayDeletionLocked(day) && source.dayType === 'rest' && day.dayType !== 'rest') return day
    const replaced = replaceUnlockedRows(day, source.rows, prefix, copy)
    return { ...replaced,
      warmupOverrides: day.warmupFrozen ? day.warmupOverrides : props.templateMode ? undefined : normalizeOverrides(source.warmupOverrides),
      dayType: source.dayType ?? (props.restDaysEnabled ? 'training' : undefined), rest: source.dayType === 'rest' }
  }, [props.restDaysEnabled, props.templateMode])

  // A save may assign an ID while the question is open. Follow the same
  // source through that response, never a replacement at the same address.
  const resolveDeletion = useEditorEvent((weekNumber: number, source: DayCol): TrackedDayDeletion | 'locked' | null => {
    const day = latestWeeks.current.find(week => week.num === weekNumber)?.days.find(day => day.dow === source.dow)
    if (!day || !isBlockOccupiedDay(day)) return null
    const sourceToken = daySourceToken(source.rows)
    if (sourceToken !== daySourceToken(day.rows) && !(source.serverDayId && source.serverDayId === day.serverDayId)) return null
    if (blockDayDeletionLocked(day) || (day.serverDayId && studentAddedByDay.get(day.serverDayId)?.length)) return 'locked'
    return { weekNumber, dow: day.dow, id: day.serverDayId ?? null, sourceToken: daySourceToken(day.rows) }
  })

  const placeDays = useCallback(async (sources: DayPlacementSource[], anchor: Sel, confirmText: (occupied: number) => string,
    resultText: (placed: number, skipped: number, requiredWeeks: number) => string, onPlaced: () => void) => {
    if (!props.restDaysEnabled && sources.some(source => source.dayType === 'rest')) {
      notify(S.editor.restUnavailable)
      return
    }
    const { requiredWeeks, inRange, skipped } = placePlanDayOffsets(sources, anchor, weeks)
    if (!inRange.length) {
      notify(formatTranslatedDaysPasteStatus(0, skipped))
      return
    }
    const targetDay = ({ wnum, dow }: Sel) => weeks.find(week => week.num === wnum)?.days.find(day => day.dow === dow)
    const occupied = inRange.filter(({ target }) => {
      const day = targetDay(target)
      return day && (day.rows.length > 0 || isBlockTrainingDay(day))
    }).length
    if (occupied && !await ask(confirmText(occupied), S.editor.pasteOverwrite, { danger: true })) return

    // Copying an unused slot removes its destination card. The save adapter needs
    // explicit deletion intent for empty server cards, just as it does for Delete day.
    const deleted: TrackedDayDeletion[] = []
    const replacements = inRange.filter(({ source, target }) => {
      if (!source.unused) return true
      const day = targetDay(target)
      if (!day || !isBlockOccupiedDay(day)) return false
      const deletion = resolveDeletion(target.wnum, day)
      if (deletion === 'locked') return true
      if (deletion) deleted.push(deletion)
      return false
    })
    setWeeksWithHistory(prev => {
      const resized = requiredWeeks > prev.length ? resizeWeeksForCount(prev, requiredWeeks, currentPlanStart.current ?? isoDate(new Date())) : prev
      const cleared = deleted.reduce((result, day) => deleteBlockDay(result, day.weekNumber, day.dow), resized)
      const copy = copyToWeeks(replacements.flatMap(p => p.source.rows), prev.map(sortedWeek), () => anchor.wnum)
      return applyPlanDayPlacements(cleared, replacements, (day, source) => source.unused
        ? { ...replaceUnlockedRows(day, []), rest: day.rest }
        : pasteDay(day, source, `paste-day-${source.offset}`, copy))
    }, deleted)
    setRowSelection(singleRowSelection(null))
    setCellSelection(null)
    notify(resultText(inRange.length, skipped, requiredWeeks))
    onPlaced()
  }, [ask, pasteDay, sortedWeek, props.restDaysEnabled, notify, resolveDeletion, setWeeksWithHistory, weeks])

  const pasteGrid = async () => {
    if (!sel || readOnly || pastePrompt) return
    const request = ++pasteRequest.current
    const revision = mutation.current
    const clipboard = clipboardStore.read()
    const stale = () => request !== pasteRequest.current || revision !== mutation.current
      || clipboard !== clipboardStore.read() || suspendedRef.current
    let external: ExerciseRow[] | null = null
    try {
      const text = await navigator.clipboard?.readText()
      if (text && text.replace(/\r/g, '') !== (clipboard?.text ?? '').replace(/\r/g, '')) {
        external = parseClipboardRows(text, props.exerciseIndex)
      }
    } catch { /* session clipboard is also available without browser permissions */ }
    if (stale()) return
    const sources: ClipboardDay[] = external ? [{ offset: 0, partial: true, rows: external }]
      : !clipboard ? [] : clipboard.kind === 'days' ? clipboard.days
      : [{ offset: 0, partial: clipboard.kind === 'row', rows: clipboard.rows, dayType: clipboard.dayType, warmupOverrides: clipboard.warmupOverrides }]
    if (!sources.length) { notify(S.editor.nothingToPaste); return }
    if (!props.restDaysEnabled && sources.some(source => source.dayType === 'rest')) {
      notify(S.editor.restUnavailable)
      return
    }
    const { requiredWeeks, inRange, skipped } = placePlanDayOffsets(sources, sel, weeks)
    const occupied: PastePrompt['days'] = []
    const placements = inRange.filter(({ target, source }) => {
      const day = weeks.find(w => w.num === target.wnum)?.days.find(d => d.dow === target.dow)
      if (!day) return true
      // Recorded training cannot be turned into a rest day (or vice versa).
      if (blockDayDeletionLocked(day) && (day.dayType === 'rest') !== (source.dayType === 'rest')) return false
      if (!source.partial && (day.rows.length || (source.dayType === 'rest' && isBlockTrainingDay(day)))) {
        occupied.push({ week: target.wnum, label: day.dowLabel, count: day.rows.filter(row => !row.hasLogs).length })
      }
      return true
    })
    if (!placements.length) { notify(skipped ? formatTranslatedDaysPasteStatus(0, skipped) : S.editor.dayLockedForDrag); return }

    const confirm = () => {
      setPastePrompt(null)
      if (stale()) return
      const current = latestWeeks.current
      const extended = requiredWeeks > Math.max(...current.map(week => week.num))
      const resized = extended ? resizeWeeksForCount(current, requiredWeeks, currentPlanStart.current ?? isoDate(new Date())) : current
      // Clear only placed sources, before any writes. Overlapping moves read the detached clipboard.
      const removals = !external && pendingCut ? placements.map(({ source, target }) => {
        const item = pendingCut.sources[sources.indexOf(source)]
        // Keep the clicked slot until the replacement pass when moving within a day.
        const sameDay = planDayKey(item) === planDayKey(target)
        const preserveSlot = sameDay && source.partial && source.offset === 0 && selectedRow && item.rowIds
        return { target: item, source: preserveSlot
          ? { ...item, rowIds: item.rowIds?.filter(id => id !== selectedRow.rowId) }
          : item }
      }) : []
      const cleared = applyPlanDayPlacements(resized, removals, removeCutRows)
      const selection: GridSelectionItem[] = []
      const destinations = new Map(placements.flatMap(({ source, target }) =>
        source.rows.map(row => [row, target.wnum] as const)))
      const batch = [...destinations.keys()]
      const copy = removals.length ? (row: ExerciseRow) => row
        : !external && clipboard?.scope === clipboardScope
          ? copyToWeeks(batch, current.map(sortedWeek), row => destinations.get(row)!)
          : copyTargets(batch)
      const next = applyPlanDayPlacements(cleared, placements, (day, source, target) => {
        if (!source.partial) {
          selection.push(target)
          return pasteDay(day, source, `paste-day-${source.offset}`, copy)
        }
        const inserted = cloneRows(source.rows, `paste-row-${source.offset}`, copy)
        selection.push({ ...target, rowIds: inserted.map(row => row.id) })
        const targetId = source.offset === 0 ? selectedRow?.rowId : undefined
        return pasteBricks(day, inserted, targetId, rowTier)
      })
      if (!external) pasted(clipboard)
      setWeeksWithHistory(next)
      setCut(null)
      selectGrid(selection, true)
      const text = extended ? `${S.editor.pasted} · ${S.editor.pasteExtended(requiredWeeks, skipped)}`
        : skipped ? formatTranslatedDaysPasteStatus(placements.length, skipped) : S.editor.pasted
      showToast({ kind: 'paste', revision: mutation.current, text }, 4000)
    }
    if (occupied.length) setPastePrompt({ days: occupied, confirm })
    else confirm()
  }

  const restoreHistoryDayDeletions = useCallback((target: Week[], historical: TrackedDayDeletion[]) => {
    const targetDay = (weekNumber: number, dow: number) => target.find(week => week.num === weekNumber)?.days.find(day => day.dow === dow)
    // Consecutive undo/redo must retain pending removals while their days remain
    // absent, but restoring a day cancels its pending removal.
    const retained = deletedDaysRef.current.filter(deleted => {
      const day = targetDay(deleted.weekNumber, deleted.dow)
      return !day || !isBlockTrainingDay(day)
    })
    deletedDaysRef.current = [...new Map([...historical, ...retained].map(deleted => [deleted.sourceToken, deleted])).values()]
    // Undoing a day insertion is an explicit removal too. Keep its identity for
    // the existing save adapter, including an autosave response still in flight.
    for (const week of latestWeeks.current) for (const day of week.days) {
      const restored = targetDay(week.num, day.dow)
      if (!isBlockTrainingDay(day) || (restored && isBlockTrainingDay(restored)) || blockDayDeletionLocked(day)
        || (day.serverDayId && studentAddedByDay.get(day.serverDayId)?.length)) continue
      const sourceToken = daySourceToken(day.rows)
      if (!deletedDaysRef.current.some(deleted => deleted.sourceToken === sourceToken)) {
        deletedDaysRef.current.push({ id: day.serverDayId ?? null, weekNumber: week.num, dow: day.dow, sourceToken })
      }
    }
  }, [daySourceToken, studentAddedByDay])

  const undoWeeks = useCallback(() => {
    mutation.current++
    const prev = historyRef.current.pop()
    if (!prev) {
      notify(S.editor.nothingToUndo)
      return
    }
    if (daySelectionRef.current.grid) {
      setSel(null)
      setDaySelection(singleDaySelection(null))
      setRowSelection(singleRowSelection(null))
      setCellSelection(null)
    }
    measured.current?.undo()
    redoDeletedDaysRef.current = [...redoDeletedDaysRef.current.slice(-49), deletedDaysRef.current]
    restoreHistoryDayDeletions(prev, historyDeletedDaysRef.current.pop() ?? [])
    const prevStart = historyStartRef.current.pop() ?? null
    const currentStart = currentPlanStart.current
    currentPlanStart.current = prevStart
    setPlanStartDate(prevStart)
    pendingPlanStart.current = prevStart === persistedPlanStart.current ? null : prevStart
    setWeeks((current) => {
      redoRef.current = [...redoRef.current.slice(-49), current]
      redoStartRef.current = [...redoStartRef.current.slice(-49), currentStart]
      return prev
    })
    notify(S.editor.undone)
  }, [notify, restoreHistoryDayDeletions])

  const redoWeeks = useCallback(() => {
    mutation.current++
    const next = redoRef.current.pop()
    if (!next) return
    historyDeletedDaysRef.current = [...historyDeletedDaysRef.current.slice(-49), deletedDaysRef.current]
    restoreHistoryDayDeletions(next, redoDeletedDaysRef.current.pop() ?? [])
    const nextStart = redoStartRef.current.pop() ?? null
    const currentStart = currentPlanStart.current
    currentPlanStart.current = nextStart
    setPlanStartDate(nextStart)
    pendingPlanStart.current = nextStart === persistedPlanStart.current ? null : nextStart
    setWeeks((current) => {
      historyRef.current = [...historyRef.current.slice(-49), current]
      historyStartRef.current = [...historyStartRef.current.slice(-49), currentStart]
      return next
    })
    notify(S.editor.redone)
  }, [notify, restoreHistoryDayDeletions])

  const moveCellSelection = (move: PlanCellMove, current = cellSelection) => {
    const next = movePlanCell(latestDisplayWeeks.current, current, move, editingWeights)
    if (!next) return
    if ((move === 'next' || move === 'previous') && !samePlanRow(next, current)) return
    if (move === 'nextRow' || move === 'previousRow') {
      if (samePlanRow(next, current)) return
      // Keep focus and the local draft intact at the day boundary.
      if (document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-plan-cell-key]')) {
        document.activeElement.blur()
      }
    }
    if (visibleWeekRef.current !== next.weekNumber) {
      setVisibleWeek(next.weekNumber)
      window.requestAnimationFrame(() => {
        const sc = scrollerRef.current
        const slot = weeksRef.current?.querySelector<HTMLElement>(`[data-week-slot][data-wnum="${next.weekNumber}"]${blockLayout === 'by-day' ? ' .block-week-label' : ''}`)
        if (sc && slot) slot.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
      })
    }
    setEditingDay({ wnum: next.weekNumber, dow: next.dow })
    setSel({ wnum: next.weekNumber, dow: next.dow })
    setDaySelection(singleDaySelection({ wnum: next.weekNumber, dow: next.dow }))
    setRowSelection(singleRowSelection({ wnum: next.weekNumber, dow: next.dow, rowId: next.rowId }))
    setCellSelection(next)
    setPop((current) => ({ ...current, visible: false }))
    window.setTimeout(() => {
      const cell = findPlanCell(weeksRef.current, next)
      if (!cell) return
      // The model identifies the row. Only the rendered inputs distinguish
      // missing values, disabled reps and the two ends of a range.
      if (move === 'previousRow' && next.field !== 'name' && !readOnly) {
        const row = cell.closest('.exrow')
        const last = row && rowTabStops(row).at(-1)
        if (last) {
          last.focus()
          return
        }
      }
      cell.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      if (readOnly) return
      const focusTarget = cell instanceof HTMLInputElement || cell instanceof HTMLSelectElement
        ? cell
        : cell.querySelector<HTMLInputElement | HTMLSelectElement>('input:not(:disabled), select:not(:disabled)')
      focusTarget?.focus()
    }, 0)
  }

  const fillSelectedIntensityDown = () => {
    if (readOnly || !cellSelection || !['intensity', 'weight'].includes(cellSelection.field) || cellSelection.setIndex == null) return false
    const resolved = resolvePlanCell(latestDisplayWeeks.current, cellSelection)
    const fillsIntensity = cellSelection.field === 'intensity'
    const source = resolved
      ? (fillsIntensity ? rowIntensityBoxes(resolved.row) : rowWeightBoxes(resolved.row))[cellSelection.setIndex]
      : undefined
    if (!resolved || !source || resolved.row.hasLogs) return false
    const range = fillsIntensity ? rowIntensity(resolved.row) : rowWeightRange(resolved.row)
    const pairs = range?.perSet
    if (fillsIntensity ? !pairs && !isSingleValueIntensity(rowIntensity(resolved.row))
      : resolved.row.mode === 'bodyweight' || (range && !pairs)) return false
    const sourceIndex = cellSelection.setIndex
    setWeeksWithHistory((current) => current.map((week) => {
      if (week.num !== cellSelection.weekNumber) return week
      return {
        ...week,
        days: week.days.map((day) => {
          if (day.dow !== cellSelection.dow) return day
          return {
            ...day,
            rows: day.rows.map((row) => row.id !== cellSelection.rowId ? row : editSegment(row, cellSelection.segmentIndex ?? 0, row => {
              const materialized = materializeIntensityRow(row)
              if (pairs) {
                const perSet = pairs.map((pair, i) => i > sourceIndex ? { ...pairs[sourceIndex] } : pair)
                if (fillsIntensity && materialized.intensity) {
                  return { ...materialized, intensity: { ...materialized.intensity, perSet } }
                }
                if (materialized.weightRange) return { ...materialized, weightRange: { ...materialized.weightRange, perSet } }
              }
              if (fillsIntensity) {
                const intensity = rowIntensity(materialized)
                if (!isSingleValueIntensity(intensity)) return materialized
                const intensityBoxes = rowIntensityBoxes(materialized).map((box, index) => (
                  index > sourceIndex ? { ...source } : box
                ))
                return {
                  ...materialized,
                  intensity: { ...intensity, value: intensityBoxes[0]?.val ?? '' },
                  intensityMode: 'per_set',
                  intensityBoxes,
                }
              }
              return {
                ...materialized,
                weightMode: 'per_set',
                boxes: materialized.boxes.map((box, index) => (
                  index > sourceIndex ? { ...source } : box
                )),
              }
            })),
          }
        }),
      }
    }))
    notify(S.editor.filledDown(Math.max(0, resolved.row.boxes.length - sourceIndex - 1)))
    return true
  }

  useGlobalKeyboardHandler(({ event: e, editable }) => {
    if (props.samplePreview) return false
    if (suspendedRef.current) return false
    const saveShortcut = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && !e.altKey && !e.shiftKey
    if (props.embedded ? !props.embedded.active || saveShortcut : previousActive && !saveShortcut) return false
    const target = e.target instanceof HTMLElement ? e.target : null
    if (target?.closest('.skip-actions')) return false
    if (e.key !== 'Escape' && target?.closest('.training-alert-stack, .training-alert-bell')) return false
    // Reach the bell even after automatic collapse, then Tab through its portal.
    if ((e.key === 'Tab' || e.key === 'Enter') &&
      (target?.closest('.coach-topbar') || (target === document.body && e.key === 'Tab' && !cellSelection && !selectedRow)) &&
      document.querySelector('.training-alert-bell[data-has-suggestions]')) return false
    if (target?.closest('.warmup-day') && !e.ctrlKey && !e.metaKey && e.key !== 'Escape') return false
    if (target?.closest('[data-target-control]') && e.key !== 'Tab' && e.key !== 'Escape') return false
    if (target?.closest('.tempo-panel, .tempo-box') && (e.metaKey || e.ctrlKey) && ['z','y'].includes(e.key.toLowerCase()) && !readOnly) {
      e.preventDefault()
      if (e.shiftKey || e.key.toLowerCase() === 'y') redoWeeks()
      else undoWeeks()
      return true
    }
    if (props.templateMode && e.key !== 'Tab' && e.key !== 'Escape' && !(!editable && (e.metaKey || e.ctrlKey) && ['z','y'].includes(e.key.toLowerCase()))) return false
    if (target?.closest('.block-history,[role="dialog"],[role="menu"],.block-topbar')) return false
    const gridInput = !!target?.closest('[data-plan-cell-key]') && !target?.matches('.tempo-box')

    // Escape only clears the inspection selection — allowed even on
    // read-only historical plans and while a selected grid input has focus.
    if (e.key === 'Escape') {
      pasteRequest.current++
      setCut(null)
      setShiftTarget(null)
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      setEditingDay(null)
      setBlockMenu(null)
      setPop(current => ({ ...current, visible: false }))
      setCellSelection(null)
      // Preserve the previous-cycle fill handle and the open card's existing Escape behaviour.
      if (daySelection.grid || (!editingDay && (!props.embedded || selectedRow))) {
        selectGrid([])
        return true
      }
      setDaySelection((current) => current.anchor && current.days.size > 1
        ? singleDaySelection(current.anchor)
        : current)
      setRowSelection((current) => current.anchor && current.rowIds.size > 1
        ? singleRowSelection(current.anchor)
        : current)
      return true
    }

    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    if (mod && key === 's' && !e.altKey && !e.shiftKey) {
      e.preventDefault()
      if (readingRemote) return true
      if (props.embedded) return false
      if (!readOnly && props.onSave) void handleSave()
      return true
    }
    if (readingRemote) return false
    const weekStep = e.altKey && !mod && !e.shiftKey && (
      e.key === 'ArrowLeft' || e.key === 'ArrowRight'
    )
    if (weekStep) {
      e.preventDefault()
      jumpToAdjacentWeek(e.key === 'ArrowLeft' ? -1 : 1)
      return true
    }

    if (mod && key === 'd' && !e.altKey && !e.shiftKey && (!editable || gridInput)) {
      if (readOnly) {
        e.preventDefault()
        return true
      }
      if (fillSelectedIntensityDown()) {
        e.preventDefault()
        return true
      }
      return false
    }

    // Only locked inspection selections use the arrows. Inputs own their caret.
    if (!editable && !mod && !e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      && (readOnly || resolvePlanCell(displayWeeks, cellSelection)?.row.hasLogs)) {
      e.preventDefault()
      moveCellSelection(e.key === 'ArrowRight' ? 'next' : 'previous')
      return true
    }
    const navigation = !mod && !e.altKey && (
      e.key === 'Tab'
      || e.key === 'Enter'
      || e.key === 'ArrowUp'
      || e.key === 'ArrowDown'
    )
    if (
      pop.visible
      && !!pop.query.trim()
      && gridInput
      && (e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown')
    ) return false
    if ((e.key === 'Tab' || e.key === 'Enter') && target?.closest('.block-week-label.shows-copy')) return false
    const row = navigation && target?.closest<HTMLElement>('.exrow[data-rowid]')
    const rowControl = row && (gridInput || target?.matches('.tempo-box') || target?.closest('[data-c="int"], [data-c="weight"]'))
    if (navigation && (!editable || gridInput || (e.key === 'Tab' && rowControl))) {
      e.preventDefault()
      if (e.key === 'Tab') {
        const cell = rowControl ? target : cellSelection && findPlanCell(weeksRef.current, cellSelection)
        const adjacent = cell && e.shiftKey && cell === fromTempo.current
          ? cell.closest('.exrow')?.querySelector<HTMLInputElement>('.tempo-box:enabled')
          : cell && adjacentRowInput(cell, e.shiftKey ? -1 : 1)
        if (adjacent) {
          if (!e.shiftKey && cell?.matches('.tempo-box')) {
            fromTempo.current = adjacent
            adjacent.addEventListener('blur', () => { fromTempo.current = null }, { once: true })
          }
          adjacent.focus()
          setPop(current => current.visible ? { ...current, visible: false } : current)
          return true
        }
        // Mode selectors may receive focus without selecting a plan cell.
        const rowId = row && row.dataset.rowid
        const focusedRow = rowId && editingDay
          ? { weekNumber: editingDay.wnum, dow: editingDay.dow, rowId, field: 'name' as const }
          : cellSelection
        const origin = samePlanRow(focusedRow, cellSelection) ? cellSelection : focusedRow
        moveCellSelection(e.shiftKey ? 'previousRow' : 'nextRow', origin)
      } else {
        if (gridInput && document.activeElement instanceof HTMLElement) document.activeElement.blur()
        moveCellSelection(e.key === 'ArrowUp' ? 'up' : 'down')
      }
      return true
    }

    if (!readOnly && !editable && (key === 'delete' || key === 'backspace')) {
      e.preventDefault()
      if (selectedRowIds.size > 0 && selectedRow) {
        void removeGridItems()
      } else if (daySelection.days.size > 1) handleClearDay()
      else handleDeleteDay()
      return true
    }
    if (!mod) return false
    if (key === 'c' && (!readOnly || props.embedded) && (!editable || (gridInput && selectedRowIds.size > 1))) {
      e.preventDefault()
      copyGrid(false)
      return true
    }
    if (readOnly || editable) return false
    if (key === 'x') {
      e.preventDefault()
      copyGrid(true)
      return true
    } else if (key === 'v') {
      e.preventDefault()
      void pasteGrid()
      return true
    } else if (key === 'z' && e.shiftKey) {
      e.preventDefault()
      redoWeeks()
      return true
    } else if (key === 'z') {
      e.preventDefault()
      undoWeeks()
      return true
    } else if (key === 'y') {
      e.preventDefault()
      redoWeeks()
      return true
    }
    return false
  }, 10)

  const blankRow = (): ExerciseRow => ({
    id: `n${Date.now()}-${Math.round(performance.now())}`,
    serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
    exerciseId: null, name: '', ku: false, custom: false, isMain: false,
    aux: false, reps: '—', mode: 'kg', intensity: null, weightMode: 'uniform', boxes: [], note: '',
  })
  // A blank row can't resolve its tier from the catalog yet, so seed isMain from
  // the section whose ＋ 加动作 was clicked; bindRowAt re-derives it once a name binds.
  const addRowToDay = (wnum: number, dow: number, tier: 'main' | 'aux' = 'aux') => {
    const row = blankRow()
    row.isMain = tier === 'main'
    setWeeksWithHistory((prev) => prev.map((wk) => wk.num !== wnum ? wk : {
      ...wk, days: wk.days.map((d) => {
        if (d.dow !== dow) return d
        const released = [...(d.releasedSortOrders ?? [])].sort((a, b) => a - b)
        const reusable = released.shift() ?? null
        row.serverSortOrder = reusable
        if (reusable == null) return { ...d, rest: false, dayType: 'training' as const, rows: [...d.rows, row], releasedSortOrders: released }
        const insertAt = d.rows.findIndex((item) => (item.serverSortOrder ?? Number.MAX_SAFE_INTEGER) > reusable)
        const rows = [...d.rows]
        rows.splice(insertAt < 0 ? rows.length : insertAt, 0, row)
        return { ...d, rest: false, rows, releasedSortOrders: released }
      }),
    }))
    setSel({ wnum, dow })
    setDaySelection(singleDaySelection({ wnum, dow }))
    setRowSelection(singleRowSelection({ wnum, dow, rowId: row.id }))
    setCellSelection({ weekNumber: wnum, dow, rowId: row.id, field: 'name' })
  }

  const removeGridItems = async () => {
    if (gridItems.some(item => !item.rowIds) && !await ask(S.editor.clearDaysConfirm(gridItems.length), S.common.clear, { danger: true })) return
    const removals = gridItems.map(item => ({ target: item, source: item }))
    setWeeksWithHistory(prev => applyPlanDayPlacements(prev, removals, removeSelectedRows))
    selectGrid([])
  }

  const handleDeleteDay = async () => {
    if (readOnly || !sel) return
    const grid = buildBlockGrid(weeks, planStartDate, blockWeekdays, extraWeekdays, showRestDays)
    const targets = daySelection.days.size > 1 ? daySelection.days : new Set([planDayKey(sel)])
    const cells = grid.rows.flatMap(row => row.cells).filter(cell => cell.day && targets.has(planDayKey({ wnum: cell.weekNumber, dow: cell.day.dow })))
    if (!cells.length) return
    if (cells.some(cell => resolveDeletion(cell.weekNumber, cell.day!) === 'locked')) {
      notify(S.editor.blockDeleteLocked); return
    }
    const message = cells.map(cell => S.editor.blockDeleteConfirm(cell.weekNumber, cell.dayNumber!, `${cell.day!.dowLabel} ${cell.day!.dateLabel}`, cell.day!.rows.length)).join('\n')
    if (!await ask(message, S.common.delete, { danger: true })) return
    const deleted: TrackedDayDeletion[] = []
    for (const cell of cells) {
      const deletion = resolveDeletion(cell.weekNumber, cell.day!)
      if (!deletion) return
      if (deletion === 'locked') { notify(S.editor.blockDeleteLocked); return }
      deleted.push(deletion)
    }
    setWeeksWithHistory(prev => deleted.reduce((result, day) => deleteBlockDay(result, day.weekNumber, day.dow), prev), deleted)
    setEditingDay(null); setSel(null)
    setDaySelection(singleDaySelection(null)); setRowSelection(singleRowSelection(null)); setCellSelection(null)
  }
  const selectedBlockWeek = weeks.find(week => week.num === sel?.wnum)
  const selectedBlockDay = selectedBlockWeek?.days.find(day => day.dow === sel?.dow)
  const deleteBlockLocked = !!selectedBlockDay && (blockDayDeletionLocked(selectedBlockDay)
    || !!(selectedBlockDay.serverDayId && studentAddedByDay.get(selectedBlockDay.serverDayId)?.length))

  const handleClearDay = async () => {
    if (daySelection.days.size > 1) {
      const targets = new Set(daySelection.days)
      if (!await ask(S.editor.clearDaysConfirm(targets.size), S.common.clear, { danger: true })) return
      const selected = selectedDaysValue()
      const changed = selected.filter(({ day }) => day.rows.some((row) => !row.hasLogs)).length
      const retainedLogs = selected.filter(({ day }) => day.rows.some((row) => row.hasLogs)).length
      setWeeksWithHistory((prev) => {
        if (changed === 0) return prev
        return prev.map((week) => ({
          ...week,
          days: week.days.map((day) => {
            if (!targets.has(planDayKey({ wnum: week.num, dow: day.dow }))) return day
            const released = new Set(day.releasedSortOrders ?? [])
            for (const row of day.rows) {
              if (!row.hasLogs && row.serverSortOrder != null) released.add(row.serverSortOrder)
            }
            return {
              ...day,
              rows: day.rows.filter((row) => row.hasLogs),
              releasedSortOrders: [...released].sort((a, b) => a - b),
            }
          }),
        }))
      })
      setRowSelection(singleRowSelection(null))
      setCellSelection(null)
      notify(retainedLogs > 0
        ? S.editor.clearedDaysWithLogs(changed, retainedLogs)
        : S.editor.clearedDays(changed))
      return
    }
    patchSelDay((d) => {
    const released = new Set(d.releasedSortOrders ?? [])
    for (const row of d.rows) if (!row.hasLogs && row.serverSortOrder != null) released.add(row.serverSortOrder)
    return {
      ...d,
      rows: d.rows.filter((row) => row.hasLogs),
      releasedSortOrders: [...released].sort((a, b) => a - b),
    }
    })
    setRowSelection(singleRowSelection(null))
    setCellSelection(null)
  }

  const [saving, setSaving] = useState(false)
  const [updatingStartDate, setUpdatingStartDate] = useState(false)
  const embeddedSavingChange = props.embedded?.onSavingChange
  useEffect(() => { embeddedSavingChange?.(saving) }, [embeddedSavingChange, saving])
  const [draftSaveFailed, setDraftSaveFailed] = useState(false)

  // --- 保存与草稿自动保存 --------------------------------------------------------------------
  // All persistence funnels through one serialized controller: the manual button, the debounced
  // draft autosave, and the leave-plan flush share a single in-flight queue, so concurrent triggers
  // never drop an edit or double-reconcile.
  //
  // A published plan is live to the student, so it NEVER autosaves — that would silently overwrite
  // what the student sees, the exact thing the publish guard prevents. Only drafts autosave; a
  // published plan persists only via the explicit「更新计划」+ confirm path (handleSave).
  const saveMode = useRef<'auto' | 'manual'>('auto')
  const [publishingVisible, setPublishingVisible] = useState(false)
  const publishing = useRef(false) // latched across a publish round-trip so nothing autosaves mid-publish
  const publishedRef = useRef(published) // fresh published for the unmount cleanup (which closes over [] deps)
  publishedRef.current = published
  const planHasLockedRows = anyRowHasLogs
  const calendarLocked = statusCalendarLocked || planHasLockedRows
  const calendarLockedHint = statusCalendarLocked
    ? S.editor.calendarLocked
    : S.editor.calendarLoggedLocked

  const applyStartDate = useCallback(async (nextStart: string) => {
    if (!props.onChangeStartDate || readOnly || saving || publishing.current
      || calendarLocked) throw new Error('CALENDAR_LOCKED')
    if (nextStart === currentPlanStart.current) return
    if (!(await saver.current.flush())) throw new Error('SAVE_FAILED')
    const weeksAtRequest = latestWeeks.current
    const hadUnsavedContent = unsavedRef.current
    setSaving(true)
    setUpdatingStartDate(true)
    try {
      await props.onChangeStartDate(nextStart)
      const nextWeeks = relabelWeeksForStartDate(latestWeeks.current, nextStart)
      const contentChangedDuringRequest = latestWeeks.current !== weeksAtRequest
      skipNextAutosave.current = !hadUnsavedContent && !contentChangedDuringRequest
      setWeeks(nextWeeks)
      currentPlanStart.current = nextStart
      persistedPlanStart.current = nextStart
      setPlanStartDate(nextStart)
      pendingPlanStart.current = null
      // The metadata PATCH does not persist row edits. Only advance the mirror's
      // server baseline when the calendar change is the sole outstanding change.
      if (!hadUnsavedContent && !contentChangedDuringRequest
        && findDetailedIssueRows(nextWeeks).length === 0) {
        markMirrorCovered(mirrorContent(nextWeeks, nextStart, nextWeeks.length || props.weeksCount))
      }
      notify(S.editor.startDateUpdated(published ? S.common.published : S.common.draft, nextStart))
    } catch (error) {
      notify(planOverlapMessage(error) ?? S.editor.startDateUpdateFailed)
      throw error
    } finally {
      setUpdatingStartDate(false)
      setSaving(false)
    }
  }, [calendarLocked, markMirrorCovered, notify, props.onChangeStartDate, props.weeksCount, published, readOnly, saving])

  const handleChangeStartDate = useCallback(
    (nextStart: string) => applyStartDate(nextStart),
    [applyStartDate],
  )

  const confirmDateMove = () => ask(S.editor.shiftedDayMoveConfirm, S.common.move, { danger: true })
  const movesAdjustedDay = (next: Week[]) => weeks.some((week, index) =>
    next[index] && next[index] !== week && removedAthleteMoves(week, next[index].days).length > 0)

  const applyPlanSettings = async (_name: string, count: number, start: string, _anchor: number, pattern: number[]) => {
    if (readOnly || saving || publishing.current) throw new Error('SETTINGS_BUSY')
    if (count < latestWeeks.current.length) {
      const removed = latestWeeks.current.filter(week => week.num > count).flatMap(week => week.days.filter(day => day.rows.length || day.serverDayId))
      const warning = S.editor.removalWarning(count, latestWeeks.current.length, removed.length,
        removed.reduce((sum, day) => sum + day.rows.length, 0))
      if (!await ask(warning, S.common.delete, { danger: true })) return
    }
    // Validate against the final calendar before issuing any metadata requests.
    const startDelta = currentPlanStart.current ? ((addDays(start, 0).getDay() - addDays(currentPlanStart.current, 0).getDay()) + 7) % 7 : 0
    const previousPattern = blockWeekdays.map(day => (day + startDelta) % 7)
    const sameStart = start === currentPlanStart.current
    const preview = resizeWeeksForCount(sameStart ? latestWeeks.current : relabelWeeksForStartDate(latestWeeks.current, start), count, start)
    const schedule = props.restDaysEnabled ? {
      originalWeekCount: latestWeeks.current.length,
      hasStudentRecords: (day: DayCol) => !!(day.serverDayId && studentAddedByDay.get(day.serverDayId)?.length),
    } : undefined
    const applyPattern = (source: Week[]) => changeBlockPattern(source, pattern, start, previousPattern, extraWeekdays, schedule)
    const proposed = applyPattern(preview)
    if (!proposed) throw new Error('PATTERN_CONFLICT')
    if (sameStart && movesAdjustedDay(proposed) && !await confirmDateMove()) return
    if (start !== currentPlanStart.current) await handleChangeStartDate(start)
    if (count !== latestWeeks.current.length) {
      if (calendarLocked || !props.onChangePlanWeeks) throw new Error('CALENDAR_LOCKED')
      if (!(await saver.current.flush())) throw new Error('SAVE_FAILED')
      setSaving(true)
      try {
        await props.onChangePlanWeeks(count)
        const resized = resizeWeeksForCount(latestWeeks.current, count, start)
        latestWeeks.current = resized
        skipNextAutosave.current = true
        setWeeks(resized)
        historyRef.current = []; historyStartRef.current = []; redoRef.current = []; redoStartRef.current = []
        historyDeletedDaysRef.current = []; redoDeletedDaysRef.current = []
        if (!unsavedRef.current) markMirrorCovered(mirrorContent(resized, start, count))
        notify(S.editor.cycleUpdated(count))
      } finally { setSaving(false) }
    }
    const next = applyPattern(latestWeeks.current)
    if (!next) throw new Error('PATTERN_CONFLICT')
    if (!saveBlockWeekdays(props.currentPlanId, pattern)) throw new Error('PATTERN_STORAGE_FAILED')
    if (next !== latestWeeks.current) { skipNextAutosave.current = false; setWeeksWithHistory(next) }
    lastBlockWeekdays.current = pattern
    setColumnWeekdays(Object.fromEntries(pattern.map((weekday, dx) => [dx, weekday])))
    setSettingsOpen(false)
  }

  // Rows the coach still has to deal with, in grid order:
  //  - unbound: has a name or filled sets but no catalog binding — save reconciliation drops
  //    these (and delete+recreate can erase them from a changed day), so they are a data-loss
  //    risk. The explicit save/publish paths warn before that loss; autosave can't block on a
  //    confirm, so its receipt reports skippedRows.
  //  - noSets: bound but without a single filled set — persists as a zero-set exercise, which
  //    the backend's publish completeness gate rejects (PLAN_PUBLISH_INCOMPLETE).
  // The ⚠ chip in the top bar counts both and jumps the coach to the next one.
  const countUnbound = (wks: Week[]) => wks.reduce(
    (n, wk) => n + wk.days.reduce((m, d) => (
      isRestDay(d) ? m : m + d.rows.filter((row) => !row.hasLogs && isContentfulUnbound(row)).length
    ), 0),
    0,
  )

  // Persist the same tier order the coach sees. Logged days retain their
  // server slots: reconciliation must never reorder training history.
  const orderWeeksForSave = (source: Week[]): Week[] => {
    // The draft queue may drain again before React renders the preceding receipt.
    const saved = published ? prescribedWeeks : lastSavedDraftContent.current.weeks
    const warmupsChanged = source.some((week,i) => week.days.some((day,j) =>
      !sameOverrides(day.warmupOverrides, saved[i]?.days[j]?.warmupOverrides)))
    const ordered = source.map((week,i) => {
      const days = week.days.map((current,j) => {
        const baseline = saved[i]?.days[j]
        const previous = baseline?.warmupOverrides
        const day = current.warmupBaseline === previous ? current : { ...current, warmupBaseline: previous }
        if (day.rows.some((row) => row.hasLogs)) return day
        // Old plans can have accessory rows before main lifts. A warm-up edit
        // must not silently rewrite their persisted order or exercise IDs.
        if (warmupsChanged && baseline && baseline.rows.length === day.rows.length
          && day.rows.every((row,k) => row.serverRowId && row.serverRowId === baseline.rows[k].serverRowId
            && row.exerciseId === baseline.rows[k].exerciseId && rowTier(row) === rowTier(baseline.rows[k]))) return day
        const rows = orderRowsForDisplay(day.rows, rowTier)
        return rows.every((row, index) => row === day.rows[index]) ? day : { ...day, rows }
      })
      return days.every((day, index) => day === week.days[index]) ? week : { ...week, days }
    })
    return ordered.every((week, index) => week === source[index]) ? source : ordered
  }
  // The save queue is DRAFT-ONLY. Reassigned every render so it always persists the latest weeks.
  // A published plan is refused here so no queued, latched, or flushed write
  // can ever rewrite a plan the student is watching.
  const persistRef = useRef<() => Promise<boolean>>(async () => true)
  const lastSaveFailureAlert = useRef<string | null>(null)
  const applyingSavedWeeks = useRef(false)
  const applyReconciledWeeks = (reconciled: Week[], replaceContent = true, persistedWeekCount = 0) => {
    if (calendarLocked || reconciled.some(week => week.days.some(day => day.rows.some(row => row.hasLogs)))) {
      applyScheduleUpdate(
        // Once persisted, a locked calendar's extension survives content undo.
        // Pad history with empty weeks, then carry over authoritative day IDs.
        (snapshot) => projectWeekSchedule(
          snapshot.length < persistedWeekCount
            ? resizeWeeksForCount(snapshot, persistedWeekCount, currentPlanStart.current ?? isoDate(new Date()))
            : snapshot,
          reconciled,
        ),
        replaceContent ? { currentWeeks: reconciled } : undefined,
      )
    } else {
      // Draft calendar edits stay undoable; saved identities must still survive
      // those histories when the same editor session is later published.
      updateScheduleHistory((snapshot) => projectWeekSchedule(snapshot, reconciled, true))
      if (replaceContent) setWeeks(reconciled)
    }
  }
  const applySuccessfulSave = (res: SaveResult, savedWeeks: Week[]) => {
    setPrescribedWeeks(res.weeks)
    // Explicit rest cards also acquire IDs. An unused slot can still carry
    // an old ID after a move, so the ID alone cannot identify a saved card.
    const hasCard = (day: DayCol) => !day.rest || day.dayType === 'rest'
    for (const week of savedWeeks) for (const source of week.days) {
      if (!hasCard(source)) continue
      const saved = res.weeks.find(candidate => candidate.num === week.num)?.days.find(day => day.dow === source.dow)
      if (saved && hasCard(saved)) daySourceTokens.current.set(saved.rows, daySourceToken(source.rows))
    }
    // Undo can restore and save a deleted day under a fresh ID. Redo must refer
    // to that restored identity, rather than the ID consumed by the first save.
    const rebind = (deletions: TrackedDayDeletion[]) => deletions.map(deleted => {
      const source = savedWeeks.find(week => week.num === deleted.weekNumber)?.days.find(day => day.dow === deleted.dow)
      if (!source || !hasCard(source) || daySourceToken(source.rows) !== deleted.sourceToken) return deleted
      const day = res.weeks.find(week => week.num === deleted.weekNumber)?.days.find(day => day.dow === deleted.dow)
      return day?.serverDayId ? { ...deleted, id: day.serverDayId } : deleted
    })
    deletedDaysRef.current = rebind(deletedDaysRef.current)
    historyDeletedDaysRef.current = historyDeletedDaysRef.current.map(rebind)
    redoDeletedDaysRef.current = redoDeletedDaysRef.current.map(rebind)
    const sameContent = latestWeeks.current === savedWeeks
    const acceptWarmups = warmupReceipt(savedWeeks, res.weeks)
    if (acceptWarmups) {
      updateScheduleHistory(acceptWarmups)
      if (!sameContent) {
        // The autosave drain can read the next edit before React commits this update.
        latestWeeks.current = acceptWarmups(latestWeeks.current)
        skipNextScheduleAutosave.current = true
        setWeeks(acceptWarmups)
      }
    }
    if (sameContent) {
      applyingSavedWeeks.current = true
      unsavedRef.current = false
    }
    // Even when an edit arrived during the request, the returned day identities
    // and schedule are authoritative. Only prescription replacement is conditional.
    applyReconciledWeeks(res.weeks, sameContent, res.planWeeks ?? res.weeks.length)
  }
  const applySaveFailure = (error: unknown): string | null => {
    if (error instanceof ApiException && requiresEditorUpdate(error.code)) return S.editor.targetsUpdate
    if (error instanceof ApiException && error.code === 'PLAN_NOT_DRAFT') return S.editor.alreadyPublishedAlert
    if (error instanceof ApiException && error.code === 'PARTIAL_PUBLICATION_UNAVAILABLE') return S.editor.partialPublicationUnavailable
    const overlap = planOverlapMessage(error)
    if (overlap) return overlap
    if (error instanceof ReconcileConflict) {
      applyReconciledWeeks(error.weeks)
      unsavedRef.current = true
      return error.topMessage ?? (error.code === 'DAY_HISTORY_IMMUTABLE'
        ? S.editor.athleteCompletedDuringSave
        : S.editor.athleteLoggedDuringSave)
    }
    if (error instanceof LockedRowMutationError) {
      applyReconciledWeeks(error.weeks)
      unsavedRef.current = true
      return S.editor.lockedRowRetry
    }
    return null
  }
  persistRef.current = async () => {
    if (!props.onSave || published || readOnly || readingRemote) return true
    const auto = saveMode.current === 'auto' && !publishing.current
    const autoOperation = auto ? measured.current : undefined
    const importStart = pendingPlanStart.current
    const verb = auto ? S.editor.autosaving : S.editor.saving
    setSaving(true); setStatusText(verb); setDegradedSaveStatus(null)
    setDraftSaveFailed(false)
    try {
      // Big saves (imports) crawl through the backend rate limit for minutes — show real
      // per-day movement so the coach can tell progress from a hang. Tiny saves stay quiet.
      const onProgress = (done: number, total: number) => {
        if (total > 3) setStatusText(S.editor.progressDays(verb, done, total))
      }
      const savedWeeks = latestWeeks.current
      const savedDeletedIds = requestedDeletedDayIds(savedWeeks)
      const savedPlanStart = importStart ?? currentPlanStart.current
      const res = await runWrite(() => props.onSave!(orderWeeksForSave(savedWeeks), importStart, false, onProgress, savedDeletedIds))
      lastSaveFailureAlert.current = null
      // Clear only the token this save consumed: an import landing mid-flight writes a fresh
      // token, and the drain loop's next pass must still deliver it via reconcileImportedPlan —
      // clearing unconditionally would strand the imported start_date/plan_weeks client-side.
      if (pendingPlanStart.current === importStart) {
        pendingPlanStart.current = null
        if (importStart !== null) persistedPlanStart.current = importStart
      }
      // Same generation rule for the unsaved flag: edits typed while this save was in flight
      // are NOT in what we just persisted, so they must keep the leave guards armed.
      const savedContent = mirrorContent(
        res.weeks,
        res.planStartDate ?? savedPlanStart,
        res.planWeeks ?? savedWeeks.length,
      )
      lastSavedDraftContent.current = savedContent
      if (res.skippedRows === 0 && res.degradedRows === 0) markMirrorCovered(savedContent, savedWeeks)
      applySuccessfulSave(res, savedWeeks)
      if (res.skippedRows > 0 || res.degradedRows > 0) {
        // The tree write just advanced updated_at without covering half-filled or
        // unbound editor content. Refresh the snapshot after that write so load-time
        // timestamp arbitration cannot mistake the lossy tree for the newer copy.
        // Snapshot the CURRENT editor state (after applySuccessfulSave), never the
        // save's input: edits typed during the round-trip must not be clobbered by
        // a stale copy riding this refresh.
        remoteHasDirtyContent.current = true
        remoteWriter.current?.schedule(mirrorContent(
          latestWeeks.current,
          currentPlanStart.current,
          latestWeeks.current.length || props.weeksCount,
        ))
        remoteWriter.current?.flush()
      }
      const base = auto ? S.editor.draftAutosaved : S.editor.draftSaved
      if (res.skippedRows > 0) notify(S.editor.skippedUnboundRows(res.skippedRows))
      setStatusText(base)
      setDegradedSaveStatus(res.degradedRows > 0 ? { base, count: res.degradedRows } : null)
      return true
    }
    catch (error) {
      autoOperation?.saveFailed()
      const scoped = applySaveFailure(error)
      if (scoped) {
        lastSaveFailureAlert.current = S.editor.publishScopedSaveFailure(scoped)
        setStatusText(scoped)
      } else if (error instanceof ReconciliationError) {
        // Client-side refusals are permanent for this plan state — a generic
        // "重试" both misleads and hides the way out.
        const explain: Record<ReconciliationError['code'], [string, string]> = {
          REST_DAYS_DISABLED: [S.editor.restUnavailable, S.editor.restUnavailable],
          DAY_HISTORY_IMMUTABLE: [S.editor.blockDeleteLocked, S.editor.blockDeleteLocked],
          PLAN_SET_SPEC_INCOMPLETE: [S.editor.incompleteSaveTitle, S.editor.incompleteSaveDetail],
        }
        const [status, detail] = explain[error.code]
        setStatusText(status)
        lastSaveFailureAlert.current = auto ? S.editor.publishScopedSaveFailure(status) : null
        if (!auto) await alert(detail)
      } else {
        const failure = classifySaveFailure(error)
        const reason = S.editor.saveFailureReasons[failure.kind]
          + (error instanceof ApiException && (failure.kind === 'rejected' || failure.kind === 'serverError')
            ? ` ${error.status}` : '')
        setStatusText(auto ? S.editor.autosaveFailedReason(reason) : S.editor.saveFailedReason(reason))
        setDraftSaveFailed(true)
        const showTech = failure.kind !== 'network' && !(error instanceof ApiException && error.code === 'ENTITLEMENT_REQUIRED')
        lastSaveFailureAlert.current = S.editor.publishSaveFailure[failure.kind]
          + (showTech ? `\n${S.editor.saveFailureTech(failure.tech)}` : '')
      }
      return false
    }
    finally { setSaving(false) }
  }
  const saver = useRef(createSaveController({ delay: 1500, persist: () => persistRef.current() }))

  // Content edited but not yet confirmed persisted — drives the leave guards below.
  const unsavedRef = useRef(false)
  const prevWeeksRef = useRef(weeks)
  const skipFirstAutosave = useRef(true)
  const skipNextAutosave = useRef(false)
  useEffect(() => {
    const previous = prevWeeksRef.current
    const weeksChanged = previous !== weeks
    prevWeeksRef.current = weeks
    if (skipFirstAutosave.current) { skipFirstAutosave.current = false; return } // ignore the initial load
    if (applyingSavedWeeks.current) { applyingSavedWeeks.current = false; return }
    if (skipNextScheduleAutosave.current) { skipNextScheduleAutosave.current = false; return }
    if (skipNextAutosave.current) { skipNextAutosave.current = false; return }
    // Only a real edit marks content unsaved — this effect also fires when `published`
    // flips (same weeks identity), which must not re-arm the guard.
    if (weeksChanged && props.onSave && !draftSaveFailed && !saving && !pendingPlanStart.current
      && weeks.some((week,i) => week !== previous[i] && week.days.some((day,j) =>
        day.warmupOverrides !== previous[i]?.days[j]?.warmupOverrides))
      && draftContentHash(mirrorContent(weeks, currentPlanStart.current)) === serverMirrorHash.current
      && saver.current.discardIfIdle()) {
      unsavedRef.current = false
      return
    }
    if (weeksChanged && props.onSave) unsavedRef.current = true
    if (published || readOnly || publishing.current || !props.onSave) { saver.current.cancelAutosave(); return }
    saveMode.current = 'auto'
    saver.current.scheduleAutosave()
  }, [weeks, published, readOnly]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const s = saver.current
    // Leaving this plan: persist any pending DRAFT edits to it. Never flush a published plan — its
    // writes happen only when the coach selects Update.
    return () => { if (!publishedRef.current && !readOnly) void s.flush() }
  }, [readOnly])

  // Unbound contentful rows can't be persisted at all (reconcile skips them), so autosave's
  //「已自动保存」can lull the coach while those rows still live only in this tab. The loss becomes
  // real exactly at the exits — closing/reloading the page, or switching plan/student/logout (the
  // editor unmounts and the flush skips them too) — so every exit is guarded. Closing while a
  // save is scheduled/in flight would strand a partial write too, so that blocks as well.
  // Sample mode (no onSave) has nothing persistable to lose and stays quiet.
  const canPersist = useRef(!!props.onSave && !readOnly)
  canPersist.current = !!props.onSave && !readOnly
  const savingRef = useRef(saving)
  savingRef.current = saving
  useEffect(() => registerReloadBlocker(() => {
    if (!canPersist.current) return false
    return savingRef.current
      || unsavedRef.current
      || publishedDirtyRef.current
      || countUnbound(latestWeeks.current) > 0
  }), [])
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!canPersist.current) return
      mirrorWriter.current.flush()
      remoteWriter.current?.flush({ keepalive: true })
      const atRisk = savingRef.current || unsavedRef.current || publishedDirtyRef.current || countUnbound(latestWeeks.current) > 0
      if (!atRisk) return
      e.preventDefault()
      e.returnValue = '' // Chrome still needs returnValue for the native leave prompt
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Native confirms used to stop the debounce clock. Resume only a pending
  // draft timer. An immediate flush/saveNow consumes it on approval.
  const confirmDraftAction = async (message: string, action: string) => {
    const paused = saver.current.cancelAutosave()
    const approved = await ask(message, action)
    if (paused && aliveRef.current) saver.current.scheduleAutosave()
    return approved
  }
  const confirmLeaveUnbound = async () => {
    if (!canPersist.current) return true
    const unbound = countUnbound(latestWeeks.current)
    if (unbound > 0 && !await confirmDraftAction(S.editor.leaveUnboundConfirm(unbound), S.common.leave)) return false
    // Published changes require an explicit update and are never flushed on leave.
    if (publishedRef.current && publishedDirtyRef.current) {
      const message = remoteMirrorStateRef.current.status === 'saved'
        ? S.editor.leavePublishedDirtyStashedConfirm
        : S.editor.leavePublishedDirtyConfirm
      if (!await ask(message, S.common.leave)) return false
    }
    return true
  }
  const confirmLeave = async () => {
    if (closeWarmup.current && !await closeWarmup.current()) return false
    if (previousLeaveGuard.current && !await previousLeaveGuard.current()) return false
    mirrorWriter.current.flush()
    remoteWriter.current?.flush()
    if (!await confirmLeaveUnbound()) return false
    if (!canPersist.current || publishedRef.current) return true
    if (!unsavedRef.current && !savingRef.current) return true
    setStatusText(S.editor.savingBeforeLeave)
    if (await saver.current.flush()) return true
    await alert(S.editor.saveBeforeLeaveFailed)
    return false
  }
  const leaveIfConfirmed = (fn: () => void | Promise<void>) => {
    const leave = async () => { if (await confirmLeave()) await fn() }
    return props.withEditorFrozen ? props.withEditorFrozen(leave) : leave()
  }
  const guardLeave = (fn?: () => void | Promise<void>) => fn ? () => leaveIfConfirmed(fn) : undefined
  const guardLeaveId = (fn?: (id: string) => void | Promise<void>) => fn ? (id: string) => leaveIfConfirmed(() => fn(id)) : undefined
  const confirmLeaveRef = useRef(confirmLeave)
  confirmLeaveRef.current = confirmLeave
  useEffect(() => {
    const guard = () => confirmLeaveRef.current()
    props.onLeaveGuardChange?.(guard)
    return () => props.onLeaveGuardChange?.(null)
  }, [props.onLeaveGuardChange])

  // ---- ⚠ 待核对 chip: cycle through problem rows --------------------------------------------
  const issueCursor = useRef(0)
  const [issuesForWeek] = useState(() => perWeek(exerciseIssues))
  const issues = useMemo(() => findDetailedIssueRows(displayWeeks, issuesForWeek, locations), [displayWeeks, issuesForWeek, locations])
  useEffect(() => {
    if (!observation.pending.current) return
    observation.changed({
      unmatched: issues.filter(i => i.kind === 'unbound').length,
      incomplete: issues.filter(i => i.inputIssue?.hasIncomplete).length,
    })
  }, [issues])
  const issueHint = (() => {
    const unbound = issues.filter((i) => i.kind === 'unbound').length
    const inputIssues = issues.filter((i) => i.inputIssue != null)
    const incomplete = inputIssues.filter((i) => i.inputIssue?.hasIncomplete).length
    const invalid = inputIssues.filter((i) => (i.inputIssue?.reasons.length ?? 0) > 0).length
    const reasons = [...new Set(inputIssues.flatMap((i) => i.inputIssue?.reasons ?? []))]
    const parts = []
    if (issues.some(i => i.kind === 'tempo')) parts.push(S.editor.tempo.invalid)
    if (issues.some(i => i.kind === 'missingTopSet')) parts.push(S.editor.missingTopSet)
    if (issues.some(i => i.kind === 'target')) parts.push(S.editor.pickSet + ' / ' + S.editor.pickLift)
    if (unbound) parts.push(S.editor.unboundIssue(unbound))
    if (incomplete) parts.push(S.editor.incompleteIssue(incomplete, published))
    if (invalid) parts.push(S.editor.invalidIssue(invalid, reasons.join(' / ')))
    return S.editor.issueHint(parts.join('；'))
  })()
  const jumpToNextIssue = () => {
    const cur = findIssueRows(latestDisplayWeeks.current)
    if (!cur.length) return
    const issue = cur[issueCursor.current++ % cur.length]
    if (issue.rowId.startsWith('import-week-')) {
      jumpToWeek(Number(issue.rowId.slice('import-week-'.length)))
      return
    }
    const focusRow = () => {
      const rowEl = weeksRef.current?.querySelector<HTMLElement>(`[data-rowid="${issue.rowId}"]`)
      if (!rowEl) return
      rowEl.scrollIntoView?.({ block: 'center', inline: blockLayout === 'by-day' ? 'nearest' : 'center' })
      // For prescriptions, filled-but-invalid cells win over empty cells; the set-count
      // box is only the fallback when no editable prescription cell exists yet.
      const input = issue.kind === 'tempo' ? rowEl.querySelector<HTMLInputElement>('.tempo-box')
        : issue.kind === 'unbound'
        ? rowEl.querySelector<HTMLInputElement>('input:not([inputmode])')
        : rowEl.querySelector<HTMLInputElement>('[data-input-invalid="true"]')
          ?? [...rowEl.querySelectorAll<HTMLInputElement>('[data-guard-field]')].find((field) => field.value === '')
          ?? rowEl.querySelector<HTMLInputElement>('input[inputmode="numeric"]')
      window.setTimeout(() => input?.focus(blockLayout === 'by-day' ? { preventScroll: true } : undefined), 60)
    }
    const targetWeek = latestWeeks.current.find(week => week.days.some(day => day.rows.some(row => row.id === issue.rowId)))
    const targetDay = targetWeek?.days.find(day => day.rows.some(row => row.id === issue.rowId))
    if (!targetWeek || !targetDay) return
    handleSelect(targetWeek.num, targetDay.dow)
    setEditingDay({ wnum: targetWeek.num, dow: targetDay.dow })
    window.requestAnimationFrame(focusRow)
  }

  // ---- week-tab navigation -------------------------------------------------------------------
  const jumpToWeek = (num: number) => {
    setVisibleWeek(num)
    window.requestAnimationFrame(() => {
      const sc = scrollerRef.current
      const slot = weeksRef.current?.querySelector<HTMLElement>(`[data-week-slot][data-wnum="${num}"]${blockLayout === 'by-day' ? ' .block-week-label' : ''}`)
      if (sc && slot) slot.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
    })
  }

  const canCopyWeekToNext = (week: Week) =>
    !readOnly && week.num < 52 && week.days.some(day => day.dayType !== 'rest' && day.rows.length > 0)

  const copyWeekToNext = (wnum: number) => {
    const week = weeks.find(candidate => candidate.num === wnum)
    if (!week || !canCopyWeekToNext(week)) return
    const to = wnum + 1
    const anchor = { wnum: to, dow: week.days[0].dow }
    const first = absoluteDayIndex({ wnum, dow: anchor.dow })
    const sources = week.days.map(day => ({ ...cloneDayClipboard(day), unused: !isBlockOccupiedDay(day),
      offset: absoluteDayIndex({ wnum, dow: day.dow }) - first }))
    void placeDays(sources, anchor, count => S.editor.copyToNextWeekConfirm(to, count), () => {
      const message = S.editor.copiedWeekToNext(wnum, to)
      return to > weeks.length ? `${message} · ${S.editor.pasteExtended(to, 0)}` : message
    }, () => {
      setEditingDay(null)
      setSel(anchor)
      const targetDays = weeks.find(candidate => candidate.num === to)?.days ?? week.days
      setDaySelection({ anchor, days: new Set(targetDays.map(day => planDayKey({ wnum: to, dow: day.dow }))) })
      jumpToWeek(to)
    })
  }

  const jumpToAdjacentWeek = (delta: -1 | 1) => {
    const currentIndex = latestWeeks.current.findIndex((week) => week.num === visibleWeekRef.current)
    const target = latestWeeks.current[(currentIndex >= 0 ? currentIndex : visibleWeekIndex) + delta]
    if (target) jumpToWeek(target.num)
  }

  const hasScheduledSession = () => {
    if (latestWeeks.current.some(week => week.days.some(day =>
      !isRestDay(day) && day.rows.some(row => row.exerciseId),
    ))) return true
    void alert(S.editor.noScheduledSessions)
    return false
  }

  const handleSave = async (currentConfirmed = false) => {
    if (!props.onSave || readOnly || saving || otherSaving || publishing.current) return
    if (published) {
      if (vip.enforced && blockPlan(vip.state)) return
      if (previousDirty && !currentConfirmed) { setCurrentDeliveryOpen(true); return }
      if (!hasScheduledSession()) return
      if (!recoveryReady || readingRemote) {
        if (props.embedded) setEmbeddedRecoveryRequested(true)
        await alert(S.editor.checkingRemoteBeforeUpdate)
        return
      }
      const unbound = countUnbound(latestWeeks.current)
      if (unbound) {
        const warning = S.editor.updatePublishedConfirm(planName, studentName, S.editor.updateUnboundNote(unbound))
        if (!await ask(warning, S.common.update)) return
      }
      setSaving(true); setDeliveryNotice(S.editor.updating)
      // Transient failures (network, 5xx, exhausted 429 back-off) get ONE automatic
      // retry; reconcile re-baselines against the server first, so replaying it is
      // safe. Anything still failing is surfaced in a modal, not just the status
      // line — a coach who misses the status line is exactly how W7 went missing.
      const savedWeeks = latestWeeks.current
      const savedDeletedIds = requestedDeletedDayIds(savedWeeks)
      const onProgress = (done: number, total: number) => {
        if (total > 3) setDeliveryNotice(S.editor.progressDays(S.editor.updating, done, total))
      }
      try {
        for (let attempt = 1; ; attempt++) {
          try {
            const res = await runWrite(() => props.onSave!(orderWeeksForSave(savedWeeks), null, false, onProgress, savedDeletedIds))
            // Edits typed during the round-trip aren't in what was pushed — keep the guards armed.
            // Extension can persist a new duration; use the acknowledged metadata
            // rather than the parent's pre-update week count for the covered hash.
            // Rest prescriptions may contain unfinished input. The durable tree
            // does not cover it until both skipped and degraded counts are zero.
            if (res.skippedRows === 0 && res.degradedRows === 0) {
              markMirrorCovered(mirrorContent(res.weeks, res.planStartDate ?? persistedPlanStart.current,
                res.planWeeks ?? props.weeksCount), savedWeeks)
              setRecoveryMirror(null)
            }
            applySuccessfulSave(res, savedWeeks)
            if (res.skippedRows > 0 || res.degradedRows > 0) {
              // Advance the recovery timestamp past the lossy tree update, using
              // current editor content so concurrent typing is retained too.
              const content = mirrorContent(latestWeeks.current, currentPlanStart.current, latestWeeks.current.length || props.weeksCount)
              remoteHasDirtyContent.current = true
              mirrorWriter.current?.schedule(content); mirrorWriter.current?.flush()
              remoteWriter.current?.schedule(content); remoteWriter.current?.flush()
            }
            if (res.skippedRows > 0) notify(S.editor.skippedUnboundRows(res.skippedRows))
            if (res.degradedRows > 0) {
              setDeliveryNotice(S.editor.restIncompleteStashed)
              await alert(S.editor.restIncompleteStashed)
            } else if (res.skippedRows > 0) {
              setDeliveryNotice(S.editor.updatedStudentPlanSkipped(studentName))
              await alert(S.editor.updatePartialAlert(studentName, res.skippedRows))
            } else {
              setDeliveryNotice(null)
              setStatusText(S.editor.publishedTo(studentName))
              notify(S.editor.updatedStudentPlan(studentName))
            }
            break
          }
          catch (error) {
            if (error instanceof ApiException && error.code === 'ENTITLEMENT_REQUIRED') {
              setDeliveryNotice(vip.enforced ? '' : S.editor.updateFailedRetry)
              if (!vip.enforced) await alert(S.editor.updateFailedAlert(studentName, S.editor.saveFailureReasons.rejected, remoteMirrorStateRef.current.status === 'saved'))
              break
            }
            const scoped = applySaveFailure(error)
            if (scoped) {
              setDeliveryNotice(scoped)
              // A history/lock conflict must surface the same delivery failure as a transport error.
              const stashed = remoteMirrorStateRef.current.status === 'saved'
              await alert(S.editor.updateFailedAlert(studentName, scoped, stashed))
              break
            }
            if (error instanceof ReconciliationError) {
              const explain: Record<ReconciliationError['code'], [string, string]> = {
          REST_DAYS_DISABLED: [S.editor.restUnavailable, S.editor.restUnavailable],
          DAY_HISTORY_IMMUTABLE: [S.editor.blockDeleteLocked, S.editor.blockDeleteLocked],
                PLAN_SET_SPEC_INCOMPLETE: [S.editor.incompleteSaveTitle, S.editor.incompleteUpdateDetail],
              }
              const [status, detail] = explain[error.code]
              setDeliveryNotice(status)
              const stashed = remoteMirrorStateRef.current.status === 'saved'
              await alert(S.editor.updateFailedAlert(studentName, `${status} — ${detail}`, stashed))
              break
            }
            if (attempt < 2) {
              setDeliveryNotice(S.editor.updateRetrying)
              await new Promise((resolve) => setTimeout(resolve, UPDATE_RETRY_DELAY))
              if (!aliveRef.current) break // editor unmounted meanwhile: never replay a stale closure
              continue
            }
            setDeliveryNotice(S.editor.updateFailedRetry)
            const reason = error instanceof ApiException
              ? `${error.status} ${error.code}`
              : error instanceof Error ? error.message : String(error)
            // Only promise cloud safety when the remote mirror actually confirmed a write.
            const stashed = remoteMirrorStateRef.current.status === 'saved'
            await alert(S.editor.updateFailedAlert(studentName, reason, stashed))
            break
          }
        }
      }
      finally { setSaving(false) }
      return
    }
    const unbound = countUnbound(latestWeeks.current)
    if (unbound > 0 && !await confirmDraftAction(S.editor.saveUnboundConfirm(unbound), S.common.save)) return
    saveMode.current = 'manual'
    await saver.current.saveNow() // draft: goes through the shared queue
  }

  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false)
  useEffect(() => {
    if (!props.reminderNavigation) return
    setSettingsOpen(false); setPublishConfirmOpen(false); setCurrentDeliveryOpen(false)
    setBlockMenu(null); setCreateExercise(current => current.open ? { ...current, open: false } : current)
  }, [props.reminderNavigation])

  const [backfillOnPublish, setBackfillOnPublish] = useState(true)
  const pastTrainingWeeks = props.onBackfillAfterPublish && planStartDate ? weeks.filter(week => week.days.some(day =>
    recommendedDateForDay(planStartDate, week.num, day) < isoDate(new Date())
    && !day.completedAt && day.rows.some(row => !row.hasLogs && row.exerciseId && row.boxes.length > 0),
  )) : []
  const pastDoubtCount = countImportDoubts(pastTrainingWeeks)
  const handlePublish = async (confirmed = false, currentConfirmed = false) => {
    // 发布后不可撤回，且当前编辑器不就地覆盖已发布树，避免破坏历史 set log。
    // saving 时也不发布:避免在后台 reconcile 半途翻页发布,发布按钮已 disabled,这里再兜底。
    if (readOnly || published || publishing.current || saving || otherSaving) return
    const operation = onPublish ? measured.current : undefined
    if (!confirmed && !currentConfirmed) operation?.publish('click')
    if (vip.enforced && blockPlan(vip.state)) { operation?.publish('blocked'); return }
    if (previousDirty && !currentConfirmed) { setCurrentDeliveryOpen(true); return }
    if (readingRemote) { await alert(S.editor.checkingRemoteBeforeUpdate); return }
    if (recoveryMirror && findIssueRows(recoveryMirror.mirror.content.weeks).length) {
      operation?.publish('blocked')
      await alert(S.editor.recoverBeforePublish)
      return
    }
    // Pre-flight: rows the publish would lose or that the backend will refuse. Zero-set bound
    // rows make the server reject with PLAN_PUBLISH_INCOMPLETE — block up front with a pointer
    // to the ⚠ chip instead of letting the coach discover it as an opaque failure.
    const noSets = findIssueRows(latestWeeks.current).filter((i) => i.kind === 'noSets').length
    if (noSets > 0) {
      operation?.publish('blocked', {
        incomplete: issues.filter(i => i.inputIssue?.hasIncomplete).length,
        unmatched: countUnbound(latestWeeks.current),
      })
      await alert(S.editor.cannotPublishIncomplete(noSets))
      return
    }
    if (!hasScheduledSession()) { operation?.publish('blocked'); return }
    // Publishing flushes the draft via saveNow below, which skips unbound rows just like a manual
    // save — but here the loss lands in the plan the student is about to see. Warn before latching.
    const unbound = countUnbound(latestWeeks.current)
    if (unbound > 0 && !await confirmDraftAction(S.editor.publishUnboundConfirm(unbound), S.common.publish)) {
      operation?.publish('blocked', { unmatched: unbound }); return
    }
    // Latch publishing so nothing autosaves while the client still thinks this is a draft — client
    // `published` only flips true after the round-trip below, and an autosave in that window would
    // silently overwrite the just-published plan.
    if (!confirmed && (countImportDoubts(latestWeeks.current) || pastTrainingWeeks.length)) {
      setBackfillOnPublish(true); setPublishConfirmOpen(true); return
    }
    setPublishConfirmOpen(false)
    publishing.current = true
    setPublishingVisible(true)
    saver.current.cancelAutosave()
    const snapshot = latestWeeks.current // to re-arm autosave for edits if publication fails
    let becamePublished = false
    try {
      // saveNow persists the latest draft AND awaits any in-flight autosave reconcile, so no
      // background draft write is still running when the plan flips to published (so-所见即所发).
      if (!(await saver.current.saveNow())) {
        operation?.publish('failed', { unmatched: unbound })
        if (lastSaveFailureAlert.current) await alert(lastSaveFailureAlert.current)
        saver.current.scheduleAutosave() // dirty is still set — re-arm so the save retries itself
        return
      }
      const publishedBaseline = props.onSave
        ? lastSavedDraftContent.current
        : mirrorContent(latestWeeks.current, currentPlanStart.current)
      setStatusText(S.editor.publishing)
      const publicationMessage = onPublish ? await runWrite(onPublish) : undefined
      operation?.publish('success', { unmatched: unbound, incomplete: noSets })
      // Draft calendar history stops at publication. Keep prescription undo/redo,
      // but anchor every snapshot to the exact calendar that was just published.
      applyScheduleUpdate((snapshot) => projectWeekSchedule(
        publishedBaseline.weeks.map((week) => {
          const historical = snapshot.find((candidate) => candidate.num === week.num)
          return historical ? {
            ...historical,
            days: week.days.map((day) => historical.days.find((candidate) => candidate.dow === day.dow) ?? day),
          } : week
        }),
        publishedBaseline.weeks,
      ))
      historyStartRef.current = historyStartRef.current.map(() => publishedBaseline.planStartDate)
      redoStartRef.current = redoStartRef.current.map(() => publishedBaseline.planStartDate)
      currentPlanStart.current = publishedBaseline.planStartDate
      persistedPlanStart.current = publishedBaseline.planStartDate
      pendingPlanStart.current = null
      setPlanStartDate(publishedBaseline.planStartDate)
      setPublished(true); becamePublished = true
      if (confirmed && backfillOnPublish && pastTrainingWeeks.length && props.onBackfillAfterPublish) {
        try { await props.onBackfillAfterPublish() } catch { await alert(S.sheetImport.backfillFailed) }
      }
      // Edits typed during the round-trip aren't in the published plan — surface them, never drop silently.
      // Save responses and calendar projection replace objects without changing
      // prescription content. Compare against what was actually published.
      const hasUnpublishedEdits = draftContentHash(mirrorContent(latestWeeks.current, currentPlanStart.current))
        !== draftContentHash(publishedBaseline)
      setStatusText(hasUnpublishedEdits
        ? S.editor.publishedDirty(studentName)
        : publicationMessage ?? S.editor.publishedTo(studentName))
      // Mirror progress must not hide the publication outcome when edits arrived in flight.
      setDeliveryNotice(publicationMessage || null)
    } catch (e) {
      // The status line gets repainted by later saves — a publish failure must explain itself
      // in a dialog the coach actually reads, in coach language, not a machine code.
      const code = e instanceof ApiException ? e.code : ''
      if (!becamePublished) operation?.publish(code === 'ENTITLEMENT_REQUIRED' || code === 'PLAN_PUBLISH_INCOMPLETE' || code === 'PLAN_DATES_OVERLAP' ? 'blocked' : 'failed')
      if (vip.enforced && code === 'ENTITLEMENT_REQUIRED') { setStatusText(''); return }
      const detail = e instanceof ApiException ? e.details : {}
      const overlap = planOverlapMessage(e)
      if (overlap) {
        await alert(overlap)
      } else if (requiresEditorUpdate(code)) {
        await alert(S.editor.targetsUpdate)
      } else if (code === 'PLAN_PUBLISH_INCOMPLETE') {
        const n = Number(detail.empty_exercise_count ?? 0) || S.editor.several
        await alert(S.editor.publishEmptyExercises(n))
      } else if (code === 'PLAN_DAYS_EXCEED_WEEKS') {
        await alert(S.editor.publishWeeksOverflow(weeksCount))
      } else if (code === 'EVALUATION_IN_PROGRESS') {
        await alert(S.editor.assessmentPublishRejected)
      } else if (code === 'PLAN_NOT_DRAFT') {
        await alert(S.editor.alreadyPublishedAlert)
      } else {
        await alert(S.editor.publishFailedAlert(code === 'ENTITLEMENT_REQUIRED' ? '' : code))
      }
      setStatusText(overlap ?? S.editor.publishFailedRetry)
    } finally {
      setPublishingVisible(false)
      publishing.current = false // always unlatch so 更新计划 / autosave work afterwards
      // Re-arm only if the coach actually edited during the round-trip — a blanket re-arm
      // triggers a no-op save whose「已自动保存」repaints over the failure status above.
      if (!becamePublished && latestWeeks.current !== snapshot) saver.current.scheduleAutosave()
    }
  }

  const saveStatusText = updatingStartDate ? S.editor.updatingStartDate : published && publishedDirty
    ? remoteMirrorState.status === 'saved'
      ? S.editor.publishedDirtyStashed(studentName, savedClock(remoteMirrorState.savedAt))
      : remoteMirrorState.status === 'stashing'
        ? S.editor.publishedDirtyStashing(studentName)
        : S.editor.publishedDirtyLocal(studentName)
    : !published && degradedSaveStatus
      // "已云端暂存" is a completion claim — only the writer's `saved` state may
      // make it; in-flight/idle shows progress, local-only degrades honestly.
      ? remoteMirrorState.status === 'saved'
        ? S.editor.degradedSaved(degradedSaveStatus.base, degradedSaveStatus.count)
        : remoteMirrorState.status === 'local-only'
          ? S.editor.degradedSavedLocal(degradedSaveStatus.base, degradedSaveStatus.count)
          : S.editor.degradedSavedStashing(degradedSaveStatus.base, degradedSaveStatus.count)
      : statusText
  const visibleStatusText = published && deliveryNotice
    ? publishedDirty ? `${deliveryNotice} · ${saveStatusText}` : deliveryNotice
    : saveStatusText
  const moveStateForDay = (wnum: number, dow: number): 'source' | 'target' | 'invalid' | undefined => {
    if (!dayMoveVisual) return undefined
    if (dayMoveVisual.fromWnum === wnum && dayMoveVisual.fromDow === dow) return 'source'
    if (dayMoveVisual.targetWnum === wnum && dayMoveVisual.targetDow === dow) {
      return dayMoveVisual.targetValid ? 'target' : 'invalid'
    }
    return undefined
  }
  const shiftOrdinal = (week: Week, day: DayCol) =>
    !readOnly && props.planStatus === 'published' && planStartDate && day.serverDayId
      ? trainingDayOrdinal(week, day.dow) : null
  const shiftControlForDay = (week: Week, day: DayCol) => {
    const dayOrdinal = shiftOrdinal(week, day)
    if (dayOrdinal == null || !planStartDate) return undefined
    const anchorDate = coachDateForDay(planStartDate, week.num, day)
    const trainingDays = weeks.flatMap((candidateWeek) => candidateWeek.days
      .filter((candidateDay) => !!candidateDay.serverDayId && isBlockTrainingDay(candidateDay))
      .map((candidateDay) => ({
        day: candidateDay,
        date: coachDateForDay(planStartDate, candidateWeek.num, candidateDay),
      })))
    const affectedDays = trainingDays.filter(({ day: candidateDay, date }) => (
      candidateDay.completedAt == null && date >= anchorDate
    )).length
    const completedDays = trainingDays.filter(({ day: candidateDay, date }) => (
      candidateDay.completedAt != null && date >= anchorDate
    )).length
    const periodEndDate = trainingDays.reduce(
      (latest, candidate) => candidate.date > latest ? candidate.date : latest,
      anchorDate,
    )
    const periodEndDateAfterShift = (offsetDays: number) => trainingDays.reduce((latest, candidate) => {
      const date = candidate.day.completedAt == null && candidate.date >= anchorDate
        ? isoDate(addDays(candidate.date, offsetDays))
        : candidate.date
      return date > latest ? date : latest
    }, anchorDate)
    return {
      anchorDate,
      weekNumber: week.num,
      dayOrdinal,
      affectedDays,
      completedDays,
      periodEndDate,
      periodEndDateAfterShift,
      onShift: (offsetDays: number) => handlePlanShift(anchorDate, offsetDays),
    }
  }

  const shiftWeek = shiftTarget ? weeks.find(week => week.days.some(day => day.serverDayId === shiftTarget.dayId)) : undefined
  const shiftDay = shiftWeek?.days.find(d => d.serverDayId === shiftTarget?.dayId)
  const shiftControl = shiftWeek && shiftDay && shiftControlForDay(shiftWeek, shiftDay)
  const closeBlockEditor = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setEditingDay(null)
    setCellSelection(null)
    setPop(current => ({ ...current, visible: false }))
  }
  const fillBlock = async (source: BlockAddress, endWeek: number) => {
    if (readOnly) return
    const grid = buildBlockGrid(weeks, planStartDate, blockWeekdays, extraWeekdays, showRestDays)
    const occupied = blockFillTargets(grid, source, endWeek)
      .filter(target => blockTargetDay(grid, target, planStartDate)?.rows.length).length
    if (occupied && !await ask(S.editor.overwriteDaysConfirm(occupied), S.editor.pasteOverwrite, { danger: true })) return
    setWeeksWithHistory(prev => fillBlockDays(prev, source, endWeek, planStartDate, blockWeekdays, extraWeekdays, showRestDays))
  }

  const crossFillTargets = (target: HTMLElement | null) => {
    if (readOnly || !target || !weeksRef.current?.contains(target)) return []
    const endWeek = Number(target.dataset.blockWeek), dx = Number(target.dataset.dx)
    const grid = buildBlockGrid(weeks, planStartDate, blockWeekdays, extraWeekdays, showRestDays)
    if (!grid.rows.some(row => row.week.num === endWeek) || !grid.columns[dx]) return []
    return blockFillTargets(grid, { weekNumber: 0, dx }, endWeek).filter(address => {
      const day = blockTargetDay(grid, address, planStartDate)
      return day && !blockDayDeletionLocked(day)
    })
  }
  const previewFill = useEditorEvent((day: DayCol, target: HTMLElement | null) => {
    const targets = crossFillTargets(target)
    setIncomingFill(targets.length ? { day, targets, endWeek: Number(target!.dataset.blockWeek) } : null)
    return targets.length > 0
  })
  const commitFill = useEditorEvent(async (day: DayCol, target: HTMLElement) => {
    const targets = crossFillTargets(target)
    if (!targets.length) return
    const grid = buildBlockGrid(weeks, planStartDate, blockWeekdays, extraWeekdays, showRestDays)
    const occupied = targets.filter(address => blockTargetDay(grid, address, planStartDate)?.rows.length).length
    if (occupied && !await ask(S.editor.overwriteDaysConfirm(occupied), S.editor.pasteOverwrite, { danger: true })) return
    if (measured.current) observation.source.current = 'copy'
    setWeeksWithHistory(prev => fillBlockDaysFromSource(prev, day, targets, planStartDate, blockWeekdays, extraWeekdays, showRestDays))
    setPreviousActive(false)
    closeBlockEditor()
    target.focus()
  })
  const crossCycleFill = useMemo<CrossCycleFill>(() => ({
    preview: previewFill, commit: commitFill, cancel: () => setIncomingFill(null),
  }), [previewFill, commitFill])

  const activateCycle = (target: HTMLElement) => {
    if (props.embedded) return
    if (target.closest('[data-previous-cycle]')) setPreviousActive(true)
    else if (weeksRef.current?.contains(target)) setPreviousActive(false)
  }

  const previousEditor = useMemo(() => props.previousCycle && <PreviousCycle key={props.previousCycle.plan.id} cycle={props.previousCycle} coachId={props.coachId}
            editorProps={{ studentName, studentId: props.studentId, student: props.student, exerciseIndex: props.exerciseIndex,
              onCreateExercise: props.onCreateExercise, suspended: props.suspended, videos: props.videos, onLeaveGuardChange: setPreviousLeaveGuard,
              exerciseStatsOverview: props.exerciseStatsOverview, onboardingProfile: props.onboardingProfile,
              onEditTemplate: props.onEditTemplate, renderCommunication: props.renderCommunication, showCommunication: props.showCommunication, communicationOpen: props.communicationOpen, onCommunicationOpenChange: props.onCommunicationOpenChange,
              onAnnotationPrepared: props.onAnnotationPrepared, onVideoViewed: props.onVideoViewed,
              onRefreshVideos: props.onRefreshVideos, onOpenVideos: props.onOpenVideos }}
            presentation={{ crossCycleFill: readOnly ? undefined : crossCycleFill, active: previousActive, layout: blockLayout, onLayout: setBlockLayout, comparisonRows,
              setLogs, studentFeedback, logsReady, logsFailed: setLogsFailed, retryLogs: () => setSetLogsRetry(value => value + 1), historyTarget, onDirtyChange: setPreviousDirty, onSavingChange: setPreviousSaving, otherSaving: saving || publishingVisible, runWrite }} />, [
    props, studentName, setPreviousLeaveGuard, readOnly, crossCycleFill, previousActive, blockLayout,
    setBlockLayout, comparisonRows, setLogs, studentFeedback, logsReady,
    setLogsFailed, historyTarget, saving, publishingVisible, runWrite,
  ])

  const hasTemplateDayRecords = useCallback((day: DayCol) => !!(day.serverDayId && (studentAddedByDay.get(day.serverDayId)?.length
      || (currentNeedsLogs && !logsReady))) || day.rows.some(row => !!row.serverRowId && !!actualsByExercise.get(row.serverRowId)?.length),
    [studentAddedByDay, currentNeedsLogs, logsReady, actualsByExercise])
  const templatePlacement = useTemplatePlacement({
    weeks, startDate: planStartDate, readOnly: readOnly || !props.currentPlanId,
    grid: weeksRef, index: props.exerciseIndex, layout: blockLayout, coachId: props.coachId,
    name: [studentName, planName].filter(Boolean).join(' · '), onEdit: props.onEditTemplate,
    openRail: () => props.onCommunicationOpenChange?.(true),
    hasRecords: hasTemplateDayRecords,
    commit: next => {
      const deleted = weeks.flatMap((week,i) => week.days.filter(day => isBlockOccupiedDay(day)
        && !isBlockOccupiedDay(next[i].days.find(d => d.dow === day.dow)!)).map(day => ({
          id:day.serverDayId ?? null, weekNumber:week.num, dow:day.dow, sourceToken:daySourceToken(day.rows),
        })))
      closeBlockEditor()
      if (measured.current) observation.source.current = 'template'
      setWeeksWithHistory(next,deleted)
      const applied = mutation.current
      return () => { if (mutation.current === applied) undoWeeks() }
    },
  })
  const modifyTemplateWeek = (week: number, action: 'insert' | 'copy' | 'delete') => {
    closeBlockEditor()
    setWeeksWithHistory(editTemplateWeek(weeks,week,action,String(Date.now())))
  }
  const templateWeekControl = (week: Week) => <details className="template-week-menu"><summary aria-label={`W${week.num} · ${S.block.templateMenu}`}>···</summary>
    <div className="template-menu">{(['copy','insert','delete'] as const).map((action,i) => <button key={action}
      disabled={action === 'delete' ? weeks.length <= 1 : weeks.length >= 52}
      onClick={event => {event.currentTarget.closest('details')!.open=false; modifyTemplateWeek(week.num,action)}}>
      {[S.block.templateCopyWeek,S.block.templateInsertWeek,S.block.templateDeleteWeek][i]}</button>)}</div></details>

  const historyRail = (<BlockHistory onChatAnnotationEditingChange={editing => { chatAnnotationEditing.current = editing }}
          templates={templatePlacement.shelf} templateRequest={templatePlacement.request} initialTemplates={props.initialTemplates} showCommunication={props.showCommunication} renderCommunication={props.renderCommunication} communicationOpen={props.communicationOpen} onCommunicationOpenChange={props.onCommunicationOpenChange} onAnnotationPrepared={props.onAnnotationPrepared} feedbackItems={studentFeedback.items} dayOpenKey={editingDay ? `${editingDay.wnum}:${editingDay.dow}` : null} readOnly={studentEnded} datesFailed={props.embedded?.logsFailed ?? setLogsFailed} onRetryDates={props.embedded?.retryLogs ?? (() => setSetLogsRetry(value => value + 1))} days={dayFeedback.days} feedbackFailed={studentFeedback.failed} feedbackLoaded={!!studentFeedback.items && !studentFeedback.failed}
          onRetryFeedback={studentFeedback.refresh} onFeedbackSent={item => { studentFeedback.append(item); if (studentFeedback.failed) void studentFeedback.refresh() }} onRefreshFeedback={studentFeedback.refresh}
          onOpenDay={openFeedbackDay} hoveredDayId={hoveredFeedbackDay} onHoverDay={setHoveredFeedbackDay}
          videos={props.videos} entries={videoFeedback.entries} feedback={feedback} onFeedbackChange={changeFeedback}
          onVideoViewed={props.onVideoViewed} onRefreshVideos={props.onRefreshVideos} onHighlight={setHighlightedVideo} studentId={props.studentId} studentName={studentName}
          row={(() => {
            // Logged rows and read-only plans have disabled inputs, so a click only selects the row:
            // for those rows the selected row is the current row when no cell has the cursor.
            const anchor = rowSelection.rowIds.size === 1 ? rowSelection.anchor : null
            const selected = editingDay && !cellSelection && anchor && anchor.wnum === editingDay.wnum && anchor.dow === editingDay.dow
              ? displayWeeks.find(week => week.num === anchor.wnum)?.days.find(day => day.dow === anchor.dow)?.rows.find(candidate => candidate.id === anchor.rowId)
              : undefined
            const row = !editingDay ? null
              : cellSelection ? resolvePlanCell(displayWeeks, cellSelection)?.row ?? null
              : selected && (selected.hasLogs || readOnly) ? selected : null
            return row && setsDraft?.rowId === row.id && setsDraft.value === '' ? { ...row, boxes: [] } : row
          })()}
          onVideos={props.onOpenVideos}
          onVideoVisibilityChange={open => {
            historyVideoOpen.current = open
            setPop(current => ({ ...current, visible: false }))
          }} />)

  return (
    <WarmupProvider create={props.onCreateExercise} close={closeWarmup} onOpen={closeBlockEditor} enabled={!props.templateMode && !props.samplePreview && !props.embedded && !!(props.coachId || props.onEditTemplate)}
      index={props.exerciseIndex}>
    <div ref={rootRef} onClickCapture={event => activateCycle(event.target as HTMLElement)}
      onFocusCapture={event => activateCycle(event.target)} data-row-drag={rowDragState ?? undefined} onMouseDownCapture={event => {
      const target = event.target as HTMLElement
      activateCycle(target)
      if (!target.closest('[data-previous-cycle]') && !target.closest('.block-layout-switch,.feedback-toggle,.block-history,.block-cell,.block-context-menu,.ex-popover,[data-popover],[role="dialog"],[data-student-profile-trigger]')) {
        closeBlockEditor(); setBlockMenu(null)
      }
    }} className={props.embedded ? "embedded-plan-editor" : "plan-editor"} style={props.embedded ? { display: 'contents' } : {
      position: 'relative', height: '100%', display: 'flex', flexDirection: 'column',
      overflow: 'hidden', background: 'var(--page-bg)', color: 'var(--txt)',
      fontFamily: 'var(--font-sans)', fontSize: 13, WebkitFontSmoothing: 'antialiased',
    }}>
      {dialog}
      {pastePrompt && <PasteConfirmation {...pastePrompt} cancel={() => setPastePrompt(null)} />}
      {toast?.kind === 'message' && <div className="coach-toast" role="status">{toast.text}</div>}
      {toast?.kind === 'copy' && <div className="coach-toast" role="status">{S.editor.copied}</div>}
      {toast?.kind === 'paste' && toast.revision === mutation.current && <div className="coach-toast paste-toast" role="status">
        {toast.text}<button type="button" onClick={() => { if (toast.revision === mutation.current) undoWeeks() }}>{S.editor.pasteUndo}</button><kbd>⌘Z</kbd>
      </div>}
      {props.embedded?.header({ dirty: publishedDirty, saving: saving || otherSaving, readOnly, shiftNotice: <PlanShiftNotice totalShiftDays={totalShiftDays} latestShift={latestShift} undoingShift={undoingShift}
        undoNeedsRefresh={undoNeedsRefresh} onUndoShift={!readOnly && latestShift ? handleUndoPlanShift : undefined} />, update: () => { void handleSave() } })}
      {!props.embedded && !props.templateMode && <TopBar samplePreview={props.samplePreview} feedbackOpen={!!feedback} pendingVideoCount={studentEnded ? 0 : videoFeedback.entries.filter(entry => entry.video.viewed_at == null).length} onToggleFeedback={() => feedback ? changeFeedback(null) : openFeedbackVideo()}
        studentName={studentName} planName={planName} published={published} publishedDirty={publishedDirty}
        student={props.student}
        onboardingProfile={props.onboardingProfile} exerciseStatsOverview={props.exerciseStatsOverview}
        readOnly={readOnly} studentEnded={studentEnded} statusText={pendingCut ? S.editor.pendingCut : studentEnded ? S.workspace.studentRail.readOnly : visibleStatusText} onPublish={() => void handlePublish()}
        students={props.students} currentStudentId={props.currentStudentId} onSwitchStudent={guardLeaveId(props.onSwitchStudent)}
        plans={props.plans} currentPlanId={props.currentPlanId} onSwitchPlan={guardLeaveId(props.onSwitchPlan)}
        onPlanAction={!studentEnded && props.onPlanAction ? async (id, action) => {
          if (id === props.currentPlanId && action === 'settings') { setSettingsOpen(true); return }
          if (['settings', 'backfill', 'delete'].includes(action)) return leaveIfConfirmed(() => props.onPlanAction!(id, action))
          await props.onPlanAction!(id, action)
        } : undefined}
        onNewPlan={studentEnded ? undefined : guardLeave(props.onNewPlan)}
        onImportPlan={studentEnded ? undefined : guardLeave(props.onImportPlan)}
        onBackToBoard={props.onBackToBoard}
        onOpenStudentCurrent={guardLeave(props.onOpenStudentCurrent)}
        handoffLabel={props.handoffLabel} onRetryHandoff={props.onRetryHandoff}
        currentPlanStatus={props.planStatus ?? (published ? 'published' : 'draft')}
        onDeleteCurrentDraft={guardLeave(props.onDeleteCurrentDraft)}
        onMarkComplete={props.onMarkComplete}
        onBackfillHistory={props.onBackfillHistory}
        onRenamePlan={!readOnly && props.onRename ? () => {
          const name = window.prompt(S.editor.planNamePrompt, planName)?.trim()
          if (name && name !== planName) void props.onRename!(name)
        } : undefined}
          onSave={!readOnly && props.onSave ? () => { void handleSave() } : undefined} saving={saving} submitDisabled={otherSaving || publishingVisible} draftSaveFailed={draftSaveFailed}
        planStartDate={planStartDate ?? undefined}
        calendarLocked={calendarLocked || !props.onChangeStartDate}
        calendarLockedHint={calendarLocked ? calendarLockedHint : S.editor.calendarUnavailable}
        onChangeStartDate={planStartDate ? (props.onChangeStartDate ? handleChangeStartDate : async () => {}) : undefined}
        onNewExercise={!readOnly && props.onCreateExercise ? () => openCreateExercise() : undefined}
        issueCount={readOnly ? 0 : issues.length} issueHint={issueHint} onJumpIssue={jumpToNextIssue}
        totalShiftDays={totalShiftDays}
        latestShift={latestShift}
        undoingShift={undoingShift}
        undoNeedsRefresh={undoNeedsRefresh}
        onUndoShift={!readOnly && props.planStatus === 'published' && latestShift ? handleUndoPlanShift : undefined}
        studentPlanCursor={props.studentPlanCursor}
        weeksCount={weeks.length}
        onPlanSettings={!readOnly && planStartDate ? () => setSettingsOpen(true) : undefined}
      />}
      {currentDeliveryOpen && <div className="import-overlay"><section className="import-dialog" role="dialog" aria-modal="true" aria-label={S.block.cycleDeliveryTitle(planName, published)}>
        <h3>{S.block.cycleDeliveryTitle(planName, published)}</h3>
        <p>{S.block.cycleDeliveryBody(props.previousCycle?.plan.name ?? '', published)}</p>
        <footer><button onClick={() => setCurrentDeliveryOpen(false)}>{S.common.cancel}</button><button className="primary" onClick={() => {
          setCurrentDeliveryOpen(false)
          if (published) void handleSave(true)
          else void handlePublish(false, true)
        }}>{S.block.cycleDeliveryAction(published)}</button></footer>
      </section></div>}
      {!readOnly && publishConfirmOpen && <div className="import-overlay"><section className="import-dialog" data-publish-confirm="" role="dialog" aria-modal="true" aria-label={S.sheetImport.publishTitle}>
        <h3>{S.sheetImport.publishTitle}</h3>
        {countImportDoubts(weeks) > 0 && <p>{S.sheetImport.publishDoubts(countImportDoubts(weeks))}</p>}
        {pastTrainingWeeks.length > 0 && <>
          <label><input type="checkbox" checked={backfillOnPublish} onChange={e => setBackfillOnPublish(e.target.checked)} />{S.sheetImport.backfill(pastTrainingWeeks.length)}</label>
          {pastDoubtCount > 0 && <small>{S.sheetImport.pastDoubts(pastDoubtCount)}</small>}
        </>}
        <footer><button onClick={() => setPublishConfirmOpen(false)}>{S.common.cancel}</button><button className="primary" onClick={() => void handlePublish(true, true)}>{S.editor.publishToStudent}</button></footer>
      </section></div>}
      {!readOnly && planStartDate && <NewPlanDialog open={settingsOpen && !readingRemote} studentName={studentName}
        settings={{ name: planName, weeks: weeks.length, startDate: planStartDate, weekdays: blockWeekdays }}
        calendarLocked={calendarLocked || !props.onChangeStartDate}
        calendarLockedHint={calendarLockedHint}
        weeksLocked={calendarLocked || !props.onChangePlanWeeks}
        onClose={() => setSettingsOpen(false)} onCreate={applyPlanSettings} />}

      {!readOnly && props.embedded && !recoveryReady && <div className="cycle-message" role="status">
        {S.editor.remoteDraft} · <button disabled={embeddedRecoveryRequested} onClick={() => setEmbeddedRecoveryRequested(true)}>
          {embeddedRecoveryRequested ? S.common.loadingEllipsis : S.block.cycleCheckRecovery}
        </button>
      </div>}
      {readingRemote && slowRemote && <div className="cycle-message" role="status">{S.editor.remoteDraft} · {S.common.loadingEllipsis}</div>}
      {!readOnly && recoveryMirror && (
        <DraftMirrorBanner
          savedAt={recoveryMirror.mirror.savedAt}
          source={recoveryMirror.source}
          onRestore={restoreDraftMirror}
          onDiscard={discardDraftMirror}
        />
      )}
      {props.trainingAlertBanners}
      <div className={props.embedded ? "embedded-plan-layout" : "plan-with-rail block-layout"} {...(readingRemote ? { inert: '', 'aria-busy': true } : {})}>
        {!props.embedded?.collapsed && <div className={props.embedded ? "embedded-plan-grid" : "scroller"} hidden={props.embedded?.collapsed} ref={scrollerRef} aria-readonly={readOnly || undefined}>
          {readOnly && !props.embedded && !props.samplePreview && <div role="status" className="block-readonly">{studentEnded ? <><button disabled>{S.editor.newPlan}</button><button disabled>{S.workspace.studentRail.import}</button><span>{S.workspace.studentRail.readOnlyHint}</span></> : S.editor.historyReadOnlyBanner}</div>}
          <CycleComparison enabled={!!props.previousCycle} layout={blockLayout} rows={comparisonRows?.length ?? 7}>
          {previousEditor}
          <div ref={weeksRef} {...templatePlacement.pickEvents} data-current-cycle={props.previousCycle ? '' : undefined}>
            {props.previousCycle && <header className="cycle-bar"><CycleHeading name={props.planName} start={planStartDate} count={weeks.length} status={props.planStatus} /></header>}
            <ReferenceGrid data={referenceGrid}>
            <BlockGrid templateMode={props.templateMode} templateRange={templatePlacement.range} templateDrop={templatePlacement.highlighted}
              weekControl={props.templateMode ? templateWeekControl : templatePlacement.weekControl} todayIntent={props.todayIntent} crossCycleFill={props.embedded?.crossCycleFill} incomingFill={incomingFill} comparisonRows={comparisonRows} showDayMenu={!!props.onEditTemplate && !readOnly} showRestDays={showRestDays} layout={blockLayout} onLayout={setBlockLayout} onConfirmWeekImport={num => setWeeksWithHistory(prev => prev.map(week => week.num === num ? { ...week, importDoubts: undefined } : week))} weeks={props.embedded ? weeks.slice(-props.embedded.shown) : weeks} startDate={planStartDate} weekdays={blockWeekdays} extraWeekdays={extraWeekdays} editing={editingDay}
              canCopyWeekToNext={canCopyWeekToNext} onCopyWeekToNext={copyWeekToNext}
              selectedDays={daySelection.days} selectedRows={selectedRowIds} readOnly={readOnly}
              rowTier={rowTier} onClose={closeBlockEditor} onReorderRow={reorderRow} onRowDragState={setRowDragState}
              dayProgress={dayProgress} actualsForRow={actualsForRow} studentAddedByDay={visibleAddedByDay}
              exerciseName={id => { const names = props.exerciseIndex?.namesById(id); return names ? fmt.exerciseName(names) : id }}
              feedbackDayMarker={feedbackDayMarker} highlightedDayId={dayFlash?.planDayId ?? (feedback ? hoveredFeedbackDay ?? feedback.dayId : null)}
              centerDayToken={dayFlash?.token}
              onHoverDay={id => { if (feedback) setHoveredFeedbackDay(id) }}
              addedVideoMarker={addedVideoMarker}
              videoGroups={videoFeedback.rows} onOpenVideo={openFeedbackVideo} highlightedVideo={highlightedVideo} highlightedExerciseId={noteHighlight} flashingExerciseId={noteFlash}
              playback={playingEntry ? { entry: playingEntry, request: videoAlignmentRequest } : null}
              renderCapacity={renderCapacity}
              onOpen={(week, day, event) => {
                setBlockMenu(null)
                handleDayClick(week.num, day.dow, event)
                if (pendingCut || (event.target as HTMLElement).closest('.block-date')) { setEditingDay(null); return }
                if (!props.templateMode && showRestDays && isRestDay(day)) return
                if (!(props.embedded && readOnly) && !event.shiftKey && !event.metaKey && !event.ctrlKey) setEditingDay({ wnum: week.num, dow: day.dow })
              }}
              onSelectRow={(week, day, rowId, modifiers) => {
                if ((modifiers.range || modifiers.toggle) && !(editingDay && !daySelection.grid && selectedRow)) {
                  selectGrid(selectBrick(latestGridItems.current, { wnum: week.num, dow: day.dow }, day.rows.map(row => row.id), rowId, modifiers.toggle))
                } else {
                  setEditingDay(null)
                  latestGridItems.current = [{ wnum: week.num, dow: day.dow, rowIds: [rowId] }]
                  handleSelectRow(week.num, day.dow, rowId, modifiers)
                }
              }}
              cut={pendingCut?.sources} selection={gridItems} highlightDays={daySelection.grid}
              onSelectRectangle={selectGrid}
              onInsert={(weekNumber, date) => {
                if (readOnly || !planStartDate) return
                const next = insertBlockDay(weeks, weekNumber, date, planStartDate)
                if (next === weeks) return
                const weekday = (addDays(date, 0).getDay() + 6) % 7
                const extras = [...new Set([...extraWeekdays, weekday])].filter(day => !blockWeekdays.includes(day))
                if (!saveBlockWeekdays(props.currentPlanId, blockWeekdays) || !saveBlockExtraWeekdays(props.currentPlanId, extras)) {
                  void alert(S.block.patternFailed); return
                }
                setColumnWeekdays(Object.fromEntries(blockWeekdays.map((value, index) => [index, value])))
                setExtraWeekdays(extras)
                setWeeksWithHistory(next)
                const dow = (weekday - (addDays(planStartDate, 0).getDay() + 6) % 7 + 7) % 7
                handleSelect(weekNumber, dow)
                setEditingDay(null)
              }}
              onFill={fillBlock}
              onWeekday={async (dx, weekday) => {
                if (!planStartDate || readOnly) return
                const next = changeBlockWeekday(weeks, dx, weekday, planStartDate, blockWeekdays, extraWeekdays, showRestDays)
                if (movesAdjustedDay(next) && (!await confirmDateMove() || latestWeeks.current !== weeks)) return
                const column = buildBlockGrid(weeks, planStartDate, blockWeekdays, extraWeekdays, showRestDays).columns[dx]
                const nextPattern = blockWeekdays.map((value, index) => index === column.patternIndex ? weekday : value)
                const extras = column.patternIndex === null ? [...new Set([...extraWeekdays, weekday])].filter(day => !nextPattern.includes(day)) : extraWeekdays
                if (!saveBlockWeekdays(props.currentPlanId, nextPattern) || !saveBlockExtraWeekdays(props.currentPlanId, extras)) { void alert(S.block.patternFailed); return }
                setColumnWeekdays(Object.fromEntries(nextPattern.map((value, index) => [index, value])))
                setExtraWeekdays(extras)
                setWeeksWithHistory(next)
                closeBlockEditor()
              }}
              onContext={(event, week, day) => {
                event.preventDefault(); if (props.embedded && readOnly) return
                handleSelect(week.num, day.dow)
                setBlockMenu({ x: event.clientX, y: event.clientY })
              }}
              renderShiftAction={(week, day) => shiftOrdinal(week, day) != null && <button type="button"
                className="block-shift-action" aria-label={S.editor.shiftAction} title={S.editor.shiftAction}
                onClick={event => {
                  event.stopPropagation()
                  setShiftTarget({ dayId: day.serverDayId!, anchor: event.currentTarget })
                }}><ShiftArrow /></button>}
              renderDay={(wk, day, dx, dayNumber, skipView) => (
                      <TempoContext.Provider value={tempoEditor}>
                      <DayColumn templateMode={props.templateMode}
                        warmupBaseline={prescribedWeeks.find(w => w.num === wk.num)?.days.find(d => d.dow === day.dow)?.warmupOverrides}
                        onWarmupChange={warmupOverrides => patchSelDay(d => ({ ...d, warmupOverrides }))}
                        editingWeights={editingWeights} onWeightChoice={chooseEmptyWeight}
                        feedbackMarker={feedbackDayMarker(day)} skipView={skipView}
                        key={day.dow}
                        weekNumber={wk.num}
                        blockView={{ dx: dayNumber - 1, date: planStartDate ? coachDateForDay(planStartDate, wk.num, day) : '',
                          minDate: planStartDate ? isoDate(addDays(planStartDate, (wk.num - 1) * 7)) : undefined,
                          maxDate: planStartDate ? isoDate(addDays(planStartDate, wk.num * 7 - 1)) : undefined,
                          onClose: closeBlockEditor,
                          onDate: async date => {
                            if (!planStartDate) return
                            const next = changeBlockDate(weeks, { weekNumber: wk.num, dx }, date, planStartDate, blockWeekdays, extraWeekdays, showRestDays)
                            if (next === weeks) { notify(S.editor.blockDateUnavailable); return }
                            if (day.shiftBadge?.coachDate && (!await confirmDateMove() || latestWeeks.current !== weeks)) return
                            const moved = next.find(week => week.num === wk.num)?.days.find(candidate => candidate.rows === day.rows)
                            const column = buildBlockGrid(weeks, planStartDate, blockWeekdays, extraWeekdays, showRestDays).columns[dx]
                            if (column.patternIndex === null) {
                              const weekday = (addDays(date, 0).getDay() + 6) % 7
                              const extras = [...new Set([...extraWeekdays, weekday])].filter(value => !blockWeekdays.includes(value))
                              if (!saveBlockExtraWeekdays(props.currentPlanId, extras)) { void alert(S.block.patternFailed); return }
                              setExtraWeekdays(extras)
                            }
                            setColumnWeekdays(Object.fromEntries(blockWeekdays.map((value, index) => [index, value])))
                            setWeeksWithHistory(next)
                            if (moved) { setEditingDay({ wnum: wk.num, dow: moved.dow }); handleSelect(wk.num, moved.dow) }
                          },
                        }}
                        day={day}
                        highlightedSet={props.dayIntent?.planDayId === day.serverDayId ? props.dayIntent ?? undefined : undefined}
                        colW={colW[day.dow]}
                        selected={daySelection.days.has(planDayKey({ wnum: wk.num, dow: day.dow }))}
                        selectedRowId={selectedRow?.wnum === wk.num && selectedRow.dow === day.dow ? selectedRow.rowId : null}
                        selectedRowIds={selectedRow?.wnum === wk.num && selectedRow.dow === day.dow ? selectedRowIds : undefined}
                        cellSelection={cellSelection}
                        readOnly={readOnly}
                        rowTier={rowTier}
                        onSelect={() => {}}
                        onSelectRow={(rowId, modifiers) => handleSelectRow(wk.num, day.dow, rowId, modifiers)}
                        onSelectCell={(rowId, field, setIndex, part) => handleSelectCell(wk.num, day.dow, rowId, field, setIndex, part)}
                        dayMoveState={moveStateForDay(wk.num, day.dow)}
                        dayMoveDisabledHint={dayMoveDisabledReason(day, dayMoveLocked)}
                        onDayMoveStart={(e) => handleDayMoveStart(wk.num, day, e)}
                        onResizeStart={(col, e) => handleResizeStart(day.dow, col, e)}
                        onSetsDraftChange={(rowId, value) => setSetsDraft({ rowId, value })}
                        onNameFocus={(rowId, name, el) => handleNameFocus(wk.num, day.dow, rowId, name, el)}
                        onNameChange={(rowId, value, el) => handleNameChange(wk.num, day.dow, rowId, value, el)}
                        onNameKeyDown={(rowId, event) => handleNameKeyDown(wk.num, day.dow, rowId, event)}
                        onNameCompositionStart={() => { nameComposingRef.current = true }}
                        onNameCompositionEnd={() => { nameComposingRef.current = false }}
                        onNameBlur={(rowId) => handleNameBlur(wk.num, day.dow, rowId)}
                        onAddRow={(tier) => addRowToDay(wk.num, day.dow, tier)}
                        onConfirmImport={rowId => setWeeksWithHistory(prev => prev.map(week => week.num !== wk.num ? week : { ...week, days: week.days.map(d => d.dow !== day.dow ? d : { ...d, rows: d.rows.map(row => row.id === rowId ? { ...row, importDoubts: undefined } : row) }) }))}
                        onEditRow={(rowId, updater) => editRow(wk.num, day.dow, rowId, updater)}
                        onRowDragState={setRowDragState}
                        onReorderRow={(dragRowId, targetRowId, position) => reorderRow(wk.num, day.dow, dragRowId, targetRowId, position)}
                        onDeleteRow={(rowId) => deleteRow(wk.num, day.dow, rowId)}
                        weekBand={{
                          badgeFor: weekBandBadge,
                          trainingDayOrdinal: trainingDayOrdinal(wk, day.dow),
                          weekdayLabel: day.dowLabel,
                        }}
                        videoGroups={videoFeedback.rows} onOpenVideo={openFeedbackVideo} addedVideoMarker={id => addedVideoMarker(day.serverDayId, id)} highlightedVideo={highlightedVideo} highlightedExerciseId={noteHighlight} flashingExerciseId={noteFlash}
                        studentAdded={day.serverDayId ? visibleAddedByDay.get(day.serverDayId) : undefined}
                        hasStudentAddedLogs={!!(day.serverDayId && studentAddedByDay.get(day.serverDayId)?.length)}
                        exerciseName={(id) => {
                          const names = props.exerciseIndex?.namesById(id)
                          return names ? fmt.exerciseName(names) : id
                        }}
                        actualsForRow={actualsForRow}
                        e1rmForRow={e1rmForRow}
                      />
                      </TempoContext.Provider>
              )}
            />
            </ReferenceGrid>
            {props.templateMode && <button className="template-add-week" disabled={weeks.length >= 52} onClick={() => modifyTemplateWeek(weeks.length,'insert')}>＋ {S.block.templateAddWeek}</button>}
          </div>
          </CycleComparison>
        </div>}
        {!props.embedded && !props.templateMode && (previousActive ? <div ref={setHistoryTarget} className="cycle-history-slot" /> : historyRail)}
        {props.embedded?.active && props.embedded.historyTarget && createPortal(historyRail, props.embedded.historyTarget)}
      </div>
      {shiftControl && shiftDay && shiftTarget && <PlanShiftPanel control={shiftControl}
        dayName={trainingDayTheme(shiftDay.rows.find(row => rowTier(row) === 'main')?.name ?? '')}
        anchor={shiftTarget.anchor} onClose={() => setShiftTarget(null)} />}
      {templatePlacement.overlays}
      {blockMenu && props.templateMode && <div className="block-context-menu" role="menu" style={{left:Math.min(blockMenu.x,window.innerWidth-170),top:Math.min(blockMenu.y,window.innerHeight-88)}}>
        {[S.editor.setRestDay,S.editor.blockClear].map((label,i) => <button key={label} role="menuitem" onClick={() => {
          patchSelDay(day => ({...day, rest:i===0, dayType:i===0 ? undefined : 'training', rows:[]}))
          closeBlockEditor(); setBlockMenu(null)
        }}>{label}</button>)}
      </div>}
      {blockMenu && !props.templateMode && <div className="block-context-menu" role="menu" style={{ left: Math.min(blockMenu.x, window.innerWidth - 190), top: Math.min(blockMenu.y, window.innerHeight - 235) }}>
        <button type="button" role="menuitem" disabled={readOnly || !props.restDaysEnabled || !selectedBlockDay || deleteBlockLocked}
          title={deleteBlockLocked ? S.editor.blockDeleteLocked : !props.restDaysEnabled ? S.editor.restUnavailable : undefined}
          onClick={() => {
            if (!sel || !selectedBlockDay || !props.restDaysEnabled || deleteBlockLocked) return
            setWeeksWithHistory(prev => switchBlockDayType(prev, sel.wnum, sel.dow, isBlockTrainingDay(selectedBlockDay) ? 'rest' : 'training'))
            closeBlockEditor(); setBlockMenu(null)
          }}>{selectedBlockDay && isBlockTrainingDay(selectedBlockDay) ? S.editor.setRestDay : S.editor.setTrainingDay}</button>
        <button type="button" role="menuitem" onClick={() => { if (sel) copyGrid(false, [sel]); setBlockMenu(null) }}>{S.editor.blockCopy}</button>
        <button type="button" role="menuitem" disabled={readOnly} onClick={() => { void pasteGrid(); setBlockMenu(null) }}>{S.editor.blockPaste}</button>
        <button type="button" role="menuitem" className="block-copy-week-menu" disabled={!selectedBlockWeek || !canCopyWeekToNext(selectedBlockWeek)}
          onClick={() => { if (selectedBlockWeek) copyWeekToNext(selectedBlockWeek.num); setBlockMenu(null) }}>
          <CopyToNextWeekIcon />{S.editor.copyWeekToNextMenu}
        </button>
        {props.onEditTemplate && <button type="button" role="menuitem" onClick={() => {
          closeBlockEditor(); setBlockMenu(null); templatePlacement.begin()
        }}>{S.block.templateSave}…</button>}
        {selectedBlockWeek && selectedBlockDay && shiftOrdinal(selectedBlockWeek, selectedBlockDay) != null &&
          <button type="button" role="menuitem" onClick={() => {
            const anchor = weeksRef.current?.querySelector(`[data-block-week="${selectedBlockWeek.num}"][data-dow="${selectedBlockDay.dow}"]`)
            if (anchor) setShiftTarget({ dayId: selectedBlockDay.serverDayId!, anchor: anchor.querySelector('.block-shift-action') ?? anchor })
            setBlockMenu(null)
          }}>{S.editor.shiftAction}</button>}
        <button type="button" role="menuitem" disabled={readOnly} onClick={() => { handleClearDay(); setBlockMenu(null) }}>{S.editor.blockClear}</button>
        <button type="button" role="menuitem" disabled={readOnly || !selectedBlockDay || !isBlockOccupiedDay(selectedBlockDay) || deleteBlockLocked}
          title={deleteBlockLocked ? S.editor.blockDeleteLocked : undefined}
          onClick={() => { handleDeleteDay(); setBlockMenu(null) }}>{S.editor.blockDeleteDay}</button>
      </div>}

      {rowDragState && <div role="status" className={`row-drag-status${rowDragState === 'cross-section' ? ' is-warning' : ''}`}>
        {rowDragState === 'cross-section' ? S.editor.rowDragCrossSection : S.editor.rowDragHint}
      </div>}
      <ExercisePopover
        visible={pop.visible} x={pop.x} y={pop.y}
        index={props.exerciseIndex ?? null} query={pop.query}
        activeIndex={activeIndex} onActiveIndexChange={setActiveIndex}
        onPick={onPickHit} onCreateCustom={props.onCreateExercise ? onCreateCustom : undefined}
      />
      <CustomExerciseDialog
        open={createExercise.open}
        initialName={createExercise.initialName}
        initialTier={tierOfTarget(createExercise.bindTarget)}
        saving={creatingExercise}
        error={createExerciseError}
        index={props.exerciseIndex}
        onClose={closeCreateExercise}
        onSubmit={submitCreateExercise}
        onUseExisting={useExistingFromCreate}
      />
    </div>
    </WarmupProvider>
  )
}
