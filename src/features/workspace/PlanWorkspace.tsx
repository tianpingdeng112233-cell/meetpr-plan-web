import { useWorkspaceIntros } from './useWorkspaceIntros'
import { TrainingOneRmProvider, useTrainingOneRm } from '../plan-editor/components/TrainingOneRmRow'
import { DraftChanged, type CreationDraft } from '../plan-editor/creationDraft'
import { saveTemplateBlocks, UnconfirmedCreation, type TemplateBlocks } from './createTemplateBlocks'
import { usePromptDialog } from '../../components/PromptDialog'
import { DaySkipContext, useDaySkips } from '../daySkips'
import { useCoachToast } from './useCoachToast'
import type { PlanObservation } from '../plan-editor/planObservation'
import { beginOperation, type CoachOperation } from './coachOperation'
import { planTemplates } from '../../api/planTemplates'
import { TemplateEditor } from '../plan-editor/TemplateEditor'
import type { PlanTemplate } from '../../api/types'
import { CoachMeetResultsProvider } from '../plan-editor/components/CoachMeetResults'
import { useVip, blockPlan } from '../vip/context'
import { selectPreviousCycle } from './previousCycle'
import { communicationDraftKey, type CommunicationDrafts } from '../chat/CommunicationComposer'
import { registerReloadBlocker } from '../../reloadSafety'
import type { ChatExerciseRefV1 } from '../../api/types'
import type { ExerciseNoteHandle, PlanEditorProps } from '../plan-editor/PlanEditor'
import { BatchContext, useBatch } from '../plan-editor/import/batch/session'
import { deleteOutsideImport } from '../plan-editor/import/batch/lifecycle'
import { BatchDialog } from '../plan-editor/import/batch/BatchDialog'
import { ImportPage } from '../plan-editor/import/batch/ImportPage'
import type { ImportedPlan } from '../plan-editor/import/ImportPlanDialog'
import { getImportStatus, type ImportStatus } from '../../api/planImports'
import type { PlanAction } from '../plan-editor/components/TopBar'
import { getAlertStates, getOverviewAlerts, markPlanViewed, postAlertStates, type AlertState, type SkipRequest, type OverviewAlerts, type TrainingAlert } from '../../api/overviewAlerts'
import { suggestionVersion, useOneRmSuggestions } from './useOneRmSuggestions'
import { TrainingAlertBanners, TrainingAlertToasts } from './TrainingAlertToasts'
import { deriveTrainingAlerts, pendingAlertKeys, requiresDecision, type SetAlertCard, type TrainingAlertCard } from './trainingAlertsModel'
import { overviewItemKeys, type AlertsState } from './overviewBoard'
import { loadCoachInvitation } from '../onboarding/invitation'
import { CoachTour } from './CoachTour'
import { OverviewInvite } from './OverviewInvite'
import { findChatVideo, type ChatVideoTarget } from '../chat/setRef'
import { EditorChat } from '../chat/EditorChat'
import { markVideoViewed } from '../../api/markers'
import type { FeedbackSession, EditorFeedbackHandle } from '../plan-editor/feedbackSession'
import { saveBlockWeekdays } from './blockPlanSettings'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PlanHandoffResponse, AuthUser, ChatConversation, ChatReadState, CoachBindRequest, CoachStudent, ExerciseResponse, ExerciseStatsOverview, PlanResponse, PlanWithChildren, StudentOnboardingProfile, StudentVideo } from '../../api/types'
import {
  getStudentPlanHandoff, getStudentPlans, getPlan, publishPlan, createPlan, createPlanGroup, type GroupBlock, batchDays, patchPlan, getStudentOnboarding,
  markImportedHistory, deletePlan,
} from '../../api/plans'
import { createCustomExercise, deleteCustomExercise, getExerciseUsageStats, listExercises, updateCustomExercise } from '../../api/exercises'
import type { CreateCustomExerciseInput } from '../../api/exercises'
import { ApiException } from '../../api/client'
import { deriveStudentPlanCursor, mapPlanToWeeks, shiftISODate, type Catalog } from '../plan-editor/mapping'
import { displayExerciseName, ExerciseIndex, type DeadliftStylePreference } from '../plan-editor/exerciseIndex'
import { reconcileImportedPlan, resizeServerPlanWeeks } from '../plan-editor/reconcile'
import { saveBlockPlan } from '../plan-editor/saveBlockPlan'
import { PlanEditor } from '../plan-editor/PlanEditor'
import { buildWeeks as buildSampleWeeks } from '../plan-editor/sampleData'
import type { Week } from '../plan-editor/types'
import { planEndISO, todayISO, weekdayIndex } from '../plan-editor/components/PlanCalendarControls'
import { BackfillHistoryDialog, CompletePlanDialog, DeletePlanDialog, NewPlanDialog } from './PlanDialogs'
import { getBindRequests, getExerciseStatsOverview, getStudentVideos, refreshCoachStudents } from '../../api/coach'
import { pendingVideos } from './studentRailModel'
import { StudentRail } from './StudentRail'
import { CoachShell, type CoachView } from './CoachShell'
import { OverviewWall } from './OverviewWall'
import { REQUEST_POLL_INTERVAL_MS } from './RequestsPage'
import { CatalogPage } from '../catalog/CatalogPage'
import { navigateCoachView, normalizeCoachView, legacyCoachLocation, workspacePageSession } from './coachViewNavigation'
import { TrackingDashboard } from './TrackingDashboard'
import { clearDraftMirror } from '../plan-editor/draftMirror'
import { listConversations } from '../../api/chat'
import { isSessionExpired } from '../../api/errors'
import { unreadTotal } from '../chat/chatModel'
import { useVisiblePolling } from '../chat/useVisiblePolling'
import { chatOutbox } from '../chat/chatOutbox'
import { fmt, resolveLocale, S } from '../../i18n/strings'
import { createKeyedRequestVersions } from './requestVersions'
import {
  currentPublishedWeekTonnage,
  FAILED_ROSTER_DATUM,
  isFailedRosterDatum,
  type RosterDataByStudent,
} from './rosterOverview'

interface Props { onLogout: () => void | Promise<void>; me: AuthUser; tourPending?: boolean }
type Loaded = { plan: PlanWithChildren; weeks: Week[]; weeksCount: number; serverWeeks?: Week[] }
type WorkspaceRetry =
  | { kind: 'plans'; id: string; fallback: string }
  | { kind: 'boot'; fallback: string }
  | { kind: 'student'; id: string; fallback: string; openEditor: boolean; targetPlanId?: string }
  | { kind: 'plan'; id: string; fallback: string; newDraftWeekdays?: number[] }
type WorkspaceError = { message: string; retry: WorkspaceRetry }
const NO_EXERCISES: ExerciseResponse[] = []
const catalogEntry = (e: ExerciseResponse) => ({ name: displayExerciseName(e.name), nameEn: e.name_en, custom: e.created_by_coach_id != null })
const catalogOf = (exercises: ExerciseResponse[]): Catalog => new Map(exercises.map(e => [e.id, catalogEntry(e)]))
const LAST_PLAN_PREFIX = 'mpw.lastPlan.'
const BIND_REQUESTS_KEY = 'bind-requests'
// The first plan is what opens by default, so freshly imported history must not lead.
const sortedPlans = (list: PlanResponse[]) => [...list].sort((a, b) => (
  Number(!!a.imported_history) - Number(!!b.imported_history) ||
  new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
))

function readDismissals(key: string): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(value)) return new Set(value.filter((v): v is string => typeof v === 'string'))
  } catch { /* Storage may be unavailable. */ }
  return new Set()
}

function useTrainingAlertDelivery(coachId: string, cards: TrainingAlertCard[], states?: AlertState[], status?: ReturnType<typeof useOneRmSuggestions>['status']) {
  // Keep the legacy ending storage format readable by older clients.
  const stores = useMemo(() => [
    { key: `meetpr:plan-ending-dismissed:${coachId}`, prefix: 'ending:' },
    { key: `meetpr:training-set-dismissed:${coachId}`, prefix: 'set:' },
  ], [coachId])
  const localKeys = useCallback(() => stores.flatMap(({ key, prefix }) =>
    [...readDismissals(key)].map(id => prefix + id)), [stores])
  const [dismissed, setDismissed] = useState(() => new Set(localKeys()))
  const [batch, setBatch] = useState<string[]>([])
  const collapse = useCallback((keep: string[] = []) => setBatch(keep), [])
  const shown = useRef(new Set<string>())
  const retryShown = useRef(new Set<string>())
  const [failedFor, setFailedFor] = useState<AlertState[]>()
  const online = states && states !== failedFor

  // Dismissals are permanent for a node. A stale poll or a storage event from
  // a tab that just migrated its keys must never bring those cards back.
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (!stores.some(store => event.key === store.key)) return
      const keys = localKeys()
      setDismissed(previous => new Set([...previous, ...keys]))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [localKeys, stores])

  const migrated = useRef(false)
  useEffect(() => {
    if (!states) return
    const remote = states.filter(state => state.dismissed_at).map(state => state.key)
    if (remote.length) setDismissed(previous => new Set([...previous, ...remote]))
    if (migrated.current) return
    migrated.current = true
    const pending = new Set(localKeys())
    if (!pending.size) return
    void postAlertStates('dismissed', [...pending]).then(() => {
      // A concurrent offline dismissal may have landed during upload.
      for (const { key, prefix } of stores) {
        const saved = readDismissals(key)
        const remaining = [...saved].filter(id => !pending.has(prefix + id))
        if (remaining.length === saved.size) continue
        try {
          if (remaining.length) localStorage.setItem(key, JSON.stringify(remaining))
          else localStorage.removeItem(key)
        } catch { /* Retrying this idempotent upload on next load is safe. */ }
      }
    }).catch(() => setFailedFor(states))
  }, [states, localKeys, stores])

  const visible = useMemo(() => {
    const hidden = new Set(dismissed)
    for (const state of states ?? []) if (state.dismissed_at) hidden.add(state.key)
    return cards.filter(card => requiresDecision(card) || !hidden.has(card.alertKey))
  }, [cards, dismissed, states])

  useEffect(() => {
    if (document.visibilityState !== 'visible' || !online) {
      const keep = new Set(visible.filter(card => card.kind === 'one_rm' && status?.(card)).map(card => card.alertKey))
      setBatch(previous => previous.filter(key => keep.has(key)))
      return
    }
    const pending = pendingAlertKeys(visible, states)
    const fresh = pending.filter(key => !shown.current.has(key))
    const current = new Set(visible.map(card => card.alertKey))
    setBatch(previous => [...fresh, ...previous.filter(key => current.has(key))])
    const writes = [...fresh, ...pending.filter(key => retryShown.current.has(key))]
    if (!writes.length) return
    writes.forEach(key => retryShown.current.delete(key))
    fresh.forEach(key => shown.current.add(key))
    void postAlertStates('shown', writes).catch(() => {
      writes.forEach(key => retryShown.current.add(key))
      setFailedFor(states)
    })
  }, [visible, states, online, status])

  const dismissByKey = (selected: TrainingAlertCard[]) => {
    if (!selected.length) return
    const keys = selected.map(card => card.alertKey)
    setDismissed(previous => new Set([...previous, ...keys]))
    const saveLocally = () => {
      for (const { key, prefix } of stores) {
        const matching = keys.filter(id => id.startsWith(prefix))
        if (!matching.length) continue
        const saved = readDismissals(key)
        matching.forEach(id => saved.add(id.slice(prefix.length)))
        try { localStorage.setItem(key, JSON.stringify([...saved])) } catch { /* Still dismissed in this session. */ }
      }
    }
    if (!online) return saveLocally()
    void postAlertStates('dismissed', keys).catch(() => { setFailedFor(states); saveLocally() })
  }

  const hideArrival = (key: string) => setBatch(current => current.filter(k => k !== key))
  return { visible, batch, collapse, hideArrival, dismissByKey }
}

function rejectsCreateAnchorWeekday(error: unknown): error is ApiException {
  if (!(error instanceof ApiException) || error.status !== 400) return false
  const issues = error.details.issues
  return Array.isArray(issues) && issues.some((issue) => {
    if (typeof issue !== 'object' || issue === null) return false
    const path = Reflect.get(issue, 'path')
    return Array.isArray(path) && path.includes('anchor_weekday')
  })
}

async function readPreparedPlan(id: string, newDraftWeekdays?: number[], guard?: CreationDraft) {
  let full = await getPlan(id)
  guard?.check(full)
  if (newDraftWeekdays && full.rest_days_enabled && full.status === 'draft' && !full.days.length) {
    const first = weekdayIndex(full.start_date)
    const body = {
      expected_updated_at: full.updated_at,
      delete_day_ids: [],
      upsert_days: Array.from({ length: full.plan_weeks }, (_, week) => newDraftWeekdays.map(weekday => {
        const offset = (weekday - first + 7) % 7
        return { week_number: week + 1, day_of_week: offset + 1, sort_order: offset, is_rest: false, exercises: [] }
      })).flat(),
    }
    if (guard) return guard.write(body)
    try { full = await batchDays(id, body) }
    catch {
      // Creation already succeeded. Re-read in case the acknowledgement was lost.
      full = await getPlan(id)
    }
  }
  return full
}

export function PlanWorkspace({ onLogout, me, tourPending }: Props) {
  const { alert, confirm, dialog } = usePromptDialog()
  const vip = useVip()
  // One exercise library. Names, search and binding all derive from it.
  const [library, setLibrary] = useState<ExerciseResponse[] | null>(null)
  const [deadliftStyle, setDeadliftStyle] = useState<DeadliftStylePreference>()
  const exerciseList = library ?? NO_EXERCISES
  const catalog = useMemo(() => library && catalogOf(library), [library])
  const [students, setStudents] = useState<CoachStudent[]>([])
  const activeStudents = useMemo(() => students.filter(student => student.bond_status !== 'ended'), [students])
  const [studentId, setStudentId] = useState<string>('')
  const [editorFeedback, setEditorFeedback] = useState<{ studentId: string; session: FeedbackSession | null } | null>(null)
  // Card B can call editorFeedbackRef.current.openFeedbackVideo(id), or omit id for first pending.
  const editorFeedbackRef = useRef<EditorFeedbackHandle>(null)
  const viewedRequests = useRef(new Map<string, Promise<void>>())
  const confirmedViews = useRef(new Map<string, string>())
  useEffect(() => { setEditorFeedback(current => current?.studentId === studentId ? current : null) }, [studentId])

  const [showTour, setShowTour] = useState(tourPending === true)
  const [selectedView, setView] = useState<CoachView>()
  const view = selectedView ?? (tourPending ? 'board' : 'editor')
  const [legacy] = useState(legacyCoachLocation)
  const pageSession = useMemo(() => workspacePageSession(me.id), [me.id])
  const signOut = () => {
    pageSession.clear()
    return onLogout()
  }
  const templateSessionKey = `meetpr.template-editor.${me.id}`
  const [resumeTemplate] = useState<{studentId:string; templateId:string} | null>(() => {
    try {
      const value = JSON.parse(sessionStorage.getItem(templateSessionKey) ?? 'null')
      return typeof value?.studentId === 'string' && typeof value.templateId === 'string' ? value : null
    } catch {return null}
  })
  const [templateSession, setTemplateSession] = useState<{template:PlanTemplate; isNew:boolean} | null>(null)
  const [templateTarget, setTemplateTarget] = useState<{plan:string} | {student:string} | null>(null)
  useEffect(() => {
    if (view === 'editor' && templateTarget) setTemplateTarget(null)
  }, [templateTarget, view])
  const [alerts, setAlerts] = useState<AlertsState & { data?: OverviewAlerts }>({ status: 'loading' })
  const today = todayISO()
  const [blockNotice, setBlockNotice] = useCoachToast(3500)
  const { byDay, readRequests, readSkips, busy, decide } = useDaySkips(setBlockNotice, () => refreshAlerts(true))
  const [suggestionNotice, showSuggestionNotice] = useCoachToast(2200)
  const suggestions = useOneRmSuggestions(
    (id, lift, kg) => oneRm.adopt(id, lift, kg), showSuggestionNotice, () => refreshAlerts(true),
    id => noteOneRmWrite(id), alerts.data?.one_rm_suggestions,
  )
  const { resolved } = suggestions
  const previousCards = useRef<TrainingAlertCard[]>([])
  const cards = useMemo(() => alerts.data
    ? deriveTrainingAlerts(alerts.data, new Set(activeStudents.map(s => s.id)), today, previousCards.current)
      .filter(card => {
        if (card.kind === 'one_rm') return !resolved.has(suggestionVersion(card))
        if (card.kind !== 'skip') return true
        const skip = byDay.get(card.request.plan_day_id)
        return skip?.status === 'pending' && skip.id === card.request.request_id
      })
    : [], [alerts.data, activeStudents, today, byDay, resolved])
  useEffect(() => { previousCards.current = cards }, [cards])
  const [alertStates, setAlertStates] = useState<AlertState[]>()

  // Freeze the red reminders for this editor visit before a successful
  // plan-viewed response removes them from the shared polling result.
  const [visitAlerts, setVisitAlerts] = useState<SetAlertCard[]>([])
  const rememberAlerts = useCallback((id: string) => {
    const red = cards.filter((c): c is SetAlertCard => c.studentId === id && 'items' in c)
    setVisitAlerts(previous => {
      const retained = previous.filter(c => c.studentId === id)
      const added = red.filter(c => !retained.some(item => item.kind === c.kind))
      if (!added.length && retained.length === previous.length) return previous
      return [...retained, ...added]
    })
  }, [cards])
  useEffect(() => {
    rememberAlerts(view === 'editor' ? studentId : '')
  }, [view, studentId, rememberAlerts])
  const alertsVersion = useRef(0)
  const [reminderNavigation, setReminderNavigation] = useState(0)
  const [newPlanStart, setNewPlanStart] = useState<string | undefined>()
  const [todayIntent, setTodayIntent] = useState<{ date: string; token: number } | null>(null)
  const [dayIntent, setDayIntent] = useState<import('../plan-editor/PlanEditor').PlanDayIntent | null>(null)
  const [accepted, setAccepted] = useState<CoachBindRequest | null>(null)
  useEffect(() => { if (view !== 'board') setAccepted(null) }, [view])
  const [openedEndedId, setOpenedEndedId] = useState('')
  const [bindRequests, setBindRequests] = useState<CoachBindRequest[] | null>(null)
  const [conversations, setConversations] = useState<ChatConversation[] | null>(null)
  const [sessionDead, setSessionDead] = useState(false)
  const [bindLostIds, setBindLostIds] = useState<Set<string>>(() => new Set())
  const chatPreference = `meetpr:editor-communication:${me.id}`
  const [chatOpen, setChatOpen] = useState(() => { try { return localStorage.getItem(chatPreference) !== 'false' } catch { return true } })
  const changeChatOpen = (open: boolean) => {
    setChatOpen(open)
    try { localStorage.setItem(chatPreference, String(open)) } catch { /* Session state still works. */ }
  }
  const [communicationDrafts, setCommunicationDrafts] = useState<CommunicationDrafts>({})
  const communicationDraftRef = useRef(communicationDrafts)
  communicationDraftRef.current = communicationDrafts
  useEffect(() => registerReloadBlocker(() => Object.values(communicationDraftRef.current).some(draft => !!draft.text.trim() || draft.images.length > 0 || !!draft.busy)), [])
  const [chatVideoIntent, setChatVideoIntent] = useState<{ studentId: string; target: ChatVideoTarget } | null>(null)
  const exerciseNoteRef = useRef<ExerciseNoteHandle>(null)
  const [exerciseNoteIntent, setExerciseNoteIntent] = useState<{ studentId: string; target: ChatExerciseRefV1 } | null>(null)
  const intentSequence = useRef(0)
  const [editorIntent, setEditorIntent] = useState<{ studentId: string; kind: 'videos' | 'chat'; ready: boolean } | null>(null)
  const [chatActiveId, setChatActiveId] = useState<string | null>(null)
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({})
  const [commandExerciseId, setCommandExerciseId] = useState<string | null>(null)
  const [plans, setPlans] = useState<PlanResponse[]>([])
  const [handoffByStudent, setHandoffByStudent] = useState<Record<string, PlanHandoffResponse | null | undefined>>({})
  const [plansByStudent, setPlansByStudent] = useState<Record<string, PlanResponse[]>>({})
  const [rosterDataByStudent, setRosterDataByStudent] = useState<RosterDataByStudent>({})
  // Same three-state convention as TrackingDashboard:
  // undefined = loading/not fetched, null = failed, array = successful (including empty).
  const [videosByStudent, setVideosByStudent] = useState<Record<string, StudentVideo[] | null | undefined>>({})
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null)
  const [planId, setPlanId] = useState<string>('')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<WorkspaceError | null>(null)
  const [booting, setBooting] = useState(true)
  const shellVisible = !booting && !error && view !== 'template'
  const hasActiveStudents = activeStudents.length > 0
  const [recoveryBlocked, setRecoveryBlocked] = useState<boolean>()
  const studentsWithPlans = vip.enforced && vip.state?.status === 'expired'
    ? [] : activeStudents.filter(s => plansByStudent[s.id]?.length)
  const whatsNew = useWorkspaceIntros({
    coach:me.id, booting, hasStudents:hasActiveStudents, hasPlan:studentsWithPlans.length > 0,
    waiting:!!vip.loading || (view === 'editor' && !!planId && recoveryBlocked === undefined),
    blocked:!!error || sessionDead || showTour || !!vip.dialogOpen || !!recoveryBlocked || view === 'template',
  })
  const showEditorPreview = !hasActiveStudents && !(studentId && (openedEndedId === studentId || legacy?.studentId === studentId))
  useEffect(() => {
    if (shellVisible) pageSession.save(view, showEditorPreview ? null : studentId)
  }, [shellVisible, pageSession, view, showEditorPreview, studentId])
  const delivery = useTrainingAlertDelivery(me.id, cards, shellVisible ? alertStates : undefined, shellVisible ? suggestions.status : undefined)
  const [bootAttempt, setBootAttempt] = useState(0)
  const [studentSwitching, setStudentSwitching] = useState(false)
  const [errorRetrying, setErrorRetrying] = useState(false)
  const [creationDialog, setCreationDialog] = useState<'manual' | 'import' | null>(null)
  const [studentImport, setStudentImport] = useState<(ImportStatus & { studentId: string }) | null>(null)
  useEffect(() => {
    setStudentImport(prev => prev?.studentId === studentId ? prev : null)
    if (!studentId) return
    let live = true
    void getImportStatus(studentId).then(status => {
      if (live) setStudentImport(status.enabled === true ? { ...status, studentId } : null)
    }).catch(() => { if (live) setStudentImport(null) })
    return () => { live = false }
  }, [studentId, vip.paidVersion, today])
  const importStatus = studentImport?.studentId === studentId ? studentImport : null
  const selectedStudentRef = useRef(studentId)
  selectedStudentRef.current = studentId
  const [actionPlan, setActionPlan] = useState<PlanResponse | null>(null)
  const [actionTrainingDays, setActionTrainingDays] = useState(0)
  const [settingsTarget, setSettingsTarget] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [completeOpen, setCompleteOpen] = useState(false)
  const [backfillOpen, setBackfillOpen] = useState(false)
  const [backfilling, setBackfilling] = useState(false)
  const [backfillError, setBackfillError] = useState('')
  const [completing, setCompleting] = useState(false)
  const [completeError, setCompleteError] = useState('')
  // Student and plan requests can resolve out of order when a coach switches
  // quickly. A single generation covers both levels so an old response can
  // never pair one student's label with another student's editable plan.
  const loadGeneration = useRef(0)
  const previousPlan = loaded ? selectPreviousCycle(plans, loaded.plan) : null
  const [previousResult, setPreviousResult] = useState<{
    owner: string; id: string; full?: PlanWithChildren; failed?: boolean
  } | null>(null)
  const [previousAttempt, setPreviousAttempt] = useState(0)
  useEffect(() => {
    if (!loaded || !previousPlan) return
    const generation = loadGeneration.current
    const owner = loaded.plan.id, id = previousPlan.id
    let cancelled = false
    setPreviousResult({ owner, id })
    void getPlan(id).then(plan => {
      if (!cancelled && generation === loadGeneration.current) {
        readSkips(plan)
        setPreviousResult({ owner, id, full: plan })
      }
    }).catch(() => {
      if (!cancelled && generation === loadGeneration.current) setPreviousResult({ owner, id, failed: true })
    })
    return () => { cancelled = true }
  }, [loaded?.plan.id, previousPlan?.id, previousAttempt])
  const previousFull = previousResult?.owner === loaded?.plan.id && previousResult?.id === previousPlan?.id ? previousResult : null
  const previousWeeks = useMemo(() => previousFull?.full && catalog ? mapPlanToWeeks(previousFull.full, catalog) : undefined, [previousFull?.full, catalog])
  const previousCycle: PlanEditorProps['previousCycle'] = previousPlan ? {
    plan: { ...(previousFull?.full ?? previousPlan), name: previousPlan.name, status: previousPlan.status, pending_revision_saved_at: previousPlan.pending_revision_saved_at }, weeks: previousWeeks,
    pastPlan: handoffByStudent[studentId]?.plans.find(item => item.id === previousPlan.id)?.handoff_status === 'past',
    restDaysEnabled: previousFull?.full?.rest_days_enabled === true,
    failed: previousFull?.failed,
    onRetry: () => setPreviousAttempt(attempt => attempt + 1),
    onSave: previousPlan.status === 'published' && students.find(student => student.id === previousPlan.trainee_id)?.bond_status !== 'ended'
      ? async (weeks, _start, _unused, onProgress, deletedDayIds) => {
        const result = await saveBlockPlan(previousPlan.id, weeks, onProgress, { published: true, catalog: catalog ?? undefined, deletedDayIds })
        if (result.planWeeks != null && result.planStartDate && result.planEndDate) {
          const calendar = { plan_weeks: result.planWeeks, start_date: result.planStartDate, end_date: result.planEndDate }
          updateStudentPlans(previousPlan.trainee_id, plans => plans.map(plan => plan.id === previousPlan.id ? { ...plan, ...calendar } : plan))
          setPreviousResult(current => current?.id === previousPlan.id && current.full ? { ...current, full: { ...current.full, ...calendar } } : current)
        }
        return result
      } : undefined,
    onPlanRefreshed: plan => {
      readSkips(plan)
      setPreviousResult(current => current?.id === plan.id ? { ...current, full: plan } : current)
      updateStudentPlans(plan.trainee_id, plans => plans.map(item => item.id === plan.id ? plan : item))
    },
    onPendingRevisionSavedAtChange: savedAt => {
      updateStudentPlans(previousPlan.trainee_id, plans => plans.map(plan => plan.id === previousPlan.id ? { ...plan, pending_revision_saved_at: savedAt } : plan))
    },
  } : undefined
  const inboxRequest = useRef(0)
  const rosterBackgroundGeneration = useRef(0)
  const rosterVersion = useRef(0)
  const planRequestVersions = useRef(createKeyedRequestVersions())
  // The plan list a student is being opened with. A background refresh waits for it.
  const foregroundPlans = useRef<Promise<unknown>>()
  const foregroundPlansByStudent = useRef(new Map<string, Promise<unknown>>())
  const videoRequestVersions = useRef(createKeyedRequestVersions())
  const rosterDataRequestVersions = useRef(createKeyedRequestVersions())
  const rosterOverviewRequests = useRef(new Map<string, {
    version: number
    promise: Promise<ExerciseStatsOverview>
    writes: number
  }>())
  // Spec 069: counted per athlete whenever a training 1RM write is known to
  // have finished (a number typed in the profile card, a suggestion adopted).
  // A profile or overview read that was in flight across such a write may hold
  // the older number, so it is read again instead of applied: what the page
  // shows always comes from a read that began after the last known write.
  const oneRmWrites = useRef(new Map<string, number>())
  const latestProfileRead = useRef(new Map<string, { foreground: boolean }>())
  const bindRequestVersions = useRef(createKeyedRequestVersions())
  const plansByStudentRef = useRef<Record<string, PlanResponse[]>>({})
  const rosterDataByStudentRef = useRef<RosterDataByStudent>({})
  // Shared across per-student ExerciseIndex instances so in-session picks keep
  // influencing ordering after the coach switches students.
  const exerciseUsage = useRef(new Map<string, number>())
  const index = useMemo(() => library && new ExerciseIndex(library, { deadliftStyle }, exerciseUsage.current), [library, deadliftStyle])
  const leaveGuardRef = useRef<(() => Promise<boolean>) | null>(null)
  const viewTransitioning = useRef(false)
  // Several exits can overlap (e.g. a student click during a cycle GET).
  // Replacing the editor drops all its tickets. A late finally can only remove its own.
  const [pendingLeaves, setPendingLeaves] = useState<(symbol | number)[]>([])
  const viewSwitching = pendingLeaves.length > 0
  const replaceEditor = useCallback((id: string) => {
    setPlanId(id)
    setPendingLeaves([])
  }, [])
  const releaseFreeze = (ticket: symbol | number) => {
    setPendingLeaves(current => current.includes(ticket) ? current.filter(item => item !== ticket) : current)
  }
  const withEditorFrozen = async <T,>(leave: () => Promise<T>, ticket: symbol | number = Symbol()) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setPendingLeaves(current => [...current, ticket])
    try { return await leave() }
    finally { releaseFreeze(ticket) }
  }
  // `inert` (set via effect — not in React 18's JSX types) freezes the whole
  // editor subtree: no Tab focus, no clicks on menus/dialogs above the shield.
  const editorShellRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = editorShellRef.current
    if (!el) return
    if (viewSwitching) el.setAttribute('inert', '')
    else el.removeAttribute('inert')
  }, [viewSwitching])

  const errText = (e: unknown, fb: string) => (e instanceof ApiException ? `${fb}（${e.code}）` : fb)
  const refreshAlerts = useCallback(async (fresh = false) => {
    const version = ++alertsVersion.current
    // A stalled optional endpoint must not stop the existing overview poll.
    let timeout: number | undefined
    try {
      const unavailable = new Promise<undefined>(resolve => { timeout = window.setTimeout(resolve, 5000) })
      const stateRequest = Promise.race([getAlertStates().then(result => result.states), unavailable]).catch(() => undefined)
      const data = await getOverviewAlerts(fresh)
      if (version !== alertsVersion.current) return
      // A slow shown/dismissed lookup must not reorder this snapshot after a newer plan detail.
      readRequests(data.skip_requests ?? [])
      const states = await stateRequest
      if (version !== alertsVersion.current) return
      setAlerts({ status: 'ready', data })
      // useVisiblePolling rechecks server state when the tab becomes visible.
      setAlertStates(document.visibilityState === 'visible' ? states : undefined)
    } catch (error) {
      if (version === alertsVersion.current) setAlerts(current => error instanceof ApiException && error.status === 404 ? { status: 'unavailable' } : { ...current, status: 'failed' })
    } finally {
      window.clearTimeout(timeout)
    }
  }, [readRequests])
  useVisiblePolling(refreshAlerts, REQUEST_POLL_INTERVAL_MS, { enabled: !sessionDead, immediate: true })
  useEffect(() => {
    if (view === 'board') void refreshAlerts()
  }, [view, refreshAlerts])
  const acknowledgePlanView = (id: string, editorVisit = true) => {
    if (students.find(student => student.id === id)?.bond_status === 'ended') return
    if (editorVisit) rememberAlerts(id)
    void markPlanViewed(id).then(() => {
      ++alertsVersion.current
      setAlerts(current => current.data ? { ...current, data: { ...current.data, training: current.data.training.filter(item => item.student_id !== id) } } : current)
    }).catch(() => undefined)
  }

  // The workspace owns the login-session cache so leaving overview preserves it,
  // while logging out/unmounting drops both resolved and in-flight invitations.
  const invitationRequest = useRef<ReturnType<typeof loadCoachInvitation> | null>(null)
  const loadOverviewInvitation = useCallback(() => {
    invitationRequest.current ??= loadCoachInvitation().catch(error => {
      invitationRequest.current = null
      throw error
    })
    return invitationRequest.current
  }, [])

  const refreshBindRequests = useCallback(async () => {
    const version = bindRequestVersions.current.issue(BIND_REQUESTS_KEY)
    try {
      const rows = await getBindRequests()
      if (!bindRequestVersions.current.isLatest(BIND_REQUESTS_KEY, version)) return
      setBindRequests(rows)
      return rows
    } catch (caught) {
      if (isSessionExpired(caught)) setSessionDead(true)
    }
  }, [])
  const applyBindRequests = useCallback((rows: CoachBindRequest[]) => {
    // A successful accept/reject is newer authority than every list request
    // already in flight, so those responses must not resurrect the card/badge.
    bindRequestVersions.current.invalidate(BIND_REQUESTS_KEY)
    setBindRequests(rows)
  }, [])

  const updateRosterData = useCallback((id: string, patch: RosterDataByStudent[string]) => {
    const next = {
      ...rosterDataByStudentRef.current,
      [id]: { ...rosterDataByStudentRef.current[id], ...patch },
    }
    rosterDataByStudentRef.current = next
    setRosterDataByStudent(next)
  }, [])

  const fetchStudentPlans = useCallback(async (id: string, canApply: () => boolean = () => true) => {
    const version = planRequestVersions.current.issue(id)
    try {
      const rows = sortedPlans(await getStudentPlans(id))
      if (!canApply() || !planRequestVersions.current.isLatest(id, version)) return null
      const next = { ...plansByStudentRef.current, [id]: rows }
      plansByStudentRef.current = next
      setPlansByStudent(next)
      updateRosterData(id, { plansError: false })
      return rows
    } catch (caught) {
      if (canApply() && planRequestVersions.current.isLatest(id, version)) {
        updateRosterData(id, { plansError: true })
      }
      throw caught
    }
  }, [updateRosterData])

  const fetchForegroundPlans = useCallback((id: string) => {
    const request = fetchStudentPlans(id).finally(() => {
      if (foregroundPlansByStudent.current.get(id) === request) foregroundPlansByStudent.current.delete(id)
    })
    foregroundPlansByStudent.current.set(id, request)
    return request
  }, [fetchStudentPlans])

  const markEditorVideoViewed = useCallback((id: string) => {
    const existing = viewedRequests.current.get(id)
    if (existing) return existing
    if (videosByStudent[studentId]?.find(video => video.id === id)?.viewed_at != null) return Promise.resolve()
    const owner = studentId
    const request = markVideoViewed(id).then(result => {
      const viewedAt = result?.viewed_at ?? new Date().toISOString()
      confirmedViews.current.set(id, viewedAt)
      setVideosByStudent(current => ({ ...current, [owner]: current[owner]?.map(video => video.id === id ? { ...video, viewed_at: viewedAt } : video) }))
    }).catch(error => { viewedRequests.current.delete(id); throw error })
    viewedRequests.current.set(id, request)
    return request
  }, [studentId, videosByStudent])

  const refreshStudentVideos = useCallback(async (id: string, canApply: () => boolean = () => true) => {
    const version = videoRequestVersions.current.issue(id)
    // Keep a successful list mounted during an in-place refresh (feedback,
    // viewed state, calibration). First load and failure retries still expose
    // the loading state instead of a misleading empty array.
    setVideosByStudent((prev) => (
      Array.isArray(prev[id]) ? prev : { ...prev, [id]: undefined }
    ))
    try {
      const rows = await getStudentVideos(id)
      if (!canApply() || !videoRequestVersions.current.isLatest(id, version)) return
      setVideosByStudent((prev) => ({ ...prev, [id]: rows.map(video => confirmedViews.current.has(video.id) ? { ...video, viewed_at: confirmedViews.current.get(video.id)! } : video) }))
    } catch {
      if (!canApply() || !videoRequestVersions.current.isLatest(id, version)) return
      setVideosByStudent((prev) => ({ ...prev, [id]: null }))
    }
  }, [])

  const fetchRosterOverview = useCallback(async function read(
    id: string,
    canApply: () => boolean = () => true,
    force = false,
  ): Promise<void> {
    const cached = rosterDataByStudentRef.current[id]?.overview
    if (!force && cached !== undefined) return
    const key = `overview:${id}`
    let request = rosterOverviewRequests.current.get(id)
    if (!request) {
      const version = rosterDataRequestVersions.current.issue(key)
      const promise = getExerciseStatsOverview(id)
      request = { version, promise, writes: oneRmWrites.current.get(id) ?? 0 }
      rosterOverviewRequests.current.set(id, request)
      const clearRequest = () => {
        if (rosterOverviewRequests.current.get(id) === request) {
          rosterOverviewRequests.current.delete(id)
        }
      }
      void promise.then(clearRequest, clearRequest)
    }
    const stale = () => (oneRmWrites.current.get(id) ?? 0) !== request.writes
    try {
      const overview = await request.promise
      if (!canApply() || !rosterDataRequestVersions.current.isLatest(key, request.version)) return
      if (stale()) return read(id, canApply, true)
      updateRosterData(id, { overview })
    } catch {
      if (!canApply() || !rosterDataRequestVersions.current.isLatest(key, request.version)) return
      if (stale()) return read(id, canApply, true)
      if (rosterDataByStudentRef.current[id]?.overview === undefined)
        updateRosterData(id, { overview: FAILED_ROSTER_DATUM })
    }
  }, [updateRosterData])

  // Tracking tab reuses the roster overview cache — one GET per student, ever (rate-limit budget).
  const ensureTrackingOverview = useCallback((id: string) => {
    void fetchRosterOverview(id, () => true, isFailedRosterDatum(rosterDataByStudentRef.current[id]?.overview))
  }, [fetchRosterOverview])

  const fetchRosterProfile = useCallback(async (
    id: string,
    canApplyPreload?: () => boolean,
  ): Promise<StudentOnboardingProfile | null | undefined> => {
    const key = `profile:${id}`
    if (rosterDataByStudentRef.current[id]?.profileError) updateRosterData(id, { profileError: false })
    // Only the newest read counts as "in flight": an older one that a newer
    // read has superseded will return without applying or repeating anything.
    const mine = { foreground: !canApplyPreload }
    latestProfileRead.current.set(id, mine)
    // The answer in hand when a write made us read again. If the repeat fails,
    // it is still better than nothing: the editor waits on it for the stance.
    let earlier: { profile: StudentOnboardingProfile | null } | undefined
    try {
      for (;;) {
        const version = rosterDataRequestVersions.current.issue(key)
        const writes = oneRmWrites.current.get(id) ?? 0
        const superseded = () => canApplyPreload?.() === false || !rosterDataRequestVersions.current.isLatest(key, version)
        try {
          const profile = await getStudentOnboarding(id).catch(error => {
            if (error instanceof ApiException && error.status === 404 && error.code === 'ONBOARDING_NOT_FOUND') return null
            throw error
          })
          if (superseded()) return undefined
          // A training 1RM write finished while this was in flight: read again.
          if ((oneRmWrites.current.get(id) ?? 0) !== writes) { earlier = { profile }; continue }
          updateRosterData(id, { profile, profileError: false })
          return profile
        } catch {
          if (superseded()) return undefined
          if ((oneRmWrites.current.get(id) ?? 0) !== writes) continue
          // The cached profile already includes optimistic writes. The earlier
          // response is only a fallback for a first load (including stance).
          const cached = rosterDataByStudentRef.current[id]?.profile
          const kept = cached ?? (earlier ? earlier.profile : cached)
          if (kept !== undefined) {
            updateRosterData(id, { profile: kept, profileError: false })
            return kept
          }
          updateRosterData(id, { profile: undefined, profileError: true })
          return undefined
        }
      }
    } finally {
      if (latestProfileRead.current.get(id) === mine) latestProfileRead.current.delete(id)
    }
  }, [updateRosterData])

  /** A training 1RM write for this athlete finished: bring the cached profile and overview back in line with the server. */
  const noteOneRmWrite = useCallback((id: string) => {
    oneRmWrites.current.set(id, (oneRmWrites.current.get(id) ?? 0) + 1)
    // The newest read, if still in flight, notices the new count and repeats
    // itself. Starting another would supersede it, and its caller (the editor
    // loading this athlete) would be left without the profile it waits for.
    if (!latestProfileRead.current.has(id)) void fetchRosterProfile(id)
    if (!rosterOverviewRequests.current.has(id) && rosterDataByStudentRef.current[id]?.overview !== undefined)
      void fetchRosterOverview(id, () => true, true)
  }, [fetchRosterOverview, fetchRosterProfile])

  // Spec 069: the coach edits a training 1RM in the profile card. Show the
  // saved number at once, then read the athlete again (see oneRmWrites).
  const oneRm = useTrainingOneRm((id, lift, kg) => {
    const { profile, overview } = rosterDataByStudentRef.current[id] ?? {}
    updateRosterData(id, {
      ...(profile && { profile: { ...profile, [`${lift}_1rm_kg`]: kg } }),
      ...(overview && !isFailedRosterDatum(overview) && { overview: { ...overview, one_rm: { ...overview.one_rm, [lift]: kg } } }),
    })
    noteOneRmWrite(id)
    // A manual edit also answers the suggestion for that lift. Take the card
    // away now: the refresh may be dropped, and the server would refuse it.
    const answered = previousCards.current.find(card => card.kind === 'one_rm' && card.studentId === id && card.suggestion.lift === lift)
    if (answered?.kind === 'one_rm') suggestions.retire(answered)
    void refreshAlerts(true)
  }, showSuggestionNotice)
  // An athlete unbound while a number was being typed: nothing to save to.
  const { drafts: oneRmDrafts, release: releaseOneRm } = oneRm
  useEffect(() => {
    for (const id of Object.keys(oneRmDrafts)) if (oneRmDrafts[id] && students.find(s => s.id === id)?.bond_status === 'ended') releaseOneRm(id)
  }, [students, oneRmDrafts, releaseOneRm])
  const [profileRequest, setProfileRequest] = useState<{ studentId: string; token: number }>()
  const clearProfileRequest = useCallback(() => setProfileRequest(undefined), [])

  const fetchRosterWeekTonnage = useCallback(async (
    id: string,
    canApply: () => boolean = () => true,
  ) => {
    const key = `week-tonnage:${id}`
    const version = rosterDataRequestVersions.current.issue(key)
    let handoff: PlanHandoffResponse | null = null
    let weekTonnageKg: RosterDataByStudent[string]['weekTonnageKg'] = null
    let currentPlan: PlanWithChildren | null = null
    let planCursor: RosterDataByStudent[string]['planCursor'] = null
    try {
      handoff = await getStudentPlanHandoff(id)
      if (handoff.current_plan_id) {
        const plan = await getPlan(handoff.current_plan_id)
        currentPlan = plan
        weekTonnageKg = currentPublishedWeekTonnage(plan)
        planCursor = deriveStudentPlanCursor(plan)
      }
    } catch {
      weekTonnageKg = FAILED_ROSTER_DATUM
    }
    if (!canApply() || !rosterDataRequestVersions.current.isLatest(key, version)) return handoff
    setHandoffByStudent(current => ({ ...current, [id]: handoff }))
    if (currentPlan) readSkips(currentPlan)
    updateRosterData(id, { weekTonnageKg, planCursor, currentPlan })
    return handoff
  }, [updateRosterData, readSkips])

  // Refresh only progression metadata; never remount or replace the coach's editor.
  useVisiblePolling(async () => {
    if (studentId) await fetchRosterWeekTonnage(studentId)
  }, REQUEST_POLL_INTERVAL_MS, {
    enabled: !sessionDead && activeStudents.some(student => student.id === studentId),
    immediate: false,
  })

  const refreshRosterWeekTonnage = useCallback((
    id: string,
    showLoadingState = false,
  ) => {
    const key = `week-tonnage:${id}`
    rosterDataRequestVersions.current.invalidate(key)
    if (showLoadingState) setHandoffByStudent(current => ({ ...current, [id]: undefined }))
    if (showLoadingState || isFailedRosterDatum(rosterDataByStudentRef.current[id]?.weekTonnageKg)) {
      updateRosterData(id, { weekTonnageKg: undefined, planCursor: undefined })
    }
    return fetchRosterWeekTonnage(id)
  }, [fetchRosterWeekTonnage, updateRosterData])

  const updateStudentPlans = useCallback((
    id: string,
    update: (current: PlanResponse[]) => PlanResponse[],
  ) => {
    // A mutation response is newer authority than any list or tonnage request
    // already in flight for this student.
    planRequestVersions.current.invalidate(id)
    if (selectedStudentRef.current === id) setPlans(update)
    const studentPlans = update(plansByStudentRef.current[id] ?? [])
    const next = {
      ...plansByStudentRef.current,
      [id]: studentPlans,
    }
    plansByStudentRef.current = next
    setPlansByStudent(next)
    return refreshRosterWeekTonnage(id)
  }, [refreshRosterWeekTonnage])

  const showLoadedPlan = useCallback((plan: PlanWithChildren, cat: Catalog) => {
    readSkips(plan)
    setLoaded({ plan, weeks: mapPlanToWeeks(plan, cat), weeksCount: plan.plan_weeks })
    replaceEditor(plan.id)
    try { localStorage.setItem(`${LAST_PLAN_PREFIX}${plan.trainee_id}`, plan.id) }
    catch { /* Remembering the last plan is optional when local storage is full. */ }
  }, [replaceEditor, readSkips])

  const loadPlan = useCallback(async (id: string, cat: Catalog, generation = ++loadGeneration.current, newDraftWeekdays?: number[], dialogStillCurrent: () => boolean = () => true) => {
    try {
      const full = await readPreparedPlan(id, newDraftWeekdays)
      if (newDraftWeekdays && full.rest_days_enabled && !full.days.length && generation === loadGeneration.current && dialogStillCurrent()) {
        setSettingsTarget(id)
        await alert(S.block.settingsFailed)
      }
      if (generation !== loadGeneration.current || !dialogStillCurrent()) return false
      // Set loaded + planId together (after the fetch) so the keyed PlanEditor
      // remounts once with the real weeks — not an empty mount on an early key change.
      showLoadedPlan(full, cat)
      return true
    } catch (e) {
      // A rejected request from a student/plan that is no longer selected is
      // just stale work, not an error for the current workspace.
      if (generation !== loadGeneration.current || !dialogStillCurrent()) return false
      throw e
    }
  }, [alert, showLoadedPlan])

  const planDialogSession = useRef(0)
  const closePlanDialogs = useCallback(() => {
    planDialogSession.current += 1
    setBackfillOpen(false); setDeleteOpen(false); setCompleteOpen(false)
    setActionPlan(null); setCreationDialog(null); setSettingsTarget(null)
  }, [])

  const loadStudent = useCallback(async (id: string, cat: Catalog, resolvedTarget?: { plan: PlanWithChildren; token: number }) => {
    const generation = ++loadGeneration.current
    // Invalidate any background fetch for this student before exposing the new
    // selection, and remove both the current list and its cached mount in the
    // same render. Until the foreground response wins, this student is unknown.
    planRequestVersions.current.invalidate(id)
    closePlanDialogs()
    setStudentSwitching(true)
    selectedStudentRef.current = id
    setStudentId(id); setLoaded(null); replaceEditor('')
    setPlans([])
    if (Object.hasOwn(plansByStudentRef.current, id)) {
      const next = { ...plansByStudentRef.current }
      delete next[id]
      plansByStudentRef.current = next
      setPlansByStudent(next)
    }
    try {
      const request = fetchForegroundPlans(id).finally(() => {
        if (foregroundPlans.current === request) foregroundPlans.current = undefined
      })
      foregroundPlans.current = request
      const [list, onboarding] = await Promise.all([
        request,
        fetchRosterProfile(id),
        Object.hasOwn(rosterDataByStudentRef.current[id] ?? {}, 'overview')
          ? Promise.resolve()
          : fetchRosterOverview(id),
      ])
      if (generation !== loadGeneration.current || resolvedTarget && resolvedTarget.token !== intentSequence.current) return false
      setDeadliftStyle(onboarding?.deadlift_style)
      if (!list) return false
      // A background refresh may have brought a newer list while the profile loaded.
      const latest = plansByStudentRef.current[id] ?? list
      setPlans(latest)
      if (resolvedTarget) {
        showLoadedPlan(resolvedTarget.plan, cat)
        return true
      }
      const remembered = localStorage.getItem(`${LAST_PLAN_PREFIX}${id}`)
      const initial = latest.find((plan) => plan.id === remembered) ?? latest[0]
      if (initial) return await loadPlan(initial.id, cat, generation)
      return true
    } catch (e) {
      if (generation !== loadGeneration.current) return false
      throw e
    } finally {
      if (generation === loadGeneration.current) setStudentSwitching(false)
    }
  }, [fetchRosterOverview, fetchRosterProfile, fetchForegroundPlans, loadPlan, closePlanDialogs, showLoadedPlan, replaceEditor])

  const loadRosterBackground = useCallback(async (roster: CoachStudent[], skipPlanStudentId?: string) => {
    const generation = ++rosterBackgroundGeneration.current

    // Keep every roster-wide request deliberately serial. These secondary
    // signals must not burst through the backend's per-minute request budget.
    for (const student of roster) {
      let pending = foregroundPlansByStudent.current.get(student.id)
      const reusePlans = !!pending || student.id === skipPlanStudentId
      while (pending) {
        await pending.catch(() => {})
        if (generation !== rosterBackgroundGeneration.current) return
        pending = foregroundPlansByStudent.current.get(student.id)
      }
      let studentPlans: PlanResponse[] | undefined = plansByStudentRef.current[student.id]
      if (!reusePlans || !studentPlans) {
        try {
          studentPlans = await fetchStudentPlans(
            student.id,
            () => generation === rosterBackgroundGeneration.current,
          ) ?? undefined
        } catch {
          // A missing queue badge is preferable to taking down the workspace.
        }
      }
      if (generation !== rosterBackgroundGeneration.current) return

      // Foreground loading and roster hydration share this cache. A background
      // pass must neither wait on nor duplicate an in-flight overview, and a
      // completed null result still counts as authoritative for this pass.
      if (
        !Object.hasOwn(rosterDataByStudentRef.current[student.id] ?? {}, 'overview')
        && !rosterOverviewRequests.current.has(student.id)
      ) {
        await fetchRosterOverview(
          student.id,
          () => generation === rosterBackgroundGeneration.current,
        )
      }
      if (generation !== rosterBackgroundGeneration.current) return

      if (!Object.hasOwn(rosterDataByStudentRef.current[student.id] ?? {}, 'profile')
        && !latestProfileRead.current.get(student.id)?.foreground) {
        await fetchRosterProfile(
          student.id,
          () => generation === rosterBackgroundGeneration.current,
        )
      }
      if (generation !== rosterBackgroundGeneration.current) return

      if (studentPlans) {
        await fetchRosterWeekTonnage(
          student.id,
          () => generation === rosterBackgroundGeneration.current,
        )
      }
      if (generation !== rosterBackgroundGeneration.current) return

      await refreshStudentVideos(
        student.id,
        () => generation === rosterBackgroundGeneration.current,
      )
      if (generation !== rosterBackgroundGeneration.current) return
    }
  }, [
    fetchRosterOverview,
    fetchRosterProfile,
    fetchRosterWeekTonnage,
    fetchStudentPlans,
    refreshStudentVideos,
  ])

  const refreshInbox = useCallback(async () => {
    const generation = inboxRequest.current
    try {
      const next = await listConversations()
      if (generation === inboxRequest.current) {
        setConversations(next)
        setLastSyncedAt(new Date())
      }
    } catch (caught) {
      if (isSessionExpired(caught)) setSessionDead(true)
    }
  }, [])

  const applyConversations = useCallback((update: (prev: ChatConversation[]) => ChatConversation[]) => {
    inboxRequest.current += 1
    setConversations((prev) => update(prev ?? []))
  }, [])

  const applyReadState = useCallback((conversationId: string, state: ChatReadState) => {
    applyConversations((prev) => prev.map((conversation) => conversation.id === conversationId
      ? { ...conversation, unread_count: state.unread_count, my_last_read: state.my_last_read }
      : conversation))
  }, [applyConversations])

  const updateChatDraft = useCallback((conversationId: string, text: string) => {
    setChatDrafts((prev) => {
      if (prev[conversationId] === text) return prev
      if (text === '') {
        const { [conversationId]: _removed, ...rest } = prev
        return rest
      }
      return { ...prev, [conversationId]: text }
    })
  }, [])

  useEffect(() => {
    chatOutbox.setErrorSink((caught) => {
      if (isSessionExpired(caught)) setSessionDead(true)
    })
    return () => chatOutbox.setErrorSink(null)
  }, [])

  const loadOperation = useRef<CoachOperation>()
  useEffect(() => {
    if (!booting && loadOperation.current) {
      loadOperation.current.finish('ready', error ? 'failed' : 'success')
      loadOperation.current = undefined
    }
  }, [booting, error])

  // boot: catalog + roster + first student + first plan. Roster-wide badge
  // data is intentionally excluded from this critical path.
  useEffect(() => {
    const operation = beginOperation()
    loadOperation.current = operation
    let alive = true;
    (async () => {
      try {
        const [ex, usage, st, requests] = await Promise.all([
          listExercises(),
          getExerciseUsageStats().catch(() => []),
          refreshCoachStudents({ include_ended: true }),
          refreshBindRequests(),
        ])
        if (!alive) return
        exerciseUsage.current = new Map(usage.map((stat) => [stat.exercise_id, stat.plan_count]))
        const cat = catalogOf(ex)
        setLibrary(ex); setDeadliftStyle(undefined); setStudents(st)
        const active = st.filter(student => student.bond_status !== 'ended')
        const page = tourPending ? null : legacy ?? pageSession.read(active)
        const defaultView = active.length || requests?.length ? 'board' : 'editor'
        let landingView: CoachView = tourPending ? 'board' : page?.view ?? defaultView
        if (st.length > 0) {
          let preferredId = page?.studentId
          if (!tourPending && !legacy && resumeTemplate && st.some(s => s.id === resumeTemplate.studentId)) {
            try {
              const template = await planTemplates.get(resumeTemplate.templateId)
              if (!alive) return
              setTemplateSession({ template, isNew: false })
              preferredId = resumeTemplate.studentId
              landingView = 'template'
            } catch (e) {
              if (!alive) return
              if (!(e instanceof ApiException && e.status === 404)) throw e
              try {sessionStorage.removeItem(templateSessionKey)} catch { /* Storage is optional. */ }
            }
          }
          const initialStudentId = st.find(student => student.id === preferredId)?.id ?? active[0]?.id ?? st[0].id
          await loadStudent(initialStudentId, cat)
          if (!alive) return
          void refreshInbox()
          void loadRosterBackground(active, initialStudentId)
        }
        // A payment can already have requested overview while these reads were in flight.
        setView(current => current ?? landingView)
        setLastSyncedAt(new Date())
      } catch (e) {
        if (alive) {
          const fallback = S.workspace.plan.backendUnavailable
          setError({ message: errText(e, fallback), retry: { kind: 'boot', fallback } })
        }
      } finally {
        if (alive) setBooting(false)
      }
    })()
    return () => {
      alive = false
      operation?.close()
      rosterBackgroundGeneration.current += 1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootAttempt])

  useVisiblePolling(async () => { await refreshBindRequests() }, REQUEST_POLL_INTERVAL_MS, {
    enabled: !sessionDead && !booting,
    immediate: false,
  })

  useVisiblePolling(refreshInbox, view === 'editor' ? 30_000 : 60_000, {
    enabled: !sessionDead && students.length > 0,
    immediate: false,
  })

  useEffect(() => {
    if (view === 'editor' && students.length > 0 && !sessionDead) void refreshInbox()
  }, [refreshInbox, sessionDead, students.length, view])

  useEffect(() => {
    let alive = true
    const refresh = async () => {
      const version = ++rosterVersion.current
      try {
        const next = await refreshCoachStudents({ include_ended: true })
        if (!alive || version !== rosterVersion.current) return
        setStudents(next)
        const first = activeStudents.length === 0 && next.find(student => student.bond_status !== 'ended')
        if (first && catalog) {
          try {
            await loadStudent(first.id, catalog)
            void loadRosterBackground(next.filter(student => student.bond_status !== 'ended'), first.id)
          } catch (cause) {
            const fallback = S.workspace.plan.openStudentPlanFailed
            setError({ message: errText(cause, fallback), retry: { kind: 'student', id: first.id, fallback, openEditor: false } })
          }
        }
      } catch { /* Keep the last roster available; retry on the next focus. */ }
    }
    window.addEventListener('focus', refresh)
    return () => { alive = false; window.removeEventListener('focus', refresh) }
  }, [activeStudents.length, catalog, loadStudent, loadRosterBackground])

  const nextEditorIntent = () => {
    // Only read-only day lookups use the intent number. Never release a running save here.
    releaseFreeze(intentSequence.current)
    return ++intentSequence.current
  }
  const cancelEditorIntent = () => { nextEditorIntent(); setEditorIntent(null); setChatVideoIntent(null); setDayIntent(null); setTodayIntent(null); setExerciseNoteIntent(null) }

  const switchStudent = async (id: string) => {
    cancelEditorIntent()
    if (!catalog) return
    if (id === studentId) { acknowledgePlanView(id); return }
    try {
      if (await loadStudent(id, catalog)) acknowledgePlanView(id)
    } catch (e) {
      const fallback = S.workspace.plan.switchStudentFailed
      setError({ message: errText(e, fallback), retry: { kind: 'student', id, fallback, openEditor: false } })
    }
  }
  const refreshStudentsAfterAccept = async (request: CoachBindRequest) => {
    vip.refresh()
    setAccepted(request)
    // A number typed during an earlier bond must not be saved into this one.
    releaseOneRm(request.student_id)
    const previousIds = new Set(activeStudents.map((student) => student.id))
    const version = ++rosterVersion.current
    const [next] = await Promise.all([
      refreshCoachStudents({ include_ended: true }).catch(() => null),
      refreshBindRequests(),
    ])
    if (version !== rosterVersion.current) return
    if (!next) {
      const fallback = S.workspace.plan.reloadFailed
      setError({ message: fallback, retry: { kind: 'boot', fallback } })
      return
    }
    // Older list responses omit binding dates. The successful acceptance is authoritative.
    setStudents(previous=>next.map(s=>({...s,bound_at:s.bound_at ?? (s.id===request.student_id?new Date().toISOString():previous.find(p=>p.id===s.id)?.bound_at)})))
    setBindLostIds(previous => new Set([...previous].filter(id => !next.some(student => student.id === conversations?.find(conversation => conversation.id === id)?.other_party.id && student.bond_status !== 'ended'))))
    const firstStudentId = previousIds.size === 0 ? next.find(student => student.id === request.student_id)?.id : undefined
    if (firstStudentId && catalog) {
      try { await loadStudent(firstStudentId, catalog) }
      catch (cause) {
        const fallback = S.workspace.plan.openStudentPlanFailed
        setError({ message: errText(cause, fallback), retry: { kind: 'student', id: firstStudentId, fallback, openEditor: false } })
      }
    }
    const addedStudents = next.filter((student) => !previousIds.has(student.id))
    if (addedStudents.length > 0) {
      void loadRosterBackground(next.filter(student => student.bond_status !== 'ended'), firstStudentId ?? studentId)
    }
    setLastSyncedAt(new Date())
  }
  const switchPlan = async (id: string) => {
    cancelEditorIntent()
    if (!catalog || id === planId) return
    try {
      await loadPlan(id, catalog)
    } catch (e) {
      const fallback = S.workspace.plan.openPlanFailed
      setError({ message: errText(e, fallback), retry: { kind: 'plan', id, fallback } })
    }
  }
  const creation = useRef<PlanObservation>()
  const openCreation = (kind: 'manual' | 'import') => {
    if (vip.enforced && blockPlan(vip.state)) return
    if (!catalog || !studentId || studentEnded) return
    setNewPlanStart(undefined)
    setCreationDialog(kind)
  }
  const newPlan = () => openCreation('manual')
  const importPlan = importStatus && index ? () => openCreation('import') : undefined
  const createNewPlan = async (name: string, weeks: number, startDate: string, anchorWeekday: number, weekdays: number[]) => {
    if (!catalog || !studentId || students.find(student => student.id === studentId)?.bond_status === 'ended') throw new Error('PLAN_CONTEXT_MISSING')
    const generation = ++loadGeneration.current
    const targetStudentId = studentId
    const operation = creation.current
    const session = planDialogSession.current
    try {
      const body = {
        trainee_id: targetStudentId, name, start_date: startDate, end_date: planEndISO(startDate, weeks),
        plan_weeks: weeks, anchor_weekday: anchorWeekday, source: 'coach' as const, kind: 'regular' as const,
      }
      let created: PlanResponse
      try {
        created = await createPlan(body)
      } catch (error) {
        if (!rejectsCreateAnchorWeekday(error)) throw error
        const { anchor_weekday: _unsupported, ...legacyBody } = body
        const legacyCreated = await createPlan(legacyBody)
        const patched = await patchPlan(legacyCreated.id, { anchor_weekday: anchorWeekday })
        created = { ...legacyCreated, ...patched, anchor_weekday: patched.anchor_weekday ?? anchorWeekday }
      }
      if (generation === loadGeneration.current && session === planDialogSession.current) operation?.created(created.id)
      if (!saveBlockWeekdays(created.id, weekdays)) await alert(S.block.patternFailed)
      updateStudentPlans(targetStudentId, prev => [created, ...prev.filter(plan => plan.id !== created.id)])
      if (generation === loadGeneration.current && session === planDialogSession.current) setCreationDialog(null)
      try { await loadPlan(created.id, catalog, generation, weekdays, () => session === planDialogSession.current) }
      catch (error) {
        const fallback = S.workspace.plan.openPlanFailed
        setError({ message: errText(error, fallback), retry: { kind: 'plan', id: created.id, fallback, newDraftWeekdays: weekdays } })
      }
    } catch (e) {
      if (generation === loadGeneration.current) throw e
    }
  }

  const refreshPlanMenu = async (id: string) => {
    const rows = await fetchForegroundPlans(id)
    if (rows && selectedStudentRef.current === id) setPlans(rows)
  }
  const recoverPlanMenu = async (id: string) => {
    try { await refreshPlanMenu(id) }
    catch (reason) {
      if (selectedStudentRef.current === id) {
        const fallback = S.workspace.plan.reloadFailed
        setError({ message: errText(reason, fallback), retry: { kind: 'plans', id, fallback } })
      }
    }
  }
  const createFromTemplates = async (job: TemplateBlocks) => {
    // Template reads can finish after a student switch or another dialog.
    if (dialogGeneration !== loadGeneration.current || dialogSession !== planDialogSession.current
      || studentId !== selectedStudentRef.current) return
    if (!catalog || !studentId || studentEnded) throw new Error('PLAN_CONTEXT_MISSING')
    const generation = ++loadGeneration.current
    const session = planDialogSession.current
    const current = () => generation === loadGeneration.current && session === planDialogSession.current
    try {
      const before = job.drafts ? [] : await getStudentPlans(studentId)
      if (!current()) return
      const full = await saveTemplateBlocks(job,studentId,catalog,new Set(before.map(p => p.id)),readPreparedPlan,drafts => {
        updateStudentPlans(studentId,prev => [...drafts,...prev.filter(p => !drafts.some(d => d.id === p.id))])
        if (current()) creation.current?.created(drafts[0].id,job.rows[0].template ? 'template' : undefined)
      })
      if (!current()) return
      showLoadedPlan(full,catalog)
      setCreationDialog(null)
      if (job.rows.some(row => row.weekdaysSaved === false)) await alert(S.block.patternFailed)
      else if (job.blocks.length > 1) setBlockNotice(S.workspace.blocks.created(job.blocks.length))
    } catch (error) {
      if (!(error instanceof UnconfirmedCreation || error instanceof DraftChanged)) throw error
      if (current()) {
        setCreationDialog(null)
        await alert(error instanceof DraftChanged ? S.workspace.blocks.changed : S.workspace.blocks.unconfirmed)
      }
      await recoverPlanMenu(studentId)
    }
  }
  const createGroup = async (name: string, blocks: GroupBlock[], weekdays: number[]) => {
    if (!catalog || !studentId || studentEnded) throw new Error('PLAN_CONTEXT_MISSING')
    const generation = ++loadGeneration.current
    const session = planDialogSession.current
    const operation = creation.current
    const stillCurrent = () => generation === loadGeneration.current && session === planDialogSession.current
    let result
    try { result = await createPlanGroup({ trainee_id: studentId, name, plans: blocks }) }
    catch (reason) {
      if (reason instanceof ApiException && reason.status >= 400 && reason.status < 500) throw reason
      if (stillCurrent()) {
        setCreationDialog(null)
        await alert(S.workspace.blocks.uncertain)
      }
      await recoverPlanMenu(studentId)
      return
    }
    const drafts = [...result.plans].sort((a,b) => a.start_date.localeCompare(b.start_date))
    updateStudentPlans(studentId, prev => [...drafts, ...prev.filter(plan => !drafts.some(d => d.id === plan.id))])
    if (stillCurrent()) {
      if (drafts[0]) operation?.created(drafts[0].id)
      setCreationDialog(null)
    }
    const failed: string[] = []
    for (const draft of drafts) {
      if (!saveBlockWeekdays(draft.id, weekdays)) failed.push(draft.name)
      try {
        const full = await readPreparedPlan(draft.id, weekdays)
        if (full.rest_days_enabled && !full.days.length) failed.push(draft.name)
        if (draft === drafts[0] && stillCurrent()) showLoadedPlan(full, catalog)
      } catch { failed.push(draft.name) }
    }
    if (stillCurrent()) {
      if (failed.length) await alert(S.workspace.blocks.partial([...new Set(failed)].join('、')))
      else setBlockNotice(S.workspace.blocks.created(drafts.length))
    }
  }

  const deleteCurrentPlan = async () => {
    const target = actionPlan ?? loaded?.plan
    if (!target || students.find(student => student.id === target.trainee_id)?.bond_status === 'ended' || (!target.imported_history && target.status !== 'draft') || !catalog || deleting) return
    const generation = loadGeneration.current
    setDeleting(true); setDeleteError('')
    try {
      const remove = () => deletePlan(target.id)
      if (batch?.queue) {
        await remove()
        batch.queue.forgetPlan(target.id)
      } else if (!await deleteOutsideImport(me.id, target, remove)) return setDeleteError(S.batch.elsewhere)
      clearDraftMirror(target.id)
      const remaining = sortedPlans((plansByStudentRef.current[target.trainee_id] ?? []).filter(plan => plan.id !== target.id))
      updateStudentPlans(target.trainee_id, current => current.filter(plan => plan.id !== target.id))
      setDeleteOpen(false); setActionPlan(null)
      if (generation === loadGeneration.current && target.id === planId) {
        setLoaded(null); replaceEditor('')
        if (remaining[0]) {
          try { await loadPlan(remaining[0].id, catalog) }
          catch (reason) {
            const fallback = S.workspace.plan.openPlanFailed
            setError({ message: errText(reason, fallback), retry: { kind: 'plan', id: remaining[0].id, fallback } })
          }
        }
        else localStorage.removeItem(`${LAST_PLAN_PREFIX}${target.trainee_id}`)
      }
      if (target.group) await recoverPlanMenu(target.trainee_id)
    } catch (e) { setDeleteError(errText(e, S.workspace.plan.deleteFailed)) }
    finally { setDeleting(false) }
  }

  const backfillHistory = async () => {
    if (!loaded || students.find(student => student.id === loaded.plan.trainee_id)?.bond_status === 'ended' || backfilling) return
    setBackfilling(true)
    setBackfillError('')
    try {
      const result = await markImportedHistory(loaded.plan.id)
      setBackfillOpen(false)
      await alert(result.created_set_logs > 0
        ? S.workspace.plan.backfillSuccess(result.created_set_logs)
        : S.workspace.plan.noPastToBackfill)
    } catch (e) {
      setBackfillError(errText(e, S.workspace.plan.backfillFailed))
    } finally {
      setBackfilling(false)
    }
  }

  const markCurrentComplete = async () => {
    const target = actionPlan ?? loaded?.plan
    if (!target || students.find(student => student.id === target.trainee_id)?.bond_status === 'ended' || target.status !== 'published' || completing) return
    setCompleting(true); setCompleteError('')
    try {
      const updated = await patchPlan(target.id, { status: 'completed' })
      updateStudentPlans(updated.trainee_id, prev => prev.map(plan => plan.id === updated.id ? updated : plan))
      setLoaded(prev => prev?.plan.id === updated.id ? { ...prev, plan: { ...prev.plan, ...updated } } : prev)
      setCompleteOpen(false); setActionPlan(null)
    } catch (e) { setCompleteError(errText(e, S.workspace.plan.completeFailed)) }
    finally { setCompleting(false) }
  }

  const handlePlanAction = async (id: string, action: PlanAction) => {
    const target = plans.find(plan => plan.id === id)
    if (!target || !catalog || students.find(student => student.id === target.trainee_id)?.bond_status === 'ended') return
    const generation = loadGeneration.current
    try {
      if (target.imported_history && action !== 'delete') return
      if (action === 'rename') {
        if (target.status !== 'draft' && target.status !== 'published') return
        const name = window.prompt(S.editor.planNamePrompt, target.name)?.trim()
        if (!name || name === target.name) return
        const updated = await patchPlan(id, { name })
        updateStudentPlans(target.trainee_id, prev => prev.map(plan => plan.id === id ? { ...plan, ...updated } : plan))
        setLoaded(prev => prev?.plan.id === id ? { ...prev, plan: { ...prev.plan, ...updated } } : prev)
      } else if (action === 'delete' && (target.status === 'draft' || target.imported_history)) {
        const fullPlan = id === loaded?.plan.id ? loaded.plan : await getPlan(id)
        if (generation !== loadGeneration.current) return
        setActionTrainingDays(fullPlan.days.length)
        setActionPlan(target); setDeleteError(''); setDeleteOpen(true)
      } else if (action === 'complete' && target.status === 'published') {
        setActionPlan(target); setCompleteError(''); setCompleteOpen(true)
      } else if (action === 'settings' || action === 'backfill') {
        if (action === 'settings' && target.status !== 'draft' && target.status !== 'published') return
        if (action === 'backfill' && (target.status === 'draft' || target.start_date >= todayISO())) return
        if (id !== planId && !await loadPlan(id, catalog)) return
        if (action === 'settings') setSettingsTarget(id)
        else { setBackfillError(''); setBackfillOpen(true) }
      }
    } catch (e) { await alert(errText(e, S.sheetImport.failedRetry)) }
  }

  const recordCreatedExercise = (exercise: ExerciseResponse) => {
    setLibrary(prev => prev?.some(item => item.id === exercise.id) ? prev : [...prev ?? [], exercise])
    return catalogEntry(exercise)
  }
  const dialogGeneration = loadGeneration.current
  const dialogSession = planDialogSession.current
  const acceptImportedPlan = async (result: ImportedPlan) => {
    const nextCatalog = new Map(catalog)
    for (const exercise of result.exercises) nextCatalog.set(exercise.id, recordCreatedExercise(exercise))
    updateStudentPlans(result.plan.trainee_id, prev => [result.plan, ...prev.filter(p => p.id !== result.plan.id)])
    if (!saveBlockWeekdays(result.plan.id, result.weekdays)) await alert(S.block.patternFailed)
    if (dialogGeneration !== loadGeneration.current || dialogSession !== planDialogSession.current
      || result.plan.trainee_id !== selectedStudentRef.current) return
    ++loadGeneration.current
    replaceEditor(result.plan.id); localStorage.setItem(`${LAST_PLAN_PREFIX}${result.plan.trainee_id}`, result.plan.id)
    setLoaded({ plan: result.plan, weeks: result.weeks, weeksCount: result.weeks.length,
      serverWeeks: mapPlanToWeeks(result.plan, nextCatalog) })
    setCreationDialog(null)
  }

  const handleCreateExercise = async (input: CreateCustomExerciseInput) => {
    const exercise = await createCustomExercise(input)
    recordCreatedExercise(exercise)
    return { id: exercise.id, name: exercise.name }
  }

  const handleUpdateExercise = async (id: string, input: CreateCustomExerciseInput) => {
    const original = exerciseList.find((item) => item.id === id)
    if (!original) throw new Error(`exercise ${id} is not in the loaded catalog`)
    const exercise = await updateCustomExercise(id, input, original)
    setLibrary((prev) => prev?.map((item) => item.id === exercise.id ? exercise : item) ?? [exercise])
    return exercise
  }

  const handleDeleteExercise = async (id: string) => {
    await deleteCustomExercise(id)
    setLibrary((prev) => prev?.filter((item) => item.id !== id) ?? null)
  }

  const setLeaveGuard = useCallback((guard: (() => Promise<boolean>) | null) => {
    leaveGuardRef.current = guard
  }, [])
  const confirmWorkspaceLeave = useCallback(async () => (
    leaveGuardRef.current ? leaveGuardRef.current() : true
  ), [])

  const changeView = async (requestedView: CoachView): Promise<boolean> => {
    const nextView = requestedView === 'template' ? requestedView : normalizeCoachView(requestedView)
    if (nextView === view) return true
    if (viewTransitioning.current) return false
    cancelEditorIntent()
    viewTransitioning.current = true
    try {
      return await withEditorFrozen(() => navigateCoachView({
        currentView: view,
        nextView,
        guardLeave: leaveGuardRef.current ?? undefined,
        refreshEditor: async () => {
          if (!catalog || !studentId) return true
          if (loaded?.plan.trainee_id !== studentId) {
            await loadStudent(studentId, catalog)
            return true
          }
          if (!planId) return true
          // false = superseded by a newer load (e.g. concurrent student switch),
          // which owns `loaded` and has already reset it — committing the view
          // then shows that fresh state, never a stale snapshot. Only a thrown
          // error should keep the user where they are.
          await loadPlan(planId, catalog)
          return true
        },
        commitView: setView,
      }))
    } catch (e) {
      await alert(errText(e, S.workspace.plan.reloadFailed))
      return false
    } finally {
      viewTransitioning.current = false
    }
  }

  const overviewItems = useMemo(() => bindRequests && catalog ? overviewItemKeys(bindRequests,activeStudents) : null,[bindRequests,catalog,activeStudents])

  const retryWorkspace = async () => {
    if (!error || errorRetrying) return
    const action = error.retry
    if (action.kind === 'boot') {
      setError(null)
      setBooting(true)
      setBootAttempt((attempt) => attempt + 1)
      return
    }
    if (!catalog) return
    setErrorRetrying(true)
    try {
      if (action.kind === 'plans') await refreshPlanMenu(action.id)
      else if (action.kind === 'student') {
        const token = intentSequence.current
        const plan = action.targetPlanId ? await getPlan(action.targetPlanId) : undefined
        if (plan && (plan.trainee_id !== action.id || token !== intentSequence.current)) return
        if (!(await loadStudent(action.id, catalog, plan ? { plan, token } : undefined))) return
        acknowledgePlanView(action.id)
        if (action.openEditor) setView('editor')
      } else {
        await loadPlan(action.id, catalog, undefined, action.newDraftWeekdays)
      }
      setError(null)
    } catch (caught) {
      setError({ message: errText(caught, action.fallback), retry: action })
    } finally {
      setErrorRetrying(false)
    }
  }

  useEffect(() => {
    if (!editorIntent || !editorIntent.ready || view !== 'editor' || studentSwitching || booting || error
      || editorIntent.studentId !== studentId) return
    if (editorIntent.kind === 'videos') {
      const videos = videosByStudent[studentId]
      if (!Array.isArray(videos) || !editorFeedbackRef.current) return // Keep the intent through loading/failure and a later retry.
      if (videos.some(video => video.viewed_at == null)) editorFeedbackRef.current.openFeedbackVideo()
    }
    if (editorIntent.kind === 'chat') changeChatOpen(true)
    setEditorIntent(null)
  }, [editorIntent, view, studentId, studentSwitching, booting, error, videosByStudent, loaded])

  useEffect(() => {
    if (!chatVideoIntent) return
    if (view !== 'editor' || chatVideoIntent.studentId !== studentId) { setChatVideoIntent(null); return }
    const videos = videosByStudent[studentId]
    if (!Array.isArray(videos) || studentSwitching || !editorFeedbackRef.current) return
    const video = findChatVideo(videos, chatVideoIntent.target)
    if (video) editorFeedbackRef.current.openFeedbackVideo(video.id)
    setChatVideoIntent(null)
  }, [chatVideoIntent, view, studentId, videosByStudent, studentSwitching, loaded])

  useEffect(() => {
    if (!exerciseNoteIntent || studentSwitching || view !== 'editor' || studentId !== exerciseNoteIntent.studentId || !exerciseNoteRef.current) return
    exerciseNoteRef.current.open(exerciseNoteIntent.target)
    changeChatOpen(true)
    setExerciseNoteIntent(null)
  }, [exerciseNoteIntent, studentSwitching, studentId, view, loaded])

  useEffect(() => {
    if (!vip.paidVersion) return
    const ids = Object.keys(videosByStudent).filter(id => videosByStudent[id]?.some(v => v.video_locked))
    if (studentId && !ids.includes(studentId)) ids.unshift(studentId)
    let live = true
    void (async () => { for (const id of ids) { if (live) await refreshStudentVideos(id, () => live) } })()
    return () => { live = false }
  }, [vip.paidVersion])
  useEffect(() => { if (vip.overviewVersion) void changeView('board') }, [vip.overviewVersion])

  const batch = useBatch({ probe: !booting, deferProbe: view === 'editor' && !!studentId && !importStatus, coach: me.id, index, exercises: exerciseList, students, plans: plansByStudent,
    refresh: async (id, deleted) => {
      if (deleted && loaded?.plan.id === deleted) {
        ++loadGeneration.current
        setLoaded(null)
        replaceEditor('')
        clearDraftMirror(deleted)
        localStorage.removeItem(LAST_PLAN_PREFIX + id)
      }
      // Do not outdate the list of a plan the coach is opening.
      while (foregroundPlans.current) await foregroundPlans.current.catch(() => {})
      await refreshPlanMenu(id)
    },
    created: recordCreatedExercise, reloaded: setLibrary, onBoard: view === 'board', board: () => changeView('board'),
    blocked: () => vip.enforced && blockPlan(vip.state), onClose: () => setCreationDialog(null) })
  // Signing out or changing the password unmounts the workspace: ask before
  // dropping a training 1RM the coach typed, is saving, or failed to save.
  const unsavedOneRm = Object.values(oneRm.drafts).some(Boolean)
  const confirmLeave = async () => (!batch?.queue?.unsafe || await confirm(S.batch.leave, S.common.leave, {danger:true}))
    && (!unsavedOneRm || await confirm(S.stats.oneRmLeave, S.common.leave, {danger:true}))
    && await confirmWorkspaceLeave()
  if (error) {
    return (
      <Centered>
        {dialog}
        <div style={{ color: 'var(--brand-red)', marginBottom: 14 }}>{error.message}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={() => { void retryWorkspace() }} disabled={errorRetrying} style={{ ...btn, background: 'var(--ink)', color: 'var(--white)' }}>
            {errorRetrying ? S.common.loadingEllipsis : S.common.retry}
          </button>
          <button type="button" onClick={async () => { if (await confirmLeave()) await signOut() }} style={btn}>{S.workspace.plan.signInAgain}</button>
        </div>
      </Centered>
    )
  }
  if (booting) return <Centered>{dialog}<span style={{ color: 'var(--fg-tertiary)' }}>{S.common.loadingEllipsis}</span></Centered>

  const sampleWeeks = showEditorPreview && view === 'editor' ? buildSampleWeeks() : []
  const selectedStudent = students.find(student => student.id === studentId)
  const studentEnded = selectedStudent?.bond_status === 'ended'
  const creatingPlan = !studentEnded && creationDialog === 'manual'
  const importingPlan = !studentEnded && creationDialog === 'import' && !!importStatus && !!index
  const deletingDraft = !studentEnded && deleteOpen && (actionPlan?.imported_history || (actionPlan ?? loaded?.plan)?.status === 'draft')
  const studentName = selectedStudent?.alias ?? selectedStudent?.display_name ?? ''
  const studentOpts = students.map((s) => ({ id: s.id, label: s.alias ?? s.display_name, tag: s.status === 'in_evaluation' ? S.workspace.plan.assessment : undefined }))
  const videoCount = activeStudents.reduce((total, student) => total + pendingVideos(student, videosByStudent[student.id]), 0)
  const unreadCount = unreadTotal(conversations?.filter(conversation => !students.some(student => student.id === conversation.other_party.id && student.bond_status === 'ended')) ?? null)
  const openStudentEditor = async (id: string, preserveIntent = false, targetDayId?: string, targetPlanId?: string) => {
    if (!preserveIntent) cancelEditorIntent()
    const sequence = intentSequence.current
    if (!catalog) return false
    if (students.find(student => student.id === id)?.bond_status === 'ended') setOpenedEndedId(id)
    if (view === 'editor' && id === studentId && (!targetPlanId || loaded?.plan.id === targetPlanId) && (!targetDayId || loaded?.plan.days.some(day => day.id === targetDayId))) {
      acknowledgePlanView(id)
      return true
    }
    try {
      // Resolve the day read-only. A stale alert or failed GET must leave the
      // current plan (and its unsaved editor) in place.
      let resolvedTarget: { plan: PlanWithChildren; token: number } | undefined
      if (targetPlanId) {
        resolvedTarget = { plan: await getPlan(targetPlanId), token: sequence }
        if (sequence !== intentSequence.current || resolvedTarget.plan.trainee_id !== id) return false
        if (targetDayId && !resolvedTarget.plan.days.some(day => day.id === targetDayId)) {
          await alert(S.workspace.overview.targetMissing)
          return false
        }
      } else if (targetDayId) {
        resolvedTarget = await withEditorFrozen(async () => {
          const list = await getStudentPlans(id)
          const candidates = [...list].sort((a, b) => Number(b.status === 'published') - Number(a.status === 'published'))
          for (const candidate of candidates) {
            if (sequence !== intentSequence.current) return
            const plan = await getPlan(candidate.id)
            if (plan.days.some(day => day.id === targetDayId)) return { plan, token: sequence }
          }
        }, sequence)
        if (sequence !== intentSequence.current) return false
        if (!resolvedTarget) { await alert(S.workspace.overview.targetMissing); return false }
      }
      if (view === 'editor' && leaveGuardRef.current && !(await withEditorFrozen(leaveGuardRef.current))) return false
      if (sequence !== intentSequence.current) return false
      if (resolvedTarget && id === studentId && loaded?.plan.trainee_id === id) {
        ++loadGeneration.current
        closePlanDialogs()
        showLoadedPlan(resolvedTarget.plan, catalog)
      } else if (!(await loadStudent(id, catalog, resolvedTarget)) || sequence !== intentSequence.current) return false
      if (view !== 'editor') setView('editor')
      acknowledgePlanView(id)
      return true
    } catch (e) {
      if (sequence !== intentSequence.current) return false
      if (targetDayId) { await alert(S.workspace.overview.targetMissing); return false }
      const fallback = S.workspace.plan.openStudentPlanFailed
      setError({ message: errText(e, fallback), retry: { kind: 'student', id, fallback, openEditor: true, targetPlanId } })
      return false
    }
  }
  const openExerciseNote = async (id: string, target: ChatExerciseRefV1): Promise<boolean | void> => {
    const sequence = nextEditorIntent()
    setExerciseNoteIntent(null)
    if (id === studentId && view === 'editor' && exerciseNoteRef.current?.open(target)) return true
    if (!catalog || (!target.plan_day_id && !target.plan_exercise_id)) return false
    // Search read-only first. A missing reference must leave the current plan and edits intact.
    try {
      const list = id === studentId ? plans : await getStudentPlans(id)
      for (const candidate of list) {
        if (id === studentId && candidate.id === planId) continue // The live editor is authoritative for this plan.
        const full = await getPlan(candidate.id)
        if (sequence !== intentSequence.current) return
        const found = full.days.some(day => target.plan_exercise_id != null && day.exercises.some(row => row.id === target.plan_exercise_id))
          || full.days.some(day => target.plan_day_id != null && day.id === target.plan_day_id)
        if (!found) continue
        if (view === 'editor' && leaveGuardRef.current && !(await withEditorFrozen(leaveGuardRef.current))) return
        if (sequence !== intentSequence.current) return
        if (id !== studentId) {
          if (!(await loadStudent(id, catalog, { plan: full, token: sequence }))) return
          if (sequence !== intentSequence.current) return
        } else {
          ++loadGeneration.current
          showLoadedPlan(full, catalog)
        }
        setView('editor')
        setExerciseNoteIntent({ studentId: id, target })
        return true
      }
      return false
    } catch { return } // A transport failure is not evidence that the action was deleted.
  }
  const openFromOverview = async (id: string, kind: 'videos' | 'chat') => {
    const sequence = nextEditorIntent()
    setEditorIntent({ studentId: id, kind, ready: false })
    // Start independently: a slow list must not delay mounting the editor.
    const videoLoad = kind === 'videos' ? refreshStudentVideos(id) : Promise.resolve()
    const opened = await openStudentEditor(id, true)
    await videoLoad
    if (sequence !== intentSequence.current) return
    if (!opened) { setEditorIntent(null); return }
    setEditorIntent({ studentId: id, kind, ready: true })
  }
  const openReminder = async (id: string, { kind, target, endDate, skip }: {
    kind: TrainingAlert['type'] | 'plan_ending' | 'skip'
    target?: TrainingAlert
    endDate?: string
    skip?: SkipRequest
  }) => {
    cancelEditorIntent()
    const sequence = intentSequence.current
    const modal = document.querySelector<HTMLDialogElement>('dialog[open]')
    if (!(await openStudentEditor(id, true, skip?.plan_day_id ?? target?.plan_day_id, skip?.plan_id)) || sequence !== intentSequence.current) return
    closePlanDialogs()
    if (skip) batch?.close()
    setEditorFeedback(null)
    setReminderNavigation(sequence)
    if (showTour) setShowTour(false)
    if (modal?.isConnected && !modal.classList.contains('coach-tour')) {
      // Use the native cancel handler so the owner can release its modal state.
      modal.dispatchEvent(new Event('cancel', { cancelable: true }))
    }
    if (kind === 'plan_ending') {
      if (vip.enforced && blockPlan(vip.state)) return
      setNewPlanStart(endDate ? shiftISODate(endDate, 1) : undefined)
      setCreationDialog('manual')
    } else if (skip) {
      setDayIntent({ token: sequence, planDayId: skip.plan_day_id, highlightOnly: true })
    } else if (target) {
      setDayIntent({ token: sequence, planDayId: target.plan_day_id,
        ...(target.type === 'incomplete' ? { incompleteAlert: true } : {}),
        ...(target.type === 'behind' ? { openShift: true } : { planExerciseId: target.plan_exercise_id, setIndex: target.set_index }) })
    }
  }
  const alertActions = {
    onSkip: (skip: SkipRequest) => { void openReminder(skip.student_id, { kind: 'skip', skip }) },
    exerciseName: (id: string) => {
      const names = index?.namesById(id)
      return names ? fmt.exerciseName(names) : id
    },
    onView: (card: SetAlertCard) => { void openReminder(card.studentId, { kind: card.kind, target: card.items[0] }) },
    onPlanNext: (card: Extract<TrainingAlertCard, { kind: 'plan_ending' }>) => { void openReminder(card.studentId, card) },
  }
  const skipLinks = new Map<string, () => void>()
  for (const card of cards) {
    if (card.kind === 'skip' && card.request.message_id) {
      skipLinks.set(card.request.message_id, () => alertActions.onSkip(card.request))
    }
  }
  const dismissAlerts = (selected: TrainingAlertCard[]) => {
    const students = new Set(selected.filter(card => 'items' in card).map(card => card.studentId))
    for (const id of students) acknowledgePlanView(id, view === 'editor' && studentId === id)
    delivery.dismissByKey(selected.filter(card => card.kind === 'plan_ending'))
  }
  const alertProps = {
    ...alertActions,
    suggestions,
    studentName: (id: string) => studentOpts.find(s => s.id === id)?.label ?? '',
    onDismiss: (card: TrainingAlertCard) => {
      if (requiresDecision(card)) return delivery.hideArrival(card.alertKey)
      // plan-viewed clears both set types. While a sibling is still visible,
      // acknowledge only the selected key, keeping the other card actionable.
      if ('items' in card && delivery.visible.some(other =>
        other.studentId === card.studentId && 'items' in other && other.kind !== card.kind)) {
        delivery.dismissByKey([card])
      } else dismissAlerts([card])
    },
  }
  const openExerciseFromCommand = async (id: string) => {
    setCommandExerciseId(null)
    const navigated = view === 'catalog' || await changeView('catalog')
    if (navigated) setCommandExerciseId(id)
  }
  // "M/D 起 · N 周" so same-named plans stay tellable-apart in the switcher.
  const fmtStart = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return fmt.monthDay(new Date(y, m - 1, d), () => `${m}/${d}`) }
  const statusTag = (status: PlanResponse['status']) => ({ draft: S.common.draft, published: S.common.published, completed: S.common.completed, paused: S.common.paused })[status]
  const handoff = handoffByStudent[studentId]
  const handoffTag = (plan: PlanResponse) => {
    if (plan.status !== 'published') return ''
    if (!handoff) return S.workspace.handoff.unknown
    const status = handoff.plans.find(item => item.id === plan.id)?.handoff_status
    return status === 'current' ? S.workspace.handoff.current : status === 'upcoming' ? S.workspace.handoff.upcoming : ''
  }
  const planOpts = plans.map((p) => ({
    id: p.id,
    label: p.name, importedHistory: p.imported_history, estimated: p.date_estimated,
    group: p.group,
    status: p.status,
    startDate: p.start_date,
    sub: S.workspace.plan.startSummary(fmtStart(p.start_date), p.plan_weeks),
    tag: p.imported_history ? S.batch.history : [statusTag(p.status), handoffTag(p), p.pending_revision_saved_at ? S.common.pendingChanges : ''].filter(Boolean).join(' · '),
  }))
  const historicalReadOnly = !!loaded?.plan.imported_history || loaded?.plan.status === 'completed' || loaded?.plan.status === 'paused'
  const planContentEditable = !loaded?.plan.imported_history && !studentEnded && (loaded?.plan.status === 'draft' || loaded?.plan.status === 'published')
  const currentStudentPlan = plans.find(plan => plan.status === 'published' && plan.start_date <= today && today <= plan.end_date)
  const studentPlanCursor = handoff?.current_plan_id
    ? rosterDataByStudent[studentId]?.planCursor
    : null

  const suggestionToast = suggestionNotice && <div role="status" className="coach-toast">{suggestionNotice}</div>
  if (view === 'template' && templateSession && catalog) return <>{dialog}{suggestionToast}<TemplateEditor template={templateSession.template}
    isNew={templateSession.isNew} student={studentName} catalog={catalog} index={index} onDone={async () => {
      setTemplateTarget({plan:planId})
      if (await changeView('editor')) {
        setTemplateSession(null)
        try {sessionStorage.removeItem(templateSessionKey)} catch { /* Storage is optional. */ }
      }
    }} /></>

  return (
    <TrainingOneRmProvider value={{ ...oneRm, openProfile: profileRequest, onProfileOpened: clearProfileRequest }}>
    <DaySkipContext.Provider value={{ byDay, studentName, busy, decide: (id, choice) => void decide(id, choice, studentName) }}>
    <BatchContext.Provider value={batch}><CoachShell
      reminderNavigation={reminderNavigation}
      alertBell={<TrainingAlertToasts coachId={me.id} {...alertProps} cards={delivery.visible} batch={delivery.batch}
        onCollapse={delivery.collapse} onClear={() => dismissAlerts(delivery.visible)} />}
      view={view}
      onChange={(next) => { batch?.hide(); void changeView(next) }}
      me={me}
      exerciseCount={exerciseList.length}
      overviewItems={overviewItems}
      unreadCount={unreadCount}
      videoCount={videoCount}
      lastSyncedAt={lastSyncedAt}
      onLogout={signOut}
      onConfirmLeave={confirmLeave}
      commandStudents={students.map((student) => ({ id: student.id, label: student.alias ?? student.display_name, student }))}
      commandExercises={exerciseList.map((exercise) => ({
        id: exercise.id,
        label: fmt.exerciseName({ name: catalog?.get(exercise.id)?.name ?? displayExerciseName(exercise.name), name_en: exercise.name_en, created_by_coach_id: exercise.created_by_coach_id }),
        secondary: resolveLocale() !== 'en' ? exercise.name_en : null,
      }))}
      onCommandStudent={async id => { await openStudentEditor(id) }}
      onCommandExercise={openExerciseFromCommand}
      studentRail={view === 'editor' && students.length > 0 ? <StudentRail students={students}
        currentStudentId={studentId} conversations={conversations} videosByStudent={videosByStudent} coachId={me.id}
        onSelect={async (id, unread) => { if (unread) await openFromOverview(id, 'chat'); else await openStudentEditor(id) }} /> : undefined}
    >
      {dialog}
      {sessionDead && <div className="chat-session-banner">{S.workspace.plan.sessionExpired}</div>}
      {view === 'editor' && showEditorPreview && (
        <div className="workspace-preview">
          <div className="preview-content" {...{ inert: '' }}>
            <PlanEditor
              key="sample-preview" readOnly samplePreview
              initialWeeks={sampleWeeks}
              weeksCount={sampleWeeks.length}
              studentName={S.workspace.plan.sampleStudent}
              planName={S.workspace.plan.samplePlan}
              exerciseIndex={index}
            />
          </div>
          <button className="preview-invite-link" onClick={async () => {
            if (await changeView('board')) requestAnimationFrame(() => document.querySelector<HTMLElement>('.overview-page .overview-invite')?.focus())
          }}>{S.workspace.overview.invite}</button>
          <OverviewInvite preview loadInvitation={loadOverviewInvitation} />
        </div>
      )}
    {view === 'editor' && !showEditorPreview && <div ref={editorShellRef} style={{ position: 'relative', height: '100%' }}>
      <CoachMeetResultsProvider key={studentId} studentId={studentEnded ? undefined : studentId}>
      <PlanEditor
        key={planId || `empty-${studentId}`}
        creation={creation.current}
        onRecoveryChecked={setRecoveryBlocked}
        initialTemplates={!!templateTarget && ('student' in templateTarget
          ? templateTarget.student === studentId : templateTarget.plan === planId)}
        onEditTemplate={catalog ? async (template,isNew=false) => {
          if (viewTransitioning.current) return
          setTemplateSession({template,isNew})
          if (await changeView('template')) {
            try {sessionStorage.setItem(templateSessionKey, JSON.stringify({studentId,templateId:template.id}))} catch { /* Storage is optional. */ }
          }
          else setTemplateSession(null)
        } : undefined}
        previousCycle={previousCycle}
        reminderNavigation={reminderNavigation}
        todayIntent={todayIntent}
        dayIntent={dayIntent}
        trainingAlertBanners={!studentEnded && loaded && <TrainingAlertBanners {...alertActions} cards={[
          ...visitAlerts.filter(c => c.studentId === studentId),
          ...cards.filter(c => c.studentId === studentId && c.kind === 'plan_ending'),
        ]} />}
        exerciseNoteRef={exerciseNoteRef}
        coachId={me.id} videos={videosByStudent[studentId]} onRefreshVideos={refreshStudentVideos} onVideoViewed={markEditorVideoViewed}
        feedbackRef={editorFeedbackRef} feedbackSession={editorFeedback?.studentId === studentId ? editorFeedback.session : null}
        onFeedbackSessionChange={session => setEditorFeedback({ studentId, session })}
        initialWeeks={loaded?.weeks ?? []}
        initialServerWeeks={loaded?.serverWeeks}
        weeksCount={loaded?.weeksCount ?? 0}
        studentName={studentName}
        studentId={studentId}
        onboardingProfile={rosterDataByStudent[studentId]?.profile}
        exerciseStatsOverview={isFailedRosterDatum(rosterDataByStudent[studentId]?.overview) ? null : rosterDataByStudent[studentId]?.overview}
        planName={loaded?.plan.name ?? S.workspace.plan.noPlanParenthesized}
        planStartDate={loaded?.plan.start_date}
        planUpdatedAt={loaded?.plan.updated_at}
        pendingRevisionSavedAt={loaded?.plan.pending_revision_saved_at}
        planStatus={loaded?.plan.status}
        pastPlan={handoff?.plans.find(item => item.id === loaded?.plan.id)?.handoff_status === 'past'}
        handoffLabel={handoff === null ? S.workspace.handoff.unknown : loaded ? handoffTag(loaded.plan) : undefined}
        onRetryHandoff={handoff === null || isFailedRosterDatum(rosterDataByStudent[studentId]?.weekTonnageKg) ? () => refreshRosterWeekTonnage(studentId, true) : undefined}
        restDaysEnabled={loaded?.plan.rest_days_enabled === true}
        totalShiftDays={loaded?.plan.total_shift_days}
        latestShift={loaded?.plan.latest_shift}
        onPlanRefreshed={catalog ? (plan) => {
          readSkips(plan)
          updateStudentPlans(plan.trainee_id, plans => plans.map(item => item.id === plan.id ? plan : item))
          setLoaded((current) => current?.plan.id === plan.id
            ? { plan, weeks: mapPlanToWeeks(plan, catalog), weeksCount: plan.plan_weeks }
            : current)
        } : undefined}
        studentPlanCursor={studentPlanCursor}
        onOpenStudentCurrent={currentStudentPlan && !studentEnded ? async () => {
          if (!catalog) return
          const id = currentStudentPlan.id
          cancelEditorIntent()
          const sequence = intentSequence.current
          if (id !== planId) {
            try { if (!(await loadPlan(id, catalog))) return }
            catch (e) {
              const fallback = S.workspace.plan.openPlanFailed
              setError({ message: errText(e, fallback), retry: { kind: 'plan', id, fallback } })
              return
            }
          }
          if (sequence === intentSequence.current) setTodayIntent({ date: today, token: sequence })
        } : undefined}
        readOnly={historicalReadOnly || studentEnded}
        student={selectedStudent}
        initialPublished={loaded?.plan.status === 'published'}
        onBackfillAfterPublish={loaded ? async () => { await markImportedHistory(loaded.plan.id) } : undefined}
        onPublish={!studentEnded && loaded?.plan.status === 'draft' ? async () => {
          const updated = await publishPlan(loaded.plan.id)
          const refreshed = updateStudentPlans(updated.trainee_id, (prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
          setLoaded((prev) => (prev && prev.plan.id === updated.id ? { ...prev, plan: { ...prev.plan, ...updated } } : prev))
          const result = await refreshed
          if (result?.plans.find(plan => plan.id === updated.id)?.handoff_status === 'upcoming') {
            return S.workspace.handoff.publishedUpcoming
          }
        } : undefined}
        onSave={loaded && planContentEditable ? async (weeks, importStart, _unused, onProgress, deletedDayIds) => {
          const reconcileOptions = {
            published: loaded.plan.status === 'published',
            catalog: catalog ?? undefined,
          }
          const result = importStart
            ? await reconcileImportedPlan(loaded.plan.id, weeks, importStart, onProgress, reconcileOptions)
            : await saveBlockPlan(loaded.plan.id, weeks, onProgress, { ...reconcileOptions, deletedDayIds })
          if (result.planStartDate && result.planEndDate && result.planWeeks != null) {
            const calendar = {
              start_date: result.planStartDate,
              end_date: result.planEndDate,
              plan_weeks: result.planWeeks,
            }
            // The editor remains mounted after an import/date shift. Update the
            // parent-owned plan too, otherwise the next shift/undo would derive
            // from stale metadata even though the backend already accepted it.
            updateStudentPlans(loaded.plan.trainee_id, (prev) => prev.map((plan) => (
              plan.id === loaded.plan.id ? { ...plan, ...calendar } : plan
            )))
            setLoaded((prev) => (
              prev && prev.plan.id === loaded.plan.id
                ? { ...prev, plan: { ...prev.plan, ...calendar }, weeksCount: calendar.plan_weeks }
                : prev
            ))
          } else {
            refreshRosterWeekTonnage(
              loaded.plan.trainee_id,
            )
          }
          return result
        } : undefined}
        onRename={loaded && planContentEditable ? async (name) => {
          const updated = await patchPlan(loaded.plan.id, { name })
          // Keep the switcher list + the loaded plan in sync so the new name shows everywhere.
          updateStudentPlans(updated.trainee_id, (prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
          setLoaded((prev) => (prev && prev.plan.id === updated.id ? { ...prev, plan: { ...prev.plan, ...updated } } : prev))
        } : undefined}
        onChangeStartDate={loaded && planContentEditable ? async (startDate) => {
          const calendar = {
            start_date: startDate,
            end_date: planEndISO(startDate, loaded.plan.plan_weeks),
            anchor_weekday: weekdayIndex(startDate) + 1,
          }
          const updated = await patchPlan(loaded.plan.id, calendar)
          const nextPlan = { ...updated, ...calendar }
          updateStudentPlans(loaded.plan.trainee_id, (prev) => prev.map((plan) => (
            plan.id === loaded.plan.id ? { ...plan, ...nextPlan } : plan
          )))
          setLoaded((prev) => prev && prev.plan.id === loaded.plan.id
            ? { ...prev, plan: { ...prev.plan, ...nextPlan } }
            : prev)
        } : undefined}
        onChangePlanWeeks={loaded && !studentEnded ? async (planWeeks) => {
          if (loaded.plan.status !== 'draft') throw new Error('PLAN_NOT_DRAFT')
          await resizeServerPlanWeeks(loaded.plan.id, planWeeks)
          updateStudentPlans(loaded.plan.trainee_id, (prev) => prev.map((plan) => plan.id === loaded.plan.id ? { ...plan, plan_weeks: planWeeks } : plan))
          setLoaded((prev) => prev && prev.plan.id === loaded.plan.id
            ? {
                ...prev,
                plan: {
                  ...prev.plan,
                  plan_weeks: planWeeks,
                  days: prev.plan.days.filter((day) => day.week_number <= planWeeks),
                },
                weeksCount: planWeeks,
              }
            : prev)
        } : undefined}
        exerciseIndex={index}
        onCreateExercise={handleCreateExercise}
        students={studentOpts}
        currentStudentId={studentId}
        onSwitchStudent={switchStudent}
        plans={planOpts}
        currentPlanId={planId}
        onSwitchPlan={switchPlan}
        onPlanAction={studentEnded ? undefined : handlePlanAction}
        openSettingsRequest={settingsTarget === planId}
        onSettingsRequestHandled={() => setSettingsTarget(null)}
        onNewPlan={studentEnded ? undefined : newPlan}
        onImportPlan={studentEnded ? undefined : importPlan}
        onDeleteCurrentDraft={!studentEnded && loaded?.plan.status === 'draft' ? () => { setDeleteError(''); setDeleteOpen(true) } : undefined}
        onMarkComplete={!studentEnded && loaded?.plan.status === 'published' ? () => { setCompleteError(''); setCompleteOpen(true) } : undefined}
        onBackfillHistory={!studentEnded && loaded && !loaded.plan.imported_history && loaded.plan.status !== 'draft' && loaded.plan.start_date < todayISO()
          ? () => { setBackfillError(''); setBackfillOpen(true) }
          : undefined}
        onOpenVideos={() => editorFeedbackRef.current?.openFeedbackVideo()}
        onBackToBoard={() => { void changeView('board') }}
        withEditorFrozen={withEditorFrozen}
        onLeaveGuardChange={setLeaveGuard}
        onPendingRevisionSavedAtChange={loaded ? (savedAt) => {
          updateStudentPlans(loaded.plan.trainee_id, (prev) => prev.map((plan) => (
            plan.id === loaded.plan.id ? { ...plan, pending_revision_saved_at: savedAt } : plan
          )))
          setLoaded((prev) => prev && prev.plan.id === loaded.plan.id
            ? { ...prev, plan: { ...prev.plan, pending_revision_saved_at: savedAt } }
            : prev)
        } : undefined}
        showCommunication={editorIntent?.studentId === studentId && editorIntent.ready && editorIntent.kind === 'chat'}
        communicationOpen={chatOpen} onCommunicationOpenChange={changeChatOpen}
        onAnnotationPrepared={(videoId, image) => {
          const key = communicationDraftKey(studentId, videoId)
          setCommunicationDrafts(all => ({ ...all, [key]: { ...(all[key] ?? { text: '', images: [] }), images: [...(all[key]?.images ?? []), image] } }))
          changeChatOpen(true)
        }}
        renderCommunication={context => (<EditorChat {...context} skipLinks={skipLinks} communicationDrafts={communicationDrafts} setCommunicationDrafts={setCommunicationDrafts}
        me={me} students={students} selectedStudentId={studentId} conversations={conversations}
        bindLostIds={bindLostIds} sessionDead={sessionDead} activeId={chatActiveId} drafts={chatDrafts}
        onPlayVideo={(id, target) => { if (id === studentId) setChatVideoIntent({ studentId: id, target }) }}
        onActiveIdChange={setChatActiveId} onStudentChange={id => { void switchStudent(id) }}
        onHoverExercise={target => exerciseNoteRef.current?.hover(target)}
        onOpenPlan={(id, target) => target ? openExerciseNote(id, target) : openStudentEditor(id)} onDraftChange={updateChatDraft}
        onConversationsChanged={applyConversations} onReadStateApplied={applyReadState}
        onBindLost={id => setBindLostIds(prev => new Set(prev).add(id))} onSessionExpired={() => setSessionDead(true)}
      />)}
        // Creation and deletion dialogs live inside the shell and must stay interactive.
        suspended={viewSwitching || creatingPlan || importingPlan || deletingDraft}
      />
      </CoachMeetResultsProvider>

      {viewSwitching && (
        <div
          data-testid="view-switch-shield"
          style={{ position: 'absolute', inset: 0, zIndex: 200, cursor: 'wait' }}
          onMouseDown={(e) => e.preventDefault()}
        />
      )}
      {!loaded && (
        <div style={{ position: 'absolute', inset: '120px 0 0', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', paddingTop: 80, pointerEvents: 'none' }}>
          {studentSwitching
            ? <div style={{ color: 'var(--fg-tertiary)' }}>{S.common.loadingEllipsis}</div>
            : <>
                <div style={{ color: 'var(--fg-secondary)', marginBottom: 14 }}>{S.workspace.plan.studentNoPlan(studentName)}</div>
                <div style={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: '1fr', gap: 10, pointerEvents: 'auto' }}>
                  <button disabled={studentEnded} onClick={newPlan} style={btn}>{S.workspace.plan.newPlan}</button>
                  {importPlan && <button disabled={studentEnded} onClick={importPlan} style={btn}>↑ {batch && !batch.readOnly ? S.batch.title : S.sheetImport.title}{batch?.readOnly && ' · ' + S.batch.elsewhere}</button>}
                </div>
              </>}
        </div>
      )}
      <BackfillHistoryDialog
        open={!studentEnded && backfillOpen && !!loaded}
        name={loaded?.plan.name ?? ''}
        weeks={loaded?.plan.plan_weeks ?? 0}
        busy={backfilling}
        error={backfillError}
        onClose={() => { if (!backfilling) setBackfillOpen(false) }}
        onConfirm={() => { void backfillHistory() }}
      />
      {blockNotice && <div role="status" className="coach-toast">{blockNotice}</div>}
      <NewPlanDialog creation={creation} plans={plans} competitionDate={rosterDataByStudent[studentId]?.profile?.competition_date}
        onCreateTemplates={job => withEditorFrozen(() => createFromTemplates(job))}
        onCreateGroup={(...args) => withEditorFrozen(() => createGroup(...args))} key={studentId + ':' + (newPlanStart ?? '')} initialStartDate={newPlanStart}
        open={creatingPlan} traineeId={studentId} studentName={studentName}
        onClose={() => setCreationDialog(null)} onCreate={(...args) => withEditorFrozen(() => createNewPlan(...args))} />
      {importingPlan && (() => {
        const single = { creation, traineeId: studentId, studentName, exerciseIndex: index, status: importStatus,
          onCreated: acceptImportedPlan, onClose: () => setCreationDialog(null),
          onRemainingChange: (remaining:number) => setStudentImport(prev => prev?.studentId === studentId ? { ...prev, remaining_today: remaining } : prev) }
        return <BatchDialog key={'import:' + studentId} single={single} students={batch?.students ?? []} onStart={batch?.readOnly ? undefined : batch?.start} onClose={single.onClose}/>
      })()}
      <DeletePlanDialog
        open={deletingDraft} history={actionPlan?.imported_history}
        name={(actionPlan ?? loaded?.plan)?.name ?? ''}
        weeks={(actionPlan ?? loaded?.plan)?.plan_weeks ?? 0}
        trainingDays={actionPlan ? actionTrainingDays : loaded?.plan.days.length ?? 0}
        deleting={deleting}
        error={deleteError}
        onClose={() => { if (!deleting) setDeleteOpen(false) }}
        onDelete={() => { void deleteCurrentPlan() }}
      />
      <CompletePlanDialog
        open={!studentEnded && completeOpen && (actionPlan ?? loaded?.plan)?.status === 'published'}
        name={(actionPlan ?? loaded?.plan)?.name ?? ''}
        weeks={(actionPlan ?? loaded?.plan)?.plan_weeks ?? 0}
        completing={completing}
        error={completeError}
        onClose={() => { if (!completing) setCompleteOpen(false) }}
        onComplete={() => { void markCurrentComplete() }}
      />
    </div>}
    {view === 'catalog' && <CatalogPage
      exerciseList={exerciseList}
      catalog={catalog}
      index={index}
      currentCoachId={me.id}
      onCreateExercise={handleCreateExercise}
      onUpdateExercise={handleUpdateExercise}
      onDeleteExercise={handleDeleteExercise}
      onUseExercise={() => { void changeView('editor') }}
      commandExerciseId={commandExerciseId}
      onCommandExerciseHandled={() => setCommandExerciseId(null)}
    />}
    {view === 'board' && (batch && batch.target !== undefined && catalog && index
      ? <ImportPage session={batch} catalog={catalog} index={index}
          open={item=>void openStudentEditor(item.trainee_id!,false,undefined,item.plan_id!)} />
      : <div className="overview-page">
      <OverviewWall students={students} plans={plansByStudent} data={rosterDataByStudent} acceptedId={accepted?.student_id} acceptedRequestId={accepted?.id}
        invitation={loadOverviewInvitation} requests={{ requests: bindRequests ?? [], onRequestsChanged:applyBindRequests,onAccepted:refreshStudentsAfterAccept }}
        onReadProfile={id => {
          // Superseding a read in flight would leave the editor without the stance it waits for.
          if (latestProfileRead.current.has(id)) return
          void fetchRosterProfile(id).then(profile => {
            // Percentages in the plan are worked out from the overview's copy of the same three numbers.
            const overview = rosterDataByStudentRef.current[id]?.overview
            if (!profile || !overview || isFailedRosterDatum(overview)) return
            updateRosterData(id, { overview: { ...overview, one_rm: {
              squat: profile.squat_1rm_kg ?? null, bench: profile.bench_1rm_kg ?? null, deadlift: profile.deadlift_1rm_kg ?? null,
            } } })
          })
        }}
        exerciseName={alertActions.exerciseName}
        open={async (id,day)=>{ if(await openStudentEditor(id,false,day) && day)setDayIntent({token:intentSequence.current,planDayId:day}) }}
        newPlan={(id,endDate)=>void openReminder(id,{kind:'plan_ending',endDate})}
        openPlan={(id,planId)=>void openStudentEditor(id,false,undefined,planId)}
        beforeUnbind={async()=>await confirmWorkspaceLeave()}
        onChanged={patch=>{
          ++rosterVersion.current
          setStudents(previous=>previous.map(s=>s.id===patch.id?{...s,...patch}:s))
          if(patch.bond_status==='ended'){vip.refresh();void refreshAlerts()}
        }}
      />
    </div>)}
    {view === 'tracking' && <TrackingDashboard
          coachId={me.id}
          loadInvitation={loadOverviewInvitation}
          students={hasActiveStudents ? students : []}
          selectedStudentId={studentId}
          onStudentChange={setStudentId}
          overview={isFailedRosterDatum(rosterDataByStudent[studentId]?.overview) ? null : rosterDataByStudent[studentId]?.overview}
          onEnsureOverview={ensureTrackingOverview}
        />}
      {whatsNew({tryOneRm:async () => {
        // Prefer an athlete whose profile is known to be filled in: only then are there numbers to click.
        const filled = (s: CoachStudent) => !!rosterDataByStudentRef.current[s.id]?.profile
        const current = activeStudents.find(s => s.id === studentId)
        const id = (current && filled(current) ? current : activeStudents.find(filled) ?? current ?? activeStudents[0])?.id
        if (id && await openStudentEditor(id)) setProfileRequest(request => ({ studentId: id, token: (request?.token ?? 0) + 1 }))
      }, tryBlockTemplate:async hasTemplates => {
        const candidates = hasTemplates ? activeStudents : studentsWithPlans
        const id = candidates.find(s => s.id === studentId)?.id ?? candidates[0]?.id
        if (!id) return
        if (view === 'editor' && id === studentId && hasTemplates && !(await withEditorFrozen(confirmWorkspaceLeave))) return
        if (!await openStudentEditor(id)) return
        if (hasTemplates) {
          if (vip.enforced && blockPlan(vip.state)) return
          setNewPlanStart(undefined)
          setCreationDialog('manual')
        } else {
          changeChatOpen(true)
          setTemplateTarget({student:id})
        }
      },tryBatchImport:async () => { if (await changeView('board')) batch?.launch() }})}
      {showTour && <CoachTour onView={changeView} onComplete={() => setShowTour(false)} />}
      {batch?.toast}
      {batch?.dialog && <BatchDialog students={batch.students} onStart={batch.start} onView={batch.groups.length ? () => {batch.close(); void batch.go()} : undefined} onClose={batch.close}/>}
    </CoachShell></BatchContext.Provider>
    </DaySkipContext.Provider>
    {suggestionToast}
    </TrainingOneRmProvider>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ height: '100vh', background: 'var(--bg)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      {children}
    </div>
  )
}
const btn: React.CSSProperties = {
  background: 'var(--card-bg)', color: 'var(--txt)', border: '1px solid var(--bd)', borderRadius: 'var(--r-md)', padding: '9px 16px', fontWeight: 600, fontSize: 13, cursor: 'pointer',
}
