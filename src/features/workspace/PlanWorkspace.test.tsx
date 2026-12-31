import * as batchApi from '../../api/batchImports'
import * as batchBrowser from '../plan-editor/import/batch/browser'
import * as uploads from '../../api/uploads'
import { readFileSync } from 'node:fs'
import { acknowledge, answerPrompt, promptDialog, promptText } from '../../test/prompt'
import * as planImports from '../../api/planImports'
import { warmupTemplates } from '../../api/warmups'
import { planTemplates } from '../../api/planTemplates'
import * as importDialog from '../plan-editor/import/ImportPlanDialog'
import { setLocale } from '../../i18n/strings'
import { releases } from '../whats-new/releases'
import { blockKey, openBlockDay } from '../plan-editor/blockGridTestUtils'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { AuthUser, ChatConversation, ChatMessage, CoachBindRequest, ExerciseResponse, PlanResponse, PlanWithChildren, StudentVideo } from '../../api/types'
import { ApiException } from '../../api/client'
import type { Week } from '../plan-editor/types'
import { setRefFirstLine } from '../chat/setRef'
import abandonedFixture from './fixtures/plan-handoff/abandoned-tail.json'
import completedFixture from './fixtures/plan-handoff/all-completed.json'
import emptyFixture from './fixtures/plan-handoff/no-plans.json'
import threeFixture from './fixtures/plan-handoff/three-consecutive.json'
import handoffFixture from './fixtures/plan-handoff/feedback.json'
import exerciseFixture from '../chat/fixtures/exercise-note.json'

const measurement = vi.hoisted(() => vi.fn())
vi.mock('../../analytics/coach', () => ({
  captureCoach: () => ({ id: () => 'operation', track: measurement }),
}))

const api = vi.hoisted(() => ({
  realEditor: false,
  realCatalog: false,
  shiftPlan: vi.fn(), undoPlanShift: vi.fn(),
  getPendingRevision: vi.fn(), putPendingRevision: vi.fn(), deletePendingRevision: vi.fn(),
  deletePlan: vi.fn(),

  publicInvite: vi.fn(),
  meRequest: vi.fn(),
  rejectBindRequest: vi.fn(),
  getOverviewAlerts: vi.fn(),
  getAlertStates: vi.fn(),
  postAlertStates: vi.fn(),
  markPlanViewed: vi.fn(),
  getStudentSetLogs: vi.fn(),
  markVideoViewed: vi.fn(),
  getStudentPlanHandoff: vi.fn(),
  getStudentPlans: vi.fn(),
  getPlan: vi.fn(),
  publishPlan: vi.fn(),
  createPlan: vi.fn(),
  createPlanGroup: vi.fn(),
  batchDays: vi.fn(),
  patchPlan: vi.fn(),
  getStudentOnboarding: vi.fn(),
  getBindRequests: vi.fn(),
  getStudentVideos: vi.fn(),
  getStudentFeedback: vi.fn(),
  getExerciseStatsOverview: vi.fn(),
  getExerciseStats: vi.fn(),
  refreshCoachStudents: vi.fn(),
  acceptBindRequest: vi.fn(),
  getInviteCodes: vi.fn(),
  listExercises: vi.fn(),
  getExerciseUsageStats: vi.fn(),
  createCustomExercise: vi.fn(),
  updateCustomExercise: vi.fn(),
  deleteCustomExercise: vi.fn(),
  listConversations: vi.fn(),
  getMessages: vi.fn(),
  markConversationRead: vi.fn(),
  sendTextMessage: vi.fn(),
  openConversation: vi.fn(),
  captureEditorProps: vi.fn(),
  getUploadUrl: vi.fn(),
  patchCoachRpe: vi.fn(),
  postCoachFeedback: vi.fn(),
  getVideoMarkers: vi.fn(),
  createVideoMarker: vi.fn(),
  deleteVideoMarker: vi.fn(),
  reconcilePlan: vi.fn(),
  reconcileImportedPlan: vi.fn(),
  resizeServerPlanWeeks: vi.fn(),
  guardLeave: vi.fn(),
}))

vi.mock('../../api/pendingRevision', () => ({ getPendingRevision: api.getPendingRevision, putPendingRevision: api.putPendingRevision, deletePendingRevision: api.deletePendingRevision }))

vi.mock('../../api/client', async importOriginal => ({ ...await importOriginal<typeof import('../../api/client')>(), request: api.meRequest }))
vi.mock('../../api/onboarding', () => ({ getPublicInvite: api.publicInvite }))
vi.mock('../../api/overviewAlerts', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/overviewAlerts')>(),
  getAlertStates: api.getAlertStates, postAlertStates: api.postAlertStates, getOverviewAlerts: api.getOverviewAlerts, markPlanViewed: api.markPlanViewed }))
vi.mock('../../api/invite', async importOriginal => ({ ...await importOriginal<typeof import('../../api/invite')>(), getInviteCodes: api.getInviteCodes }))
vi.mock('../../api/plans', async importOriginal => ({
  decideDaySkip: (await importOriginal<typeof import('../../api/plans')>()).decideDaySkip,
  shiftPlan: api.shiftPlan, undoPlanShift: api.undoPlanShift,
  getStudentPlanHandoff: api.getStudentPlanHandoff,
  getStudentPlans: api.getStudentPlans,
  getPlan: api.getPlan,
  getStudentOnboarding: api.getStudentOnboarding,
  publishPlan: api.publishPlan,
  createPlan: api.createPlan,
  createPlanGroup: api.createPlanGroup,
  batchDays: api.batchDays,
  patchPlan: api.patchPlan,
  markImportedHistory: vi.fn(),
  deletePlan: api.deletePlan,
}))
vi.mock('../../api/exercises', () => ({
  listExercises: api.listExercises,
  getExerciseUsageStats: api.getExerciseUsageStats,
  createCustomExercise: api.createCustomExercise,
  updateCustomExercise: api.updateCustomExercise,
  deleteCustomExercise: api.deleteCustomExercise,
}))
vi.mock('../../api/coach', () => ({
  getRosterStats: async () => ({ months: [] }),
  getStudentSetLogs: api.getStudentSetLogs,
  getBindRequests: api.getBindRequests,
  getStudentVideos: api.getStudentVideos,
  getStudentFeedback: api.getStudentFeedback,
  getExerciseStatsOverview: api.getExerciseStatsOverview,
  getExerciseStats: api.getExerciseStats,
  refreshCoachStudents: api.refreshCoachStudents,
  acceptBindRequest: api.acceptBindRequest,
  getInviteCodes: api.getInviteCodes,
  getUploadUrl: api.getUploadUrl,
  patchCoachRpe: api.patchCoachRpe,
  postCoachFeedback: api.postCoachFeedback,
  rejectBindRequest: api.rejectBindRequest,
}))
vi.mock('../../api/markers', () => ({
  markVideoViewed: api.markVideoViewed,
  getVideoMarkers: api.getVideoMarkers,
  createVideoMarker: api.createVideoMarker,
  deleteVideoMarker: api.deleteVideoMarker,
}))
vi.mock('../../api/chat', () => ({
  listConversations: api.listConversations,
  getMessages: api.getMessages,
  markConversationRead: api.markConversationRead,
  sendTextMessage: api.sendTextMessage,
  openConversation: api.openConversation,
}))
vi.mock('../plan-editor/reconcile', async importOriginal => ({
  ...await importOriginal<typeof import('../plan-editor/reconcile')>(),
  reconcilePlan: api.reconcilePlan,
  reconcileImportedPlan: api.reconcileImportedPlan,
  resizeServerPlanWeeks: api.resizeServerPlanWeeks,
}))
vi.mock('../plan-editor/PlanEditor', async importOriginal => {
  const real = await importOriginal<typeof import('../plan-editor/PlanEditor')>()
  return ({
  PlanEditor: (props: {
    renderCommunication?: import('../plan-editor/PlanEditor').PlanEditorProps['renderCommunication']
    communicationOpen?: boolean
    onCommunicationOpenChange?: (open: boolean) => void
    initialWeeks: Week[]
    readOnly?: boolean
    onSave?: unknown
    onRename?: unknown
    onLeaveGuardChange?: (guard: (() => Promise<boolean>) | null) => void
    students?: { id: string; label: string }[]
    currentStudentId?: string
    onSwitchStudent?: (id: string) => void
    plans?: { id: string; label: string }[]
    onPublish?: () => Promise<void>
    onChangeStartDate?: (startDate: string) => Promise<void>
  }) => {
    api.captureEditorProps(props)
    if (api.realEditor) return <real.PlanEditor {...props as import('../plan-editor/PlanEditor').PlanEditorProps} />
    const { initialWeeks, onLeaveGuardChange, students, currentStudentId, plans, onPublish } = props
    api.captureEditorProps(props)
    useEffect(() => {
      onLeaveGuardChange?.(() => api.guardLeave())
      return () => onLeaveGuardChange?.(null)
    }, [onLeaveGuardChange])
    return (
      <div>
        <div className="mock-communication" hidden={props.communicationOpen === false}>
          {props.renderCommunication?.({ entries: [], feedbackItems: [], onCancelVideo: () => {}, onFeedbackSent: () => {}, onOpenEntry: () => {}, readOnly: false })}
        </div>
        <button aria-label={props.communicationOpen ? '收起侧栏' : '展开侧栏'} onClick={() => props.onCommunicationOpenChange?.(!props.communicationOpen)} />
        <div data-testid="editor-note">{initialWeeks[0]?.days[0]?.rows[0]?.note}</div>
        <div data-testid="current-student">{currentStudentId}</div>
        <div data-testid="plan-options">{plans?.map((item) => item.label).join('|')}</div>
        {onPublish && <button data-testid="publish-plan" onClick={() => { void onPublish() }}>发布计划</button>}
        {students?.map((student) => (
          <button key={student.id} data-testid={`switch-${student.id}`} onClick={() => props.onSwitchStudent?.(student.id)}>
            {student.label}
          </button>
        ))}
      </div>
    )
  },
})})
vi.mock('../catalog/CatalogPage', async importOriginal => {
  const real = await importOriginal<typeof import('../catalog/CatalogPage')>()
  return {
    CatalogPage: (props: Parameters<typeof real.CatalogPage>[0]) => api.realCatalog ? <real.CatalogPage {...props} /> : (
      <>
        <button type="button" onClick={() => props.onUseExercise(props.exerciseList[0])}>使用动作并返回编辑器</button>
        <span data-testid="command-exercise">{props.commandExerciseId}</span>
      </>
    ),
  }
})

import { VipProvider } from '../vip/VipWorkspace'
import { VipContext } from '../vip/context'
import { PlanWorkspace } from './PlanWorkspace'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const exercise: ExerciseResponse = {
  id: 'exercise', name: '深蹲', name_en: null, exercise_type: 'main_lift', main_lift_family: 'squat',
  is_competition_lift: true, muscle_groups: [], equipment: [], movement_pattern: [],
  competition_stance: null, created_by_coach_id: null, created_at: '2026-01-01T00:00:00Z',
}
const me: AuthUser = { id: 'coach', phone: '+8613900000001', role: 'coach', createdAt: '2026-01-01T00:00:00Z' }
const chatConversation = (unreadCount: number): ChatConversation => ({
  id: 'conversation', other_party: { id: 'student', display_name: '学员' },
  last_message: { id: 'chat-message', seq: 1, kind: 'text', preview: '新消息', created_at: '2026-07-22T10:00:00Z', sender_id: 'student' },
  last_message_at: '2026-07-22T10:00:00Z', unread_count: unreadCount,
  my_last_read: null, other_last_read: null,
})
const chatMessage: ChatMessage = {
  id: 'chat-message', conversation_id: 'conversation', seq: 1, sender_id: 'student', kind: 'text', body: '新消息',
  attachment_id: null, image_url: null, image_expires_in: null,
  set_ref: null, video_url: null, video_expires_in: null,
  client_id: 'student-client', created_at: '2026-07-22T10:00:00Z',
}
const bindRequest: CoachBindRequest = {
  id: 'request',
  student_id: 'student-2',
  display_name: '新学员',
  submitted_at: '2026-07-27T10:00:00Z',
  expired_at: '2026-08-03T10:00:00Z',
  masked_phone: '139****0000',
  invite_code: 'INVITE',
  onboarding: {
    completed: true,
    upload_count: 0,
    deadlift_style: null,
  },
}

function plan(note: string, status: PlanWithChildren['status'] = 'draft'): PlanWithChildren {
  return {
    id: 'plan', coach_id: 'coach', trainee_id: 'student', name: '计划',
    start_date: '2026-01-05', end_date: '2026-01-11', plan_weeks: 1,
    source: 'coach', source_template_id: null, status, kind: 'regular',
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    total_shift_days: 0, latest_shift_created_at: null, latest_shift: null,
    days: [{
      id: 'day', plan_id: 'plan', day_of_week: 1, week_number: 1, sort_order: 0,
      shifted_to_date: null,
      exercises: [{
        id: 'plan-exercise', plan_day_id: 'day', exercise_id: 'exercise', is_main_lift: true,
        sort_order: 0, target: null, notes: note, sets: [{
          id: 'set', plan_exercise_id: 'plan-exercise', set_number: 1, target_reps: 5,
          target_reps_max: null, intensity_mode: 'weight', target_value: '100', set_type: 'working',
          rest_seconds: null, coach_note: null, created_at: '2026-01-01T00:00:00Z',
        }],
      }],
    }],
  }
}

function studentPlan({
  id,
  studentId,
  name,
  status = 'draft',
  startDate = '2026-01-05',
  endDate = '2026-01-11',
}: {
  id: string
  studentId: string
  name: string
  status?: PlanResponse['status']
  startDate?: string
  endDate?: string
}): PlanWithChildren {
  return {
    ...plan(name),
    id,
    trainee_id: studentId,
    name,
    status,
    start_date: startDate,
    end_date: endDate,
    days: [],
  }
}

function video(id: string, exerciseName: string, viewedAt: string | null = null): StudentVideo {
  return {
    id,
    set_log_id: 'set-log',
    plan_exercise_id: 'plan-exercise',
    content_type: 'video/mp4',
    size_bytes: 1024,
    filename: `${id}.mp4`,
    created_at: '2026-07-27T08:00:00Z',
    logged_at: '2026-07-27T08:00:00Z',
    exercise_name: exerciseName,
    set_index: 1,
    weight_kg: '100',
    reps: 5,
    viewed_at: viewedAt,
  }
}

function clickButton(host: HTMLElement, label: string): void {
  const button = [...host.querySelectorAll('button')].find((item) => item.textContent?.includes(label))
  if (!button) throw new Error(`button not found: ${label}`)
  button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

// A lower-priority state remains actionable from the row's +N popover.
function clickNav(host: HTMLElement, label: string): void {
  const button = [...host.querySelectorAll<HTMLButtonElement>('.coach-nav-item')]
    .find((item) => item.firstElementChild?.textContent === label)
  if (!button) throw new Error(`nav button not found: ${label}`)
  button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

async function settle(): Promise<void> {
  // Workspace boot now includes roster-wide plan/video badge derivation in
  // addition to the selected plan, so give the nested Promise.all chain enough
  // microtask turns to settle even under the full suite's parallel load.
  for (let index = 0; index < 24; index++) await Promise.resolve()
}

async function playback(host: HTMLElement, seconds = 10) {
  const media = host.querySelector('video')!
  await act(async () => {
    Object.defineProperty(media, 'duration', { configurable: true, value: 20 })
    media.currentTime = seconds
    media.dispatchEvent(new Event('timeupdate'))
    await settle()
  })
}

describe('PlanWorkspace editor remount', () => {
  let host: HTMLDivElement
  let root: Root

  it.each(['free month', 'billing off', 'entitlement offline'] as const)('034 opens the historical plan and plays video in the existing workspace (%s)', async mode => {
    vi.mocked(planImports.getImportStatus).mockRestore()
    const billingEnforced = mode === 'free month'
    api.realEditor = true
    const existing = { ...plan('旧备注'), name:'原有周期' }
    api.getPlan.mockResolvedValue(existing)
    api.getStudentPlans.mockResolvedValue([existing])
    api.getStudentVideos.mockResolvedValue([{ ...video('v1', '深蹲'), video_locked: !billingEnforced }])
    const http = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
      if (String(url).endsWith('/entitlement')) {
        if (mode === 'entitlement offline') throw TypeError('offline')
        return Response.json({
          billingEnforced, status: billingEnforced ? 'legacy_free' : 'expired', tier: null,
          studentLimit: billingEnforced ? 50 : null, boundStudents: 1, daysLeft: billingEnforced ? 28 : 0,
          until: billingEnforced ? '2027-01-01' : null, lastTier: null,
          lastDates: { legacyFreeUntil: billingEnforced ? '2027-01-01' : null, vipUntil: null, trialUntil: null },
        })
      }
      throw Error(String(url))
    })
    await act(async () => { root.render(<VipProvider><PlanWorkspace onLogout={vi.fn()} me={me}/></VipProvider>); await settle() })
    expect(host.querySelector('.vip-pill')?.textContent).toBe(billingEnforced ? '免费 · 剩 28 天' : undefined)
    expect(host.querySelector('.vip-banner, [data-video-marker] svg, .vip-video-label')).toBeNull()
    expect(http.mock.calls.filter(([url]) => String(url).includes('/plan-imports/status'))).toHaveLength(1)
    expect(host.textContent).toContain('原有周期')
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-video-marker]')!.click(); await settle() })
    expect(api.getUploadUrl).toHaveBeenCalledWith('v1')
    expect(host.querySelector('video')).not.toBeNull()
    expect(http.mock.calls.some(([url]) => String(url).includes('/vip/orders'))).toBe(false)
  })

  it('026 reopens communication for the same video after hiding or switching to history', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('same video'))
    api.getStudentVideos.mockResolvedValue([video('v1', '深蹲')])
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    const open = async () => act(async () => { host.querySelector<HTMLButtonElement>('[data-video-marker]')!.click(); await settle() })
    await open()
    await act(async () => clickButton(host, '历史'))
    expect(host.querySelector('.communication-pane')?.hasAttribute('hidden')).toBe(true)
    await open()
    expect(host.querySelector('.communication-pane')?.hasAttribute('hidden')).toBe(false)
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="收起侧栏"]')!.click())
    await open()
    expect(host.querySelector('.communication-pane')?.hasAttribute('hidden')).toBe(false)
  })

  it('026 preserves legacy day feedback in communication without a day feedback composer', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('legacy'))
    api.getStudentFeedback.mockResolvedValue([{ id: 'old-day', student_id: 'student', coach_id: 'coach', day_date: '2026-01-06', plan_exercise_id: null, video_id: null, text: '历史整日反馈', posted_at: '2026-01-07T12:00:00Z', read_at: null }])
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    expect(host.querySelector('.editor-communication')?.textContent).toContain('历史整日反馈')
    expect(host.querySelector('.day-feedback-detail')).toBeNull()
    expect(host.querySelectorAll('.communication-composer textarea')).toHaveLength(1)
    expect(api.postCoachFeedback).not.toHaveBeenCalled()
  })

  it.each([true, false])('020 historical video outside the plan preserves the thread and exits to history (listed=%s)', async listed => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('history'))
    api.getStudentVideos.mockResolvedValue(listed ? [{ ...video('old', '旧计划深蹲', '2026-01-05'), plan_exercise_id: 'old-block-exercise' }] : [])
    let reads = 0
    api.getStudentFeedback.mockResolvedValue([{
      id: 'earlier', student_id: 'student', coach_id: 'coach', day_date: null, plan_exercise_id: null,
      video_id: 'old', posted_at: '2025-12-20T12:00:00Z', read_at: null,
      get text() { reads++; return '上次反馈' },
    }])
    const session = { date: '2025-12-20', prescribed: { sets: 1, reps: 5 }, sets: [{ set_index: 0, weight_kg: '100', reps: 5, rpe: '8', completed: true, failed: false, assumed: false, has_video: true, video_id: 'old' }] }
    api.getExerciseStats.mockResolvedValue({ recent_sessions: [session], filtered_sessions: [session], rep_prs: [], by_set_count: {} })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { host.querySelector<HTMLElement>('[data-block-week]')!.click(); await settle() })
    await act(async () => { host.querySelector<HTMLInputElement>('[data-c="reps"] input')!.focus(); await settle() })
    const before = host.querySelector('.history-breadcrumbs')!.textContent
    await act(async () => { host.querySelector<HTMLButtonElement>('.history-session .history-video button')!.click(); await settle() })
    expect(host.querySelector('[data-feedback-mode]')).not.toBeNull()
    expect(host.querySelector('[data-feedback-video="old"]')?.classList.contains('selected')).toBe(true)
    expect(host.querySelector('.communication-video-list')).not.toBeNull()
    const input = host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')!
    expect(host.querySelector('[data-feedback-id="earlier"] button:enabled')).not.toBeNull()
    reads = 0
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '追评')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(input.value).toBe('追评')
    expect(reads).toBe(0)
    expect(host.querySelector('.video-highlight')).toBeNull()
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="取消视频引用"]')!.click(); clickButton(host, '历史'); await settle() })
    expect(host.querySelector('.history-breadcrumbs')?.textContent).toBe(before)
    expect(host.querySelector('video')).toBeNull()
  })

  it('020 reads the server items envelope through the real API adapter on the first screen', async () => {
    api.realEditor = true
    const trained = plan('初始计划', 'completed')
    trained.days[0].completed_at = '2026-01-06T20:00:00Z'
    api.getStudentSetLogs.mockResolvedValue([{ id: 'log', plan_exercise_id: 'plan-exercise', logged_date: '2026-01-06', logged_at: '2026-01-06T20:00:00Z', weight_kg: '100', reps: 5, set_index: 0 }])
    api.getPlan.mockResolvedValue(trained)
    const realCoach = await vi.importActual<typeof import('../../api/coach')>('../../api/coach')
    api.getStudentFeedback.mockImplementation(realCoach.getStudentFeedback)
    // The first screen also fetches warm-ups. Each endpoint has its own one-use response.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
      if (url === '/api/warmup-templates') return new Response('[]')
      if (url !== '/api/students/student/feedback') return new Response(null, { status: 404 })
      return new Response(JSON.stringify({ items: [{
        id: 'feedback', student_id: 'student', day_date: '2026-01-06', plan_exercise_id: null, video_id: null,
        text: '第一屏反馈', posted_at: '2026-01-07T00:00:00Z', read_at: null,
      }] }))
    })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    expect(fetchSpy).toHaveBeenCalledWith('/api/warmup-templates', expect.anything())
    expect(fetchSpy).toHaveBeenCalledWith('/api/students/student/feedback', expect.anything())
    expect(host.querySelector('[data-day-feedback-marker="day"]')?.textContent).toContain('已反馈')
    expect(host.querySelector('[data-feedback-toggle]')).not.toBeNull()
  })

  it('139 从热身模板新建动作，保存后动作库显示同一条自建动作', async () => {
    api.realEditor = true
    api.realCatalog = true
    api.getPlan.mockResolvedValue(plan('计划'))
    vi.spyOn(planTemplates,'list').mockResolvedValue([])
    vi.spyOn(warmupTemplates,'list').mockResolvedValue([])
    const create = vi.spyOn(warmupTemplates,'create').mockImplementation(async (id,body) =>
      ({...body,id,created_at:'a',updated_at:'b'}))
    vi.spyOn(warmupTemplates,'usage').mockResolvedValue({days:0})
    const name = '新建肩胛激活'
    api.createCustomExercise.mockResolvedValue({...exercise,id:'new',name,exercise_type:'accessory',
      main_lift_family:null,is_competition_lift:false,movement_pattern:['warm_up'],created_by_coach_id:me.id})
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    for (const label of ['模板','热身','新建热身模板']) await act(async () => clickButton(host,label))
    const dialog = document.querySelector<HTMLElement>('.warmup-editor')!
    const input = dialog.querySelector<HTMLInputElement>('[role=combobox]')!
    await act(async () => {
      input.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,name)
      input.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await act(async () => document.querySelector<HTMLButtonElement>('.warmup-options button')!.click())
    await act(async () => clickButton(dialog,'完成'))
    expect(api.createCustomExercise).toHaveBeenCalledTimes(1)
    expect(api.createCustomExercise).toHaveBeenCalledWith({name,exerciseType:'accessory',movementPattern:'warm_up'})
    expect(create.mock.calls[0][1].content.items).toMatchObject([{exercise_id:'new'}])
    await act(async () => { clickNav(host,'动作库'); await settle() })
    expect(document.querySelector('.warmup-editor')).toBeNull()
    expect(host.querySelector('.catalog-table')?.textContent).toContain(name)
  })

  it('020 topbar preserves the open edit card and the history level through real pointer events', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('history'))
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { host.querySelector<HTMLElement>('[data-block-week]')!.click(); await settle() })
    await act(async () => { host.querySelector<HTMLInputElement>('[data-c="reps"] input')!.focus(); await settle() })
    const before = host.querySelector('.history-breadcrumbs')!.textContent
    const toggle = host.querySelector<HTMLButtonElement>('[data-feedback-toggle]')!
    const toggleWithPointer = async () => act(async () => {
      toggle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      toggle.click(); await settle()
    })
    await toggleWithPointer()
    expect(host.querySelector('.daygrid')).not.toBeNull()
    await toggleWithPointer()
    expect(host.querySelector('.history-breadcrumbs')?.textContent).toBe(before)
  })

  it.each([0, 1])('020 topbar feedback opens and closes even with a collapsed rail, pending count %s', async count => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('初始计划'))
    api.getStudentVideos.mockResolvedValue(count ? [video('v1', '深蹲')] : [])
    localStorage.setItem('meetpr.plan-editor.rail-mode', 'collapsed')
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    const toggle = host.querySelector<HTMLButtonElement>('[data-feedback-toggle]')
    expect(toggle).not.toBeNull()
    expect(toggle?.getAttribute('aria-pressed')).toBe('false')
    expect(toggle?.querySelector('[data-feedback-count]')?.textContent ?? null).toBe(count ? '1' : null)
    expect(host.querySelector('.show-actuals')).toBeNull()
    await act(async () => { toggle!.click(); await settle() })
    expect(host.querySelector('[data-feedback-mode]')).not.toBeNull()
    expect(toggle?.getAttribute('aria-pressed')).toBe('true')
    expect(!!host.querySelector('video')).toBe(!!count)
    await act(async () => { toggle!.click(); await settle() })
    expect(host.querySelector('[data-feedback-mode]')).toBeNull()
    expect(host.querySelector('video')).toBeNull()
  })

  it('opens communication from an unread avatar even for the current student on the History tab', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('沟通切换'))
    api.getStudentVideos.mockResolvedValue([video('new-clip', '深蹲')])
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    const rail = host.querySelector<HTMLElement>('[data-block-history]')!
    await act(async () => clickButton(rail, '历史'))
    expect(rail.querySelector('.communication-pane')?.hasAttribute('hidden')).toBe(true)
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.student-rail-compact button')!.click()
      await settle()
    })
    expect(rail.querySelector('.communication-pane')?.hasAttribute('hidden')).toBe(false)
    expect(host.querySelector('.student-rail-compact .rail-unread-mark')?.textContent).toBe('1')
  })

  it('013 legacy messages address keeps its athlete and lands in the plan editor', async () => {
    window.history.replaceState(null, '', '?view=messages&studentId=second')
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student', display_name: '学员', status: 'active', evaluation: null },
      { id: 'second', display_name: '乙', status: 'active', evaluation: null },
    ])
    const target = { ...plan('乙计划'), trainee_id: 'second' }
    api.getStudentPlans.mockResolvedValue([target])
    api.getPlan.mockResolvedValue(target)
    try {
      await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
      expect(host.querySelector('[data-testid="current-student"]')?.textContent).toBe('second')
      expect(api.markPlanViewed).not.toHaveBeenCalled()
      expect(host.querySelector('.coach-nav-item.active')?.textContent).toContain('计划工作台')
    } finally { window.history.replaceState(null, '', '/') }
  })

  it('013 retries failed video loads, expands a collapsed rail temporarily, and keeps confirmed viewed state through stale refreshes', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('safe'))
    api.getStudentVideos.mockRejectedValueOnce(new Error('offline'))
    await act(async () => { root.render(<PlanWorkspace onLogout={() => {}} me={me} />); await settle() })
    expect(host.querySelector('[data-video-marker]')).toBeNull()
    expect(host.querySelector('[data-block-week]')).not.toBeNull()
    api.getStudentVideos.mockResolvedValue([video('v1', '深蹲')])
    await act(async () => { host.querySelector<HTMLButtonElement>('.communication-pane [role=alert] button')!.click(); await settle() })
    expect(host.querySelector('[data-video-marker]')).not.toBeNull()
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="收起侧栏"]')!.click())
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-video-marker]')!.click(); await settle() })
    expect(host.querySelector('[data-block-history]')?.classList.contains('collapsed')).toBe(false)
    expect(api.markVideoViewed).not.toHaveBeenCalled()
    await playback(host)
    const reply = host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(reply, '反馈')
      reply.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { reply.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true })); await settle() })
    expect(host.querySelector('[data-video-marker]')?.classList.contains('viewed')).toBe(true)
    expect(host.querySelector('[data-feedback-video="v1"]')?.classList.contains('viewed')).toBe(true)
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="取消视频引用"]')!.click(); clickButton(host, '历史'); await settle() })
    expect(host.querySelector('[data-block-history]')?.classList.contains('collapsed')).toBe(false)
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-video-marker]')!.click(); await settle() })
    expect(api.markVideoViewed).toHaveBeenCalledTimes(1)
    expect(api.reconcilePlan).not.toHaveBeenCalled()
  })

  it('keeps feedback history out of unrelated roster updates and draft keystrokes', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('沟通'))
    api.listConversations.mockResolvedValue([chatConversation(0)])
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student', display_name: '甲', status: 'active' },
      { id: 'other', display_name: '乙', status: 'active' },
    ])
    let finishRoster!: (items: StudentVideo[]) => void
    const background = new Promise<StudentVideo[]>(resolve => { finishRoster = resolve })
    api.getStudentVideos.mockImplementation(async id => id === 'other' ? background : [video('v1', '深蹲')])
    // Count reads at the API boundary instead of asserting wall time on CI.
    let reads = 0
    api.getStudentFeedback.mockResolvedValue(Array.from({ length: 50 }, (_, i) => ({
      id: 'f' + i, student_id: 'student', coach_id: 'coach', day_date: null,
      plan_exercise_id: 'plan-exercise', video_id: 'v1', posted_at: '2026-01-07T12:00:00Z', read_at: null,
      get text() { reads++; return '历史反馈' + i },
    })))
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    const last = host.querySelector('[data-feedback-id="f49"]')!
    expect(last.textContent).toContain('历史反馈49')
    expect(api.getStudentVideos).toHaveBeenCalledWith('other')
    reads = 0
    await act(async () => { finishRoster([video('v2', '硬拉')]); await settle() })
    expect.soft(reads).toBe(0)
    reads = 0
    const input = host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '草稿')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(input.value).toBe('草稿')
    expect.soft(reads).toBe(0)
    await act(async () => { last.querySelector('button')!.click(); await settle() })
    expect(host.querySelector('.communication-reply')?.textContent).toContain('深蹲')
  })

  it('048 keeps the draft and video reference when dropped below the player, then focuses the composer', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('布局'))
    api.getStudentVideos.mockResolvedValue([video('v1', '深蹲')])
    const measure = HTMLElement.prototype.getBoundingClientRect
    const geometry = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('.history-player')) return new DOMRect(350, 80, 290, 520)
      if (this.matches('.unified-rail')) return new DOMRect(650, 72, 370, 680)
      if (this.matches('.chat-main-panel')) return new DOMRect(650, 300, 370, 452)
      if (this.matches('.reply-box-frame')) return new DOMRect(650, 600, 370, 152)
      return measure.call(this)
    })
    try {
      await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
      await act(async () => { host.querySelector<HTMLButtonElement>('[data-video-marker]')!.click(); await settle() })
      const reply = host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')!
      const reference = host.querySelector('.communication-reply')!.textContent
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(reply, '这组还想补一句')
        reply.dispatchEvent(new Event('input', { bubbles: true }))
      })
      const grip = host.querySelector<HTMLElement>('.reply-box-grip')
      expect(grip).toBeTruthy()
      grip!.setPointerCapture = vi.fn()
      const point = (type: string, x: number, y: number) => act(() => {
        grip!.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
      })
      // Gesture feedback must stay local. An inherited cursor on <html> invalidates every row.
      const rootClass = document.documentElement.className
      const rootStyle = document.documentElement.style.cssText
      point('pointerdown', 820, 608)
      expect.soft(document.documentElement.style.cssText).toBe(rootStyle)
      expect.soft(document.documentElement.className).toBe(rootClass)
      point('pointermove', 480, 599)
      await act(async () => { await new Promise<void>(done => requestAnimationFrame(() => done())) })
      expect(grip!.setPointerCapture).toHaveBeenCalledOnce()
      expect(host.textContent).toContain('放到视频下方')
      expect(host.querySelector('.reply-box-grip')).toBe(grip)
      expect(localStorage.getItem('mpw.reply-box-layout')).toBeNull()
      point('pointerup', 480, 599)
      expect(host.querySelector('[data-dock="video-below"] textarea')).toBe(reply)
      const docked = host.querySelector<HTMLElement>('[data-dock="video-below"]')!
      expect(docked.style.left).toBe('242px')
      expect(docked.style.width).toBe('400px')
      expect(reply.value).toBe('这组还想补一句')
      expect(host.querySelector('.communication-reply')?.textContent).toBe(reference)
      expect(document.activeElement).toBe(reply)
      const saved = localStorage.getItem('mpw.reply-box-layout')!
      expect(JSON.parse(saved).dock).toBe('video-below')
      await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="关闭播放"]')!.click(); await settle() })
      expect(host.querySelector('[data-dock="rail-bottom"] textarea')).toBe(reply)
      expect(localStorage.getItem('mpw.reply-box-layout')).toBe(saved)
      await act(async () => { host.querySelector<HTMLButtonElement>('[data-video-marker]')!.click(); await settle() })
      expect(host.querySelector('[data-dock="video-below"] textarea')).toBe(reply)
    } finally { geometry.mockRestore() }
  })

  it('013 repair 1 keeps the player and unsent reply when marking viewed succeeds without a list reload', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('reply survives'))
    api.getStudentVideos.mockResolvedValue([video('v1', '深蹲')])
    await act(async () => { root.render(<PlanWorkspace onLogout={() => {}} me={me} />); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-video-marker]')!.click(); await settle() })
    const reply = host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(reply, '尚未发送的反馈')
      reply.dispatchEvent(new Event('input', { bubbles: true }))
    })
    api.getStudentVideos.mockRejectedValue(new Error('list unavailable'))
    await playback(host)
    expect(host.querySelector('video')).not.toBeNull()
    expect(host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')?.value).toBe('尚未发送的反馈')
    expect(host.querySelector('[data-video-marker]')?.classList.contains('viewed')).toBe(true)
    expect(host.querySelector('[data-feedback-video="v1"]')?.classList.contains('viewed')).toBe(true)
  })

  it('020 historical play enters feedback, waits until halfway and updates the brick once', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('history'))
    api.getStudentVideos.mockResolvedValue([video('v1', '深蹲')])
    const session = { date: '2026-01-05', prescribed: { sets: 1, reps: 5 }, sets: [{ set_index: 0, weight_kg: '100', reps: 5, rpe: '8', completed: true, failed: false, assumed: false, has_video: true, video_id: 'v1' }] }
    api.getExerciseStats.mockResolvedValue({ recent_sessions: [session], filtered_sessions: [session], rep_prs: [], by_set_count: {} })
    await act(async () => { root.render(<PlanWorkspace onLogout={() => {}} me={me} />); await settle() })
    await act(async () => { host.querySelector<HTMLElement>('[data-block-week]')!.click(); await settle() })
    await act(async () => { host.querySelector<HTMLInputElement>('[data-c="reps"] input')!.focus(); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('.history-session .history-video button')!.click(); await settle() })
    expect(host.querySelector('[data-feedback-mode]')).not.toBeNull()
    expect(host.querySelector('.communication-composer textarea')).not.toBeNull()
    expect(api.markVideoViewed).not.toHaveBeenCalled()
    await playback(host, 9.99)
    expect(api.markVideoViewed).not.toHaveBeenCalled()
    await playback(host)
    await playback(host, 15)
    expect(api.markVideoViewed).toHaveBeenCalledTimes(1)
    expect(api.markVideoViewed).toHaveBeenCalledWith('v1')
    expect(host.querySelector('[data-video-marker]')?.classList.contains('viewed')).toBe(true)
  })

  it('013 keeps feedback across plans, resets it across students, and preserves queue focus after opening', async () => {
    api.realEditor = true
    const first = { ...plan('first'), name: 'First plan' }
    const second = { ...plan('second'), id: 'second', name: 'Second plan', days: [] }
    const other = { ...plan('other'), id: 'other', name: 'Other plan', trainee_id: 'other-student', days: [] }
    api.refreshCoachStudents.mockResolvedValue([{ id: 'student', display_name: '甲', status: 'active', evaluation: null }, { id: 'other-student', display_name: '乙', status: 'active', evaluation: null }])
    api.getStudentPlans.mockImplementation((id: string) => Promise.resolve(id === 'student' ? [first, second] : [other]))
    api.getPlan.mockImplementation((id: string) => Promise.resolve(id === 'second' ? second : id === 'other' ? other : first))
    api.getStudentVideos.mockResolvedValue([video('v1', '深蹲'), video('v2', '深蹲'), video('v3', '深蹲')])
    await act(async () => { root.render(<PlanWorkspace onLogout={() => {}} me={me} />); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-feedback-video="v1"]')!.click(); await settle() })
    expect(api.markVideoViewed).not.toHaveBeenCalled()
    await playback(host)
    const item = host.querySelector<HTMLElement>('[data-feedback-video="v2"]')!
    await act(async () => { item.focus(); item.click(); await settle() })
    expect(host.querySelector('[data-block-history]')?.contains(document.activeElement)).toBe(true)
    expect(api.markVideoViewed).toHaveBeenCalledTimes(1)
    await playback(host)
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); await settle() })
    expect(api.markVideoViewed).toHaveBeenCalledTimes(2)
    await playback(host)
    expect(api.markVideoViewed.mock.calls.map(call => call[0])).toEqual(['v1', 'v2', 'v3'])
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); await settle() })
    expect(host.querySelector('video')).not.toBeNull()
    const switchPlan = async (name: string) => {
      await act(async () => host.querySelector<HTMLElement>('[data-plan-menu-trigger]')!.click())
      await act(async () => { clickButton(document.body, name); await settle() })
    }
    await switchPlan('Second plan')
    expect(host.querySelector('[data-feedback-mode]')).not.toBeNull()
    expect(host.querySelector('.feedback-head input')).toBeNull()
    expect(host.querySelector('.communication-video-list')).not.toBeNull()
    expect(host.querySelector('[data-feedback-video="v1"]')?.textContent).not.toContain('W1')
    await act(async () => host.querySelector('aside.student-rail')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    const switchStudent = async (name: string) => {
      await act(async () => {
        const button = [...host.querySelectorAll<HTMLButtonElement>('.student-rail-row')].find(el => el.querySelector('b')?.textContent === name)!
        button.click(); await settle()
      })
    }
    await switchStudent('乙')
    expect(host.querySelector('[data-feedback-mode]')).toBeNull()
    expect(host.querySelector('.history-breadcrumbs')).toBeNull()
    await switchStudent('甲')
    expect(host.querySelector('[data-feedback-mode]')).toBeNull()
  })

  it('026 player positions include viewed clips and stop at the end of the queue', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('positions'))
    api.getStudentVideos.mockResolvedValue([
      { ...video('seen', '深蹲', '2026-01-05'), set_index: 0 },
      { ...video('v1', '深蹲'), set_index: 1 },
      { ...video('v2', '深蹲'), set_index: 2 },
    ])
    await act(async () => { root.render(<PlanWorkspace onLogout={() => {}} me={me} />); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-feedback-video="v1"]')!.click(); await settle() })
    const position = () => host.querySelector('.history-player > header > small')?.textContent
    expect(position()).toBe('2 / 3')
    await playback(host)
    expect(position()).toBe('2 / 3')
    expect(host.querySelector('[data-feedback-video="v1"]')?.textContent).toContain('已看')
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="下一条视频"]')!.click(); await settle() })
    expect(position()).toBe('3 / 3')
    expect(host.querySelector<HTMLButtonElement>('[aria-label="下一条视频"]')!.disabled).toBe(true)
  })

  describe('026 cross-day video navigation', () => {
    beforeAll(() => {
      vi.stubEnv('TZ', 'Asia/Shanghai')
      return () => vi.unstubAllEnvs()
    })

    const click = async (selector: string) => act(async () => {
      host.querySelector<HTMLButtonElement>(selector)!.click()
      await settle()
    })
    const press = async (key: 'ArrowRight' | 'ArrowLeft') => act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await settle()
    })
    const playing = () => host.querySelector('video')?.src
    const date = () => host.querySelector('.video-date-pager b')?.textContent
    const clips = () => [...host.querySelectorAll<HTMLElement>('.communication-video-list [data-feedback-video]')].map(el => el.dataset.feedbackVideo)
    const position = () => host.querySelector('.history-player > header > small')?.textContent
    const highlightedDay = () => host.querySelector('.video-highlight')?.closest('[data-block-day-id]')?.getAttribute('data-block-day-id')
    const videos = [
      { ...video('a1', '深蹲'), set_index: 0, logged_at: '2026-01-05T09:00:00Z' },
      { ...video('a2', '深蹲'), set_index: 1, logged_at: '2026-01-05T08:00:00Z' },
      { ...video('b1', '深蹲'), plan_exercise_id: 'row-2', set_index: 0, logged_at: '2026-01-07T09:00:00Z' },
      { ...video('b2', '深蹲'), plan_exercise_id: 'row-2', set_index: 1, logged_at: '2026-01-07T08:00:00Z' },
    ]
    const openFirst = async (entries: StudentVideo[] = videos) => {
      api.realEditor = true
      const loaded = plan('two training days')
      const day = loaded.days[0]
      const row = day.exercises[0]
      loaded.days.push({
        ...day, id: 'day-2', day_of_week: 3, sort_order: 1,
        exercises: [{ ...row, id: 'row-2', plan_day_id: 'day-2',
          sets: [{ ...row.sets[0], id: 'set-2', plan_exercise_id: 'row-2' }] }],
      })
      api.getPlan.mockResolvedValue(loaded)
      api.getStudentVideos.mockResolvedValue(entries)
      api.getUploadUrl.mockImplementation(async id => ({ url: `https://example.test/${id}`, expires_in: 60 }))
      await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
      await click('[data-block-day-id="day"] [data-video-marker]')
      expect(playing()).toBe('https://example.test/a1')
    }

    it('keeps the player, date, list and plan highlight in sync across days with arrow keys', async () => {
      await openFirst()
      await press('ArrowRight')
      expect(playing()).toBe('https://example.test/a2')
      await playback(host)
      await press('ArrowRight')
      expect(playing()).toBe('https://example.test/b1')
      expect(date()).toContain('1月7日')
      expect(clips()).toEqual(['b1', 'b2'])
      expect(position()).toBe('1 / 2')
      expect(highlightedDay()).toBe('day-2')
      await press('ArrowLeft')
      expect(playing()).toBe('https://example.test/a2')
      expect(date()).toContain('1月5日')
      expect(clips()).toEqual(['a1', 'a2'])
      expect(position()).toBe('2 / 2')
      expect(highlightedDay()).toBe('day')
    })

    it('switches to the next training day at 06:57 in Shanghai even on the same UTC date', async () => {
      await openFirst([
        { ...videos[0], logged_at: '2026-12-21T10:44:00Z' },
        { ...videos[1], logged_at: '2026-12-21T10:52:00Z' },
        { ...videos[2], logged_at: '2026-12-21T22:57:00Z' },
      ])
      await press('ArrowRight')
      expect(playing()).toBe('https://example.test/a2')
      await press('ArrowRight')
      expect(playing()).toBe('https://example.test/b1')
      expect(date()).toContain('12月22日')
      expect(clips()).toEqual(['b1'])
      expect(position()).toBe('1 / 1')
      expect(highlightedDay()).toBe('day-2')
    })

    it('crosses days with the player buttons and stops only at the queue ends', async () => {
      await openFirst()
      const previous = '[aria-label="上一条视频"]'
      const next = '[aria-label="下一条视频"]'
      expect(host.querySelector<HTMLButtonElement>(previous)!.disabled).toBe(true)
      await click(next)
      await click(next)
      expect(playing()).toBe('https://example.test/b1')
      await click(previous)
      expect(playing()).toBe('https://example.test/a2')
      await click(next)
      await click(next)
      expect(playing()).toBe('https://example.test/b2')
      expect(host.querySelector<HTMLButtonElement>(next)!.disabled).toBe(true)
      await press('ArrowRight')
      expect(playing()).toBe('https://example.test/b2')
    })

    it('plays an out-of-plan video between training days in date order', async () => {
      await openFirst([...videos, { ...video('extra', '卧推'), plan_exercise_id: null, logged_at: '2026-01-06T19:59:00Z' }])
      await press('ArrowRight')
      await press('ArrowRight')
      expect(playing()).toBe('https://example.test/extra')
      expect(date()).toContain('1月6日')
      expect(host.querySelector('.history-player > header > b')?.textContent).toContain('01/06')
      await press('ArrowRight')
      expect(playing()).toBe('https://example.test/b1')
      await press('ArrowLeft')
      expect(playing()).toBe('https://example.test/extra')
    })
  })

  it('013 always shows actuals, leaves unlogged prescriptions in their normal color, keeps student additions read-only and copies prescriptions', async () => {
    api.realEditor = true
    const loaded = plan('prescribed')
    loaded.days[0].exercises[0].has_logs = true
    loaded.days[0].exercises.push({ ...loaded.days[0].exercises[0], id: 'future', has_logs: false })
    api.getPlan.mockResolvedValue(loaded)
    api.getStudentSetLogs.mockResolvedValue([
      { id: 'set-log', student_id: 'student', plan_exercise_id: 'plan-exercise', plan_day_id: 'day', exercise_id: 'exercise', set_index: 0, weight_kg: '123', reps: 3, rpe: '8.5', coach_rpe: null, completed: true, failed: false, assumed: false, adhoc: false, logged_at: '2026-01-05', logged_date: '2026-01-05' },
      { id: 'extra', student_id: 'student', plan_exercise_id: 'plan-exercise', plan_day_id: 'day', exercise_id: 'exercise', set_index: 1, weight_kg: '125', reps: 2, rpe: null, coach_rpe: null, completed: false, failed: true, assumed: false, adhoc: false, logged_at: '2026-01-05', logged_date: '2026-01-05' },
      { id: 'added', student_id: 'student', plan_exercise_id: null, plan_day_id: 'day', exercise_id: 'curl', set_index: 0, weight_kg: '20', reps: 12, rpe: '7', coach_rpe: null, completed: true, failed: false, assumed: false, adhoc: true, logged_at: '2026-01-05', logged_date: '2026-01-05' },
    ])
    api.getStudentVideos.mockResolvedValue([{ ...video('added-video', '弯举'), plan_exercise_id: null, set_log_id: 'added' }])
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    await act(async () => { root.render(<PlanWorkspace onLogout={() => {}} me={me} />); await settle() })
    const toggle = host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="显示实际"]')!
    expect(toggle).toBeNull()
    const actual = host.querySelector<HTMLElement>('[data-rowid="plan-exercise"]')!
    expect(actual.textContent).toContain('2×3/2 @8.5/— · 123/125')
    expect(actual.title).toContain('处方 1×5 · 100')
    expect(host.querySelector('[data-rowid="future"]')?.classList.contains('prescribed-muted')).toBe(false)
    const added = host.querySelector<HTMLElement>('.block-brick[data-student-added="curl"]')!
    expect(added.textContent).toContain('1×12 @7 · 20')
    expect(added.hasAttribute('data-rowid')).toBe(false)
    expect(added.hasAttribute('tabindex')).toBe(false)
    expect(added.querySelector('[data-video-marker]')).not.toBeNull()
    expect(host.querySelector('.block-date [data-video-marker]')).toBeNull()
    await act(async () => actual.click())
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', metaKey: true, bubbles: true })); await settle() })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0][0]).toContain('100')
    expect(writeText.mock.calls[0][0]).not.toContain('123')
    await act(async () => host.querySelector<HTMLElement>('[data-block-week]')!.click())
    expect(host.querySelector('[data-actuals="combined"]')?.textContent).toContain('123×3@8.5')
    expect(api.reconcilePlan).not.toHaveBeenCalled()
  })

  it('013 opens feedback from a brick, marks viewed only at halfway with retry, and Escape leaves reply then player then feedback then edit card', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('keep this note'))
    api.getStudentVideos.mockResolvedValue([video('v1', '深蹲'), video('v2', '深蹲')])
    await act(async () => { root.render(<PlanWorkspace onLogout={() => {}} me={me} />); await settle() })
    const marker = host.querySelector<HTMLButtonElement>('[data-video-marker]')
    expect(marker).not.toBeNull()
    await act(async () => { host.querySelector<HTMLElement>('[data-block-week]')!.click(); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-video-marker]')!.click(); await settle() })
    expect(host.querySelector('[data-feedback-mode]')).not.toBeNull()
    expect(host.querySelector('[role="dialog"][aria-label="训练视频"]')).not.toBeNull()
    expect(host.querySelector('.daygrid')).not.toBeNull()
    expect(api.markVideoViewed).not.toHaveBeenCalled()
    expect(host.querySelector('[data-feedback-video="v1"]')).not.toBeNull()
    await playback(host, 9.99)
    expect(api.markVideoViewed).not.toHaveBeenCalled()
    api.markVideoViewed.mockRejectedValueOnce(new Error('offline'))
    await playback(host)
    expect(api.markVideoViewed).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-feedback-video="v1"]')).not.toBeNull()
    await playback(host)
    await playback(host, 15)
    expect(api.markVideoViewed).toHaveBeenCalledTimes(2)
    expect(api.markVideoViewed).toHaveBeenCalledWith('v1')
    expect(host.querySelector('[data-video-marker]')?.textContent).toContain('1')
    expect(host.querySelector('[data-feedback-video="v1"]')?.classList.contains('viewed')).toBe(true)
    await act(async () => { host.querySelector<HTMLElement>('[data-feedback-mode]')!.focus(); document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', key: '1', altKey: true, bubbles: true, cancelable: true })); await settle() })
    // Quick replies are off in the feedback rail for now (David, 2026-10-19): ⌥1 writes nothing.
    expect(host.querySelector('.feedback-quick-replies')).toBeNull()
    expect(host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')?.value).toBe('')
    const reply = host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')!
    await act(async () => reply.focus())
    const escape = async () => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle() })
    await escape()
    expect(document.activeElement).not.toBe(reply)
    expect(host.querySelector('video')).not.toBeNull()
    await act(async () => host.querySelector<HTMLElement>('[data-video-marker]')!.focus())
    await escape()
    expect(host.querySelector('video')).toBeNull()
    expect(host.querySelector('[data-feedback-mode]')).not.toBeNull()
    await escape()
    expect(host.querySelector('[data-feedback-mode]')).toBeNull()
    expect(host.querySelector('.daygrid')).not.toBeNull()
    await escape()
    expect(host.querySelector('.daygrid')).toBeNull()
  })

  beforeEach(() => {
    sessionStorage.clear()
    // The existing editor scenarios open the workbench explicitly.
    history.replaceState(null, '', '/coach?view=editor')
    vi.spyOn(planImports, 'getImportStatus').mockResolvedValue({ enabled: false, daily_limit: 3, remaining_today: 0 })
    vi.spyOn(batchApi, 'listItems').mockResolvedValue([])
    api.getPendingRevision.mockResolvedValue(null)
    api.putPendingRevision.mockImplementation(async (id, mirror) => ({ plan_id: id, version: 1, content_hash: mirror.contentHash, saved_at: new Date().toISOString() }))
    api.deletePendingRevision.mockResolvedValue(undefined)
    api.realEditor = false
    api.realCatalog = false
    api.getStudentSetLogs.mockResolvedValue([])
    api.markVideoViewed.mockResolvedValue(undefined)
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const stored = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => { stored.set(key, value) },
        removeItem: (key: string) => { stored.delete(key) },
        clear: () => stored.clear(),
        key: (index: number) => [...stored.keys()][index] ?? null,
        get length() { return stored.size },
      } satisfies Storage,
    })
    api.meRequest.mockResolvedValue({ user: { email: 'coach@example.test', role: 'coach' } })
    api.publicInvite.mockResolvedValue({ valid: true, coach_display_name: '教练' })
    api.rejectBindRequest.mockResolvedValue(undefined)
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '2026-10-22T09:00:00Z', plan_ending: [], training: [] })
    api.getAlertStates.mockResolvedValue({ states: [] })
    api.postAlertStates.mockResolvedValue(undefined)
    api.markPlanViewed.mockResolvedValue(undefined)
    api.listExercises.mockResolvedValue([exercise])
    api.getExerciseUsageStats.mockResolvedValue([])
    api.refreshCoachStudents.mockResolvedValue([{ id: 'student', display_name: '学员', status: 'active', evaluation: null }])
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: null, plans: [] })
    api.getStudentPlans.mockResolvedValue([plan('加载时快照')])
    api.getStudentOnboarding.mockResolvedValue(null)
    api.publishPlan.mockResolvedValue(plan('发布完成'))
    api.getBindRequests.mockResolvedValue([])
    api.getStudentFeedback.mockResolvedValue([])
    api.getStudentVideos.mockResolvedValue([])
    api.getExerciseStatsOverview.mockResolvedValue({
      exercises: [],
      one_rm: { squat: null, bench: null, deadlift: null },
      last_trained_at: null,
      recent_4w: { trained_days: 0, total_planned_days: 0, completion_rate: 0 },
    })
    api.acceptBindRequest.mockResolvedValue({})
    api.getInviteCodes.mockResolvedValue([])
    api.getExerciseStats.mockResolvedValue({
      rep_prs: [],
      recent_sessions: [],
      by_set_count: {},
      e1rm: null,
      one_rm_reference: null,
    })
    api.listConversations.mockResolvedValue([])
    api.getMessages.mockResolvedValue({ messages: [chatMessage], meta: { other_last_read: null, has_more: false } })
    api.markConversationRead.mockResolvedValue({ my_last_read: { message_id: 'chat-message', seq: 1 }, unread_count: 0 })
    api.getUploadUrl.mockResolvedValue({ url: 'https://example.test/video', expires_in: 60 })
    api.postCoachFeedback.mockResolvedValue({})
    api.getVideoMarkers.mockResolvedValue([])
    api.createVideoMarker.mockResolvedValue({})
    api.deleteVideoMarker.mockResolvedValue(undefined)
    api.reconcilePlan.mockImplementation(async (_id: string, weeks: Week[]) => ({
      changedDays: 1,
      degradedRows: 0,
      skippedRows: 0,
      weeks,
    }))
    api.reconcileImportedPlan.mockImplementation(async (_id: string, weeks: Week[]) => ({
      changedDays: 1,
      degradedRows: 0,
      skippedRows: 0,
      weeks,
    }))
    api.resizeServerPlanWeeks.mockResolvedValue(undefined)
    api.guardLeave.mockResolvedValue(true)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    history.replaceState(null, '', '/')
    vi.useRealTimers()
    setLocale(undefined)
    vi.clearAllMocks()
    vi.restoreAllMocks()
  })

  describe('064 workspace landing', () => {
    beforeEach(() => {
      history.replaceState(null, '', '/coach')
      api.getStudentPlans.mockResolvedValue([])
    })
    const first = { id: 'student', display_name: '甲', status: 'active', evaluation: null }
    const second = { ...first, id: 'second', display_name: '乙' }
    const currentView = () => host.querySelector('.coach-nav-item[aria-current=page]')?.firstElementChild?.textContent
    const currentStudent = () => host.querySelector('[data-testid="current-student"]')?.textContent
    const onLogout = vi.fn()
    const mount = async (tourPending = false, coach = me) => {
      await act(async () => root.render(<PlanWorkspace me={coach} tourPending={tourPending} onLogout={onLogout} />))
    }
    const navigate = async (label: string) => {
      await act(async () => clickNav(host, label))
      expect(currentView()).toBe(label)
    }
    const refresh = async (coach = me) => {
      act(() => root.unmount())
      root = createRoot(host)
      await mount(false, coach)
    }
    const selectSecond = async () => {
      api.refreshCoachStudents.mockResolvedValue([first, second])
      await mount()
      await navigate('计划工作台')
      expect(currentStudent()).toBe(first.id)
      await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="switch-second"]')!.click())
      expect(currentStudent()).toBe(second.id)
    }

    it('waits for the roster and opens overview without mounting the editor', async () => {
      let resolve!: (rows: typeof first[]) => void
      api.refreshCoachStudents.mockReturnValueOnce(new Promise(done => { resolve = done }))
      await mount()
      expect(host.textContent).toBe('加载中…')
      expect(host.querySelector('.coach-shell')).toBeNull()
      await act(async () => resolve([first]))
      expect(currentView()).toBe('总览')
      expect(api.captureEditorProps).not.toHaveBeenCalled()
    })

    it('opens overview for a pending request without students', async () => {
      api.refreshCoachStudents.mockResolvedValue([])
      api.getBindRequests.mockResolvedValue([bindRequest])
      await mount()
      expect(currentView()).toBe('总览')
      expect(host.querySelector('.request-list')?.textContent).toContain('新学员')
    })

    it.each(['empty', 'ended only'])('keeps the sample plan without active students or requests (%s)', async roster => {
      api.refreshCoachStudents.mockResolvedValue(roster === 'empty' ? [] : [{ ...first, bond_status: 'ended' }])
      await mount()
      expect(currentView()).toBe('计划工作台')
      expect(host.querySelector('.workspace-preview [inert]')).not.toBeNull()
      expect(api.captureEditorProps.mock.lastCall?.[0]).toMatchObject({ readOnly: true, samplePreview: true })
    })

    it('starts the first tour on overview before showing any sample plan', async () => {
      api.refreshCoachStudents.mockResolvedValue([])
      await mount(true)
      expect(currentView()).toBe('总览')
      expect(host.querySelector('[aria-label="首次引导"] h3')?.textContent).toBe('总览')
      expect(api.captureEditorProps).not.toHaveBeenCalled()
    })

    it.each(['总览', '动作库', '追踪'])('restores %s on refresh', async label => {
      // A coach without students normally enters the sample, so even overview must be restored.
      if (label === '总览') api.refreshCoachStudents.mockResolvedValue([])
      await mount()
      await navigate(label)
      await refresh()
      expect(currentView()).toBe(label)
    })

    it('restores the second student in the editor on refresh', async () => {
      await selectSecond()
      await refresh()
      expect(currentView()).toBe('计划工作台')
      expect(currentStudent()).toBe(second.id)
    })

    it.each(['ended', 'missing'])('falls back to overview when the selected student is %s', async status => {
      await selectSecond()
      api.refreshCoachStudents.mockResolvedValue(status === 'ended' ? [first, { ...second, bond_status: 'ended' }] : [first])
      await refresh()
      expect(currentView()).toBe('总览')
      await navigate('计划工作台')
      expect(currentStudent()).toBe(first.id)
    })

    it('forgets the restored editor on logout and opens overview at the next login', async () => {
      await selectSecond()
      await refresh()
      expect(currentStudent()).toBe(second.id)
      await act(async () => host.querySelector<HTMLButtonElement>('.coach-avatar')!.click())
      await act(async () => clickButton(host, '退出'))
      expect(onLogout).toHaveBeenCalledOnce()
      await refresh()
      expect(currentView()).toBe('总览')
    })

    it('keeps page history separate for each coach in the same tab', async () => {
      await mount()
      await navigate('动作库')
      await refresh({ ...me, id: 'another' })
      expect(currentView()).toBe('总览')
      await refresh()
      expect(currentView()).toBe('动作库')
    })

    it('starts a fresh login on overview even if a previous session ended elsewhere', async () => {
      localStorage.setItem('mpw.sessionId', 'old')
      await mount()
      await navigate('动作库')
      localStorage.setItem('mpw.sessionId', 'new')
      await refresh()
      expect(currentView()).toBe('总览')
    })

    it('opens the copied catalog address on overview in a new tab', async () => {
      await mount()
      await navigate('动作库')
      expect(location.pathname + location.search + location.hash).toBe('/coach')
      await refresh()
      expect(currentView()).toBe('动作库')
      sessionStorage.clear()
      await refresh()
      expect(currentView()).toBe('总览')
    })

    it('allows navigation, refresh and logout when tab storage throws', async () => {
      const blocked = () => { throw new DOMException('Storage blocked', 'SecurityError') }
      vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
      onTestFinished(() => { vi.unstubAllGlobals() })
      await mount()
      expect(currentView()).toBe('总览')
      await navigate('动作库')
      await refresh()
      expect(currentView()).toBe('总览')
      await act(async () => host.querySelector<HTMLButtonElement>('.coach-avatar')!.click())
      await act(async () => clickButton(host, '退出'))
      expect(onLogout).toHaveBeenCalledOnce()
    })

    it('drops stale page data if a later storage write fails', async () => {
      await mount()
      await navigate('动作库')
      const write = vi.spyOn(Object.getPrototypeOf(sessionStorage), 'setItem').mockImplementation(() => {
        throw new DOMException('No space', 'QuotaExceededError')
      })
      await navigate('追踪')
      write.mockRestore()
      await refresh()
      expect(currentView()).toBe('总览')
    })

    it.each(['empty', 'ended only'])('restores a sample opened with pending requests (%s)', async roster => {
      api.refreshCoachStudents.mockResolvedValue(roster === 'empty' ? [] : [{ ...first, bond_status: 'ended' }])
      api.getBindRequests.mockResolvedValue([bindRequest])
      await mount()
      expect(currentView()).toBe('总览')
      await navigate('计划工作台')
      await refresh()
      expect(currentView()).toBe('计划工作台')
      expect(host.querySelector('.workspace-preview [inert]')).not.toBeNull()
    })

    const rememberTemplate = (studentId: string) => {
      sessionStorage.setItem('meetpr.template-editor.coach', JSON.stringify({ studentId, templateId: 't' }))
    }

    it('resumes a template before the remembered workspace page', async () => {
      await selectSecond()
      rememberTemplate(first.id)
      vi.spyOn(planTemplates, 'get').mockResolvedValue({
        id: 't', name: '模板 A', weeks_count: 1, created_at: '', updated_at: '', content: { weeks: [{ days: [] }] },
      })
      await refresh()
      expect(host.querySelector<HTMLInputElement>('.template-page input')?.value).toBe('模板 A')
      expect(host.querySelector('.template-page header button')?.textContent).toContain('甲')
    })

    it('keeps the selected student when the template student has disappeared', async () => {
      await selectSecond()
      rememberTemplate('gone')
      await refresh()
      expect(currentStudent()).toBe(second.id)
    })

    it('keeps the selected student when a stale template returns 404', async () => {
      await selectSecond()
      rememberTemplate(first.id)
      vi.spyOn(planTemplates, 'get').mockRejectedValue(new ApiException(404, 'NOT_FOUND'))
      await refresh()
      expect(currentStudent()).toBe(second.id)
      expect(sessionStorage.getItem('meetpr.template-editor.coach')).toBeNull()
    })

    it('keeps the post-payment overview ahead of a saved page while the roster loads', async () => {
      await mount()
      await navigate('动作库')
      act(() => root.unmount())
      root = createRoot(host)
      let resolve!: (rows: typeof first[]) => void
      api.refreshCoachStudents.mockReturnValueOnce(new Promise(done => { resolve = done }))
      const renderVip = (overviewVersion: number) => root.render(
        <VipContext.Provider value={{ state: null, enforced: false, open: vi.fn(), refresh: vi.fn(), paidVersion: 1, overviewVersion }}>
          <PlanWorkspace me={me} onLogout={onLogout} />
        </VipContext.Provider>,
      )
      await act(async () => renderVip(0))
      await act(async () => renderVip(1))
      await act(async () => resolve([first]))
      expect(currentView()).toBe('总览')
    })

    it('ignores the template student when opening an explicit editor link', async () => {
      api.refreshCoachStudents.mockResolvedValue([first, second])
      rememberTemplate(second.id)
      history.replaceState(null, '', '/coach?view=editor')
      await mount()
      expect(currentStudent()).toBe(first.id)
    })

    it.each([
      ['?view=requests', '总览'],
      ['?view=editor', '计划工作台'],
      ['#view=tracking', '追踪'],
      ['?student=student', '计划工作台'],
    ])('honors %s over the saved view', async (link, expected) => {
      await mount()
      await navigate('动作库')
      history.replaceState(null, '', '/coach' + link)
      await refresh()
      expect(currentView()).toBe(expected)
    })
  })

  it('030 loads only the previous block after current content, without writes or blocking editing', async () => {
    const current = { ...plan('current'), start_date: '2026-11-23', plan_weeks: 12 }
    const previous = { ...plan('previous', 'completed'), id: 'previous', start_date: '2026-10-19', plan_weeks: 5 }
    api.getStudentPlans.mockResolvedValue([current, previous])
    let resolvePrevious!: (plan: PlanWithChildren) => void
    api.getPlan.mockImplementation((id: string) => id === 'previous'
      ? new Promise(resolve => { resolvePrevious = resolve }) : Promise.resolve(current))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('current')
    expect(api.getPlan.mock.calls.map(call => call[0])).toEqual(['plan', 'previous'])
    await act(async () => { resolvePrevious(previous); await settle() })
    const props = api.captureEditorProps.mock.lastCall![0]
    expect(props.previousCycle).toMatchObject({ plan: { id: 'previous' }, weeks: expect.any(Array) })
    expect(props.initialWeeks).toHaveLength(12)
    expect(api.batchDays).not.toHaveBeenCalled()
    expect(api.patchPlan).not.toHaveBeenCalled()
    expect(api.reconcilePlan).not.toHaveBeenCalled()
    expect(api.publishPlan).not.toHaveBeenCalled()
  })

  it('030 renders a retryable previous-block failure while current editing remains usable', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 10, 16, 12))
    api.realEditor = true
    const current = { ...plan('current'), name: '当前测试', start_date: '2026-11-23', plan_weeks: 12 }
    const previous = { ...plan('previous', 'completed'), id: 'previous', name: '上一周期测试', start_date: '2026-10-19', plan_weeks: 5 }
    api.getStudentPlans.mockResolvedValue([current, previous])
    let attempts = 0
    api.getPlan.mockImplementation(async (id: string) => {
      if (id !== 'previous') return current
      if (++attempts === 1) throw new Error('offline')
      return previous
    })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    const zone = host.querySelector('[data-previous-cycle]')!
    expect(zone.textContent).toContain('上一周期读取失败')
    expect(api.getStudentSetLogs).not.toHaveBeenCalled()
    await act(async () => { host.querySelector<HTMLElement>('[data-current-cycle] [data-block-week="1"][data-dow="0"]')!.click(); await settle() })
    expect(host.querySelector('[data-current-cycle] input')).not.toBeNull()
    await act(async () => { clickButton(zone as HTMLElement, '重试'); await settle() })
    expect(zone.textContent).not.toContain('读取失败')
    expect(zone.querySelectorAll('[data-week-slot]')).toHaveLength(2)
    expect(api.getPlan.mock.calls.map(call => call[0])).toEqual(['plan', 'previous', 'previous'])
    expect(api.reconcilePlan).not.toHaveBeenCalled()
    expect(api.patchPlan).not.toHaveBeenCalled()
  })

  it.each(['only', 'draft-before', 'oldest'])('030 preserves the original grid and requests without a previous block: %s', async scenario => {
    api.realEditor = true
    const current = plan('current')
    const other = { ...plan('other'), id: 'other', start_date: scenario === 'oldest' ? '2026-02-02' : '2025-12-01' }
    api.getStudentPlans.mockResolvedValue(scenario === 'only' ? [current] : [current, other])
    api.getPlan.mockResolvedValue(current)
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(host.querySelector('[data-previous-cycle], [data-current-cycle], .cycle-comparison')).toBeNull()
    expect(host.querySelectorAll('.block-grid')).toHaveLength(1)
    expect(api.getPlan.mock.calls.map(call => call[0])).toEqual(['plan'])
    expect(api.reconcilePlan).not.toHaveBeenCalled()
  })

  it('030 ignores a late previous-block response after switching cycles', async () => {
    const current = { ...plan('current'), start_date: '2026-11-23' }
    const previous = { ...plan('previous', 'completed'), id: 'previous', start_date: '2026-10-19' }
    api.getStudentPlans.mockResolvedValue([current, previous])
    let finishPrevious!: (plan: PlanWithChildren) => void
    let count = 0
    api.getPlan.mockImplementation((id: string) => id === 'plan' ? Promise.resolve(current)
      : ++count === 1 ? new Promise(resolve => { finishPrevious = resolve }) : Promise.resolve(previous))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    await act(async () => { await api.captureEditorProps.mock.lastCall![0].onSwitchPlan('previous'); await settle() })
    await act(async () => { finishPrevious(previous); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0].currentPlanId).toBe('previous')
    expect(api.captureEditorProps.mock.lastCall![0].previousCycle).toBeUndefined()
    expect(api.getPlan.mock.calls.map(call => call[0])).toEqual(['plan', 'previous', 'previous'])
  })

  it('030 does not refetch previous content when the exercise catalog changes', async () => {
    const current = { ...plan('current'), start_date: '2026-11-23' }
    const previous = { ...plan('previous', 'completed'), id: 'previous', start_date: '2026-10-19' }
    api.getStudentPlans.mockResolvedValue([current, previous])
    api.getPlan.mockImplementation(async (id: string) => id === 'plan' ? current : previous)
    api.createCustomExercise.mockResolvedValue({ ...exercise, id: 'custom', name: '新动作' })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    await act(async () => { await api.captureEditorProps.mock.lastCall![0].onCreateExercise({ name: '新动作' }); await settle() })
    expect(api.getPlan.mock.calls.map(call => call[0])).toEqual(['plan', 'previous'])
    expect(api.captureEditorProps.mock.lastCall![0].previousCycle.weeks).toHaveLength(1)
  })

  async function openEditableCycles() {
    api.realEditor = true
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 16, 12))
    const current = { ...plan('current', 'published'), name: '备赛期', start_date: '2026-11-23' }
    const previous = { ...plan('previous', 'published'), id: 'previous', name: '力量基础', start_date: '2026-10-19' }
    previous.days[0] = { ...previous.days[0], id: 'old-day', plan_id: 'previous' }
    previous.days[0].exercises = [{ ...previous.days[0].exercises[0], id: 'old-exercise', plan_day_id: 'old-day' }]
    const trees = new Map([['plan', current], ['previous', previous]])
    api.getStudentPlans.mockResolvedValue([current, previous])
    await mockPlanTrees(trees)
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    return trees
  }

  async function mockPlanTrees(trees: Map<string, PlanWithChildren>, beforeWrite?: Promise<void>) {
    api.getPlan.mockImplementation(async id => trees.get(id))
    const realReconcile = await vi.importActual<typeof import('../plan-editor/reconcile')>('../plan-editor/reconcile')
    api.reconcilePlan.mockImplementation(realReconcile.reconcilePlan)
    api.batchDays.mockImplementation(async (id, body) => {
      await beforeWrite
      const tree = trees.get(id)!
      const updated = { ...tree, days: body.upsert_days.map((day: any) => ({
        ...day, id: `${id}-saved-day`, plan_id: id,
        exercises: day.exercises.map((ex: any) => ({ ...ex, id: `${id}-saved-exercise`, plan_day_id: `${id}-saved-day`,
          sets: ex.sets.map((set: any, i: number) => ({ ...set, id: `${id}-set-${i}`, plan_exercise_id: `${id}-saved-exercise` })) })),
      })) }
      trees.set(id, updated)
      return updated
    })
  }

  async function changeCycleWeight(previous: boolean, value: string) {
    const area = host.querySelector<HTMLElement>(previous ? '[data-previous-cycle]' : '[data-current-cycle]')!
    await act(async () => { area.querySelector<HTMLElement>('[data-block-week="1"][data-dow="0"]')!.click(); await settle() })
    await act(async () => {
      const input = area.querySelector<HTMLInputElement>('[data-c="weight"] input')!
      input.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true })); input.blur(); await settle()
    })
  }

  describe('undo during navigation', () => {
    const undo = () => blockKey('z', { metaKey: true })
    const redo = () => blockKey('z', { metaKey: true, shiftKey: true })
    const weight = () => host.querySelector<HTMLInputElement>('[data-c="weight"] input')!.value
    const activePlan = () => host.querySelector('[data-plan-menu-trigger]')?.getAttribute('title')
    const writes = () => [api.batchDays, api.patchPlan, api.putPendingRevision, api.deletePendingRevision]
      .map(request => request.mock.calls.length)

    async function openPlans(status: 'published' | 'draft' = 'draft', beforeWrite?: Promise<void>) {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2026, 0, 13, 12))
      api.realEditor = true
      const current = { ...plan('A', status), name: 'A1' }
      const next = { ...plan('next', 'published'), id: 'next', name: 'A2', start_date: '2026-01-12', end_date: '2026-01-18' }
      const other = { ...plan('B'), trainee_id: 'other', id: 'other-plan', name: 'B1' }
      const trees = new Map([current, next, other].map(item => [item.id, item]))
      api.refreshCoachStudents.mockResolvedValue([
        { id: 'student', display_name: 'A', status: 'active', evaluation: null },
        { id: 'other', display_name: 'B', status: 'active', evaluation: null },
      ])
      api.getStudentPlans.mockImplementation(async id => [...trees.values()].filter(item => item.trainee_id === id))
      await mockPlanTrees(trees, beforeWrite)
      await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
      expect(activePlan()).toBe('A1')
      return trees
    }

    async function editWeight(...values: string[]) {
      const input = openBlockDay(host).querySelector<HTMLInputElement>('[data-c="weight"] input')!
      for (const value of values) {
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
          input.dispatchEvent(new Event('input', { bubbles: true }))
        })
      }
      expect(weight()).toBe(values.at(-1))
    }

    async function pickStudent(label: string) {
      act(() => { host.querySelector('aside.student-rail')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
      await act(async () => { clickButton(host.querySelector('.student-rail-list')!, label); await settle() })
    }

    async function pickCycle(via = 'menu', name = 'A2') {
      if (via === 'today') {
        await act(async () => host.querySelector<HTMLButtonElement>('[data-return-today]')!.click())
        return
      }
      act(() => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
      const row = [...document.querySelectorAll<HTMLElement>('.plan-menu-row')].find(el => el.textContent?.includes(name))!
      if (via === 'menu') await act(async () => clickButton(row, name))
      else {
        act(() => row.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click())
        await act(async () => clickButton(document.querySelector('[data-plan-actions]')!, via))
      }
    }

    it('keeps the outgoing draft intact through a delayed save and starts the next student with empty history', async () => {
      let release!: () => void
      await openPlans('draft', new Promise(resolve => { release = resolve }))
      await editWeight('9', '90', '95')
      await undo() // Both undo and redo now have content.
      expect(weight()).toBe('90')
      await pickStudent('B')
      expect(api.batchDays).toHaveBeenCalledOnce()
      await redo()
      expect.soft(weight()).toBe('90')
      await undo()
      await undo()
      expect.soft(weight()).toBe('90')
      await act(async () => { release(); await settle() })
      expect(activePlan()).toBe('B1')
      expect(api.batchDays.mock.calls.map(([id, body]) => [id, body.upsert_days[0].exercises[0].sets[0].target_weight]))
        .toEqual([['plan', '90']])
      const saved = writes()
      await undo()
      expect(host.textContent).toContain('没有可撤回的操作')
      await redo()
      await act(async () => vi.advanceTimersByTimeAsync(3000))
      expect(writes()).toEqual(saved)
      await pickStudent('A')
      expect(activePlan()).toBe('A1')
      openBlockDay(host)
      await undo()
      expect(weight()).toBe('90')
    })

    it.each(['menu', 'today', '计划设置', '补记过去训练'])('ignores undo until the target cycle loads via %s', async via => {
      const trees = await openPlans()
      await editWeight('10', '105')
      let release!: () => void
      const pending = new Promise<void>(resolve => { release = resolve })
      api.getPlan.mockImplementation(async id => { if (id === 'next') await pending; return trees.get(id) })
      await pickCycle(via)
      expect(api.getPlan).toHaveBeenCalledWith('next')
      expect(activePlan()).toBe('A1')
      const saved = writes()
      await undo()
      expect.soft(weight()).toBe('105')
      await act(async () => vi.advanceTimersByTimeAsync(3000))
      await act(async () => { release(); await settle() })
      expect(activePlan()).toBe('A2')
      expect(writes()).toEqual(saved)
    })

    it.each(['cancel', 'save failure'])('restores undo on the same editor after %s', async reason => {
      await openPlans(reason === 'cancel' ? 'published' : 'draft')
      await editWeight('9', '90')
      if (reason === 'save failure') api.batchDays.mockRejectedValueOnce(new Error('offline'))
      await pickStudent('B')
      expect(promptText()).toContain(reason === 'cancel' ? '已发布计划' : '保存失败')
      expect(host.querySelector('[data-testid="view-switch-shield"]')).not.toBeNull()
      expect(promptDialog()!.closest('[inert]')).toBeNull()
      if (reason === 'save failure') await acknowledge()
      else await answerPrompt(false)
      expect(activePlan()).toBe('A1')
      expect(host.querySelector('.plan-editor')!.closest('[inert]')).toBeNull()
      expect(weight()).toBe('90')
      await undo()
      expect(weight()).toBe('9')
    })

    it('lets the next student edit and undo while an older cycle GET is still pending', async () => {
      await openPlans()
      api.getPlan.mockImplementationOnce(() => new Promise(() => {}))
      await pickCycle()
      expect(api.getPlan).toHaveBeenCalledWith('next')
      expect(host.querySelector('.plan-editor')!.closest('[inert]')).not.toBeNull()
      await pickStudent('B')
      expect(activePlan()).toBe('B1')
      expect(host.querySelector('.plan-editor')!.closest('[inert]')).toBeNull()
      await editWeight('120')
      await undo()
      expect(weight()).toBe('100')
    })

    it.each(['reselect', 'import'])('043 releases a pending day lookup on %s', async action => {
      api.getOverviewAlerts.mockResolvedValue({ generated_at: '', plan_ending: [], training: [{
        student_id: 'other', latest_at: '2026-01-06', items: [{ type: 'incomplete', date: '2026-01-06',
          plan_day_id: 'day', plan_exercise_id: 'plan-exercise', exercise_id: 'exercise', set_index: 0, reason: 'failed' }],
      }] })
      let finishImport!: () => void | Promise<void>
      if (action === 'import') {
        vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
        const { mapPlanToWeeks } = await import('../plan-editor/mapping')
        const draft = { ...plan('import'), id: 'import', name: 'A3' }
        const weeks = mapPlanToWeeks(draft, new Map([['exercise', { name: '深蹲', custom: false }]]))
        vi.spyOn(importDialog, 'ImportPlanDialog').mockImplementation(props =>
          <button onClick={() => { finishImport = () => props.onCreated({ plan: draft, weeks, weekdays: [0], exercises: [] }) }}>开始导入</button>)
      }
      await openPlans()
      await editWeight('90')
      if (action === 'import') {
        act(() => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
        await act(async () => clickButton(document.querySelector('.block-plan-menu')!, '从表格导入'))
        act(() => clickButton(host, '开始导入'))
      }
      api.getPlan.mockImplementationOnce(() => new Promise(() => {}))
      await act(async () => clickButton(document.querySelector('.training-alert-stack')!, '查看'))
      expect(api.getPlan).toHaveBeenCalledWith('other-plan')
      await undo()
      expect(weight()).toBe('90')
      if (action === 'import') {
        await act(async () => finishImport())
        expect(activePlan()).toBe('A3')
        expect(host.querySelector('.plan-editor')!.closest('[inert]')).toBeNull()
        await editWeight('120')
      } else await pickStudent('A')
      await undo()
      expect(weight()).toBe('100')
    })

    it.each(['import', 'quota unavailable', 'delete'])('restores undo when the dialog closes (%s)', async action => {
      vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
      await openPlans()
      await editWeight('105')
      if (action === 'delete') await pickCycle('删除草稿', 'A1')
      else {
        act(() => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
        await act(async () => clickButton(document.querySelector('.block-plan-menu')!, '从表格导入'))
      }
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
      expect(dialog.closest('[inert]')).toBeNull()
      await undo()
      expect(weight()).toBe('105')
      if (action === 'quota unavailable') {
        vi.mocked(planImports.getImportStatus).mockRejectedValueOnce(new Error('offline'))
        vi.setSystemTime(new Date(2026, 0, 14, 12))
        await act(async () => root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />))
        expect(host.querySelector('.import-dialog')).toBeNull()
      } else await act(async () => clickButton(dialog, '取消'))
      await undo()
      expect(weight()).toBe('100')
    })

    it('shows the full-page error on a failed cycle GET and unlocks the target editor after retry', async () => {
      await openPlans()
      const oldWrites = () => [api.batchDays, api.patchPlan, api.putPendingRevision, api.deletePendingRevision]
        .map(request => request.mock.calls.filter(([id]) => id === 'plan').length)
      const before = oldWrites()
      await editWeight('10', '105')
      await act(async () => vi.advanceTimersByTimeAsync(3000))
      const saved = oldWrites()
      expect(saved[0]).toBe(before[0] + 1)
      api.getPlan.mockRejectedValueOnce(new Error('offline'))
      await pickCycle()
      expect(api.getPlan).toHaveBeenLastCalledWith('next')
      expect(host.textContent).toContain('打开计划失败')
      expect(host.querySelector('.plan-editor')).toBeNull()
      expect(promptDialog()).toBeNull()

      await act(async () => { clickButton(host, '重试'); await settle() })
      expect(activePlan()).toBe('A2')
      expect(host.querySelector('.plan-editor')!.closest('[inert]')).toBeNull()
      await editWeight('120')
      await undo()
      expect(weight()).toBe('100')
      await act(async () => vi.advanceTimersByTimeAsync(3000))
      expect(oldWrites()).toEqual(saved)
    })

    it.each([false, true])('ignores undo while loading the newly created cycle (group=%s)', async group => {
      const trees = await openPlans()
      await editWeight('105')
      const created = { ...plan('new'), id: 'new', name: 'A3', start_date: '2026-01-19', end_date: '2026-02-15' }
      const later = { ...created, id: 'later', name: 'A4', start_date: '2026-02-16', end_date: '2026-03-15' }
      api.createPlan.mockResolvedValue(created)
      api.createPlanGroup.mockResolvedValue({ plans: [created, later] })
      trees.set(later.id, later)
      act(() => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
      await act(async () => clickButton(document.querySelector('.block-plan-menu')!, '新建周期'))
      const form = host.querySelector<HTMLElement>('.block-plan-dialog')!
      if (group) {
        act(() => clickButton(form, '再加一个周期'))
        for (const input of form.querySelectorAll<HTMLInputElement>('label input[required], [aria-label="周期名 2"]')) {
          act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Block')
            input.dispatchEvent(new Event('input', { bubbles: true }))
          })
        }
      }
      let release!: (plan: PlanWithChildren) => void
      api.getPlan.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
      await act(async () => form.querySelector<HTMLButtonElement>('[type="submit"]')!.click())
      expect(api.getPlan).toHaveBeenCalledWith('new')
      await undo()
      expect(weight()).toBe('105')
      await act(async () => release(created))
      expect(activePlan()).toBe('A3')
    })

    it('also suspends the active embedded previous cycle after confirming leave', async () => {
      const trees = await openEditableCycles()
      await changeCycleWeight(true, '135')
      let release!: (plan: PlanWithChildren) => void
      api.getPlan.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
      await pickCycle('menu', '力量基础')
      await answerPrompt(true)
      await undo()
      expect(weight()).toBe('135')
      await act(async () => release(trees.get('previous')!))
      expect(activePlan()).toBe('力量基础')
    })
  })

  it('030-B makes the loaded previous cycle read-only immediately after marking it completed', async () => {
    const trees = await openEditableCycles()
    api.patchPlan.mockResolvedValue({ ...trees.get('previous')!, status: 'completed' })
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click(); await settle() })
    const row = [...document.querySelectorAll('.plan-menu-row')].find(item => item.textContent?.includes('力量基础'))!
    await act(async () => { row.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click(); await settle() })
    await act(async () => { clickButton(document.querySelector('[data-plan-actions]') as HTMLElement, '标记完成'); await settle() })
    await act(async () => { clickButton(host.querySelector('[aria-labelledby="complete-plan-title"]') as HTMLElement, '标记完成'); await settle() })
    expect(api.patchPlan).toHaveBeenCalledWith('previous', { status: 'completed' })
    const previous = host.querySelector<HTMLElement>('[data-previous-cycle]')!
    expect(previous.textContent).toContain('只读 · 可以查看和复制')
    await act(async () => { previous.querySelector<HTMLElement>('[data-block-week="1"][data-dow="0"]')!.click(); await settle() })
    expect(previous.querySelector('[data-c="weight"] input')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); await settle() })
    expect(api.batchDays).not.toHaveBeenCalled()
    expect(api.putPendingRevision).not.toHaveBeenCalled()
  })

  it('030-B writes only the previous HTTP plan tree and leaves current content unchanged', async () => {
    const trees = await openEditableCycles()
    expect(api.getPlan.mock.calls.map(call => call[0])).toEqual(['plan', 'previous'])
    expect(api.getPendingRevision.mock.calls.map(call => call[0])).toEqual(['plan'])
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); await settle() })
    expect(api.batchDays).not.toHaveBeenCalled()
    expect(api.putPendingRevision).not.toHaveBeenCalled()
    expect(api.deletePendingRevision).not.toHaveBeenCalled()
    await changeCycleWeight(true, '135')
    await act(async () => { clickButton(host, '更新上一周期'); await settle() })
    expect(api.batchDays).toHaveBeenCalledOnce()
    expect(api.batchDays.mock.calls[0][0]).toBe('previous')
    expect(api.batchDays.mock.calls[0][1].upsert_days[0].exercises[0].sets[0].target_weight).toBe('135')
    expect(trees.get('plan')!.days[0].exercises[0].sets[0].target_value).toBe('100')
    expect(host.querySelector('[data-previous-cycle]')!.textContent).not.toContain('未更新 · 学员还看不到这些改动')
  })

  it('030-C drag-fill saves only the current HTTP plan and never writes previous snapshots', async () => {
    const trees = await openEditableCycles()
    await changeCycleWeight(false, '105')
    const previousTree = structuredClone(trees.get('previous'))
    const previous = host.querySelector<HTMLElement>('[data-previous-cycle]')!
    const current = host.querySelector<HTMLElement>('[data-current-cycle]')!
    await act(async () => {
      const source = previous.querySelector<HTMLElement>('[data-block-week="1"][data-dow="0"]')!
      source.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); source.click()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle()
    })
    const target = current.querySelector<HTMLElement>('[data-block-week="1"][data-dow="0"]')!
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target })
    await act(async () => {
      previous.querySelector('.block-fill-handle')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1 })); await settle()
    })
    expect(current.querySelector('.fill-preview')).not.toBeNull()
    await act(async () => { window.dispatchEvent(new MouseEvent('mouseup')); await settle() })
    await answerPrompt(true)
    await act(async () => { host.querySelector<HTMLButtonElement>('.block-topbar .block-primary')!.click(); await settle() })
    expect(api.batchDays).toHaveBeenCalledOnce()
    expect(api.batchDays.mock.calls[0][0]).toBe('plan')
    expect(api.batchDays.mock.calls[0][1].upsert_days[0].exercises[0].sets[0]).toMatchObject({ intensity_mode: 'weight', target_value: '100' })
    expect(trees.get('previous')).toEqual(previousTree)
    expect(api.putPendingRevision.mock.calls.every(call => call[0] === 'plan')).toBe(true)
    expect(api.deletePendingRevision.mock.calls.every(call => call[0] === 'plan')).toBe(true)
    Reflect.deleteProperty(document, 'elementFromPoint')
  })

  it('030-B guards workspace navigation and restores previous edits after refresh, including collapsed content', async () => {
    api.refreshCoachStudents.mockResolvedValue([{ id: 'student', display_name: '学员', status: 'active', evaluation: null }, { id: 'second', display_name: '另一个学员', status: 'active', evaluation: null }])
    await openEditableCycles()
    await changeCycleWeight(true, '135')
    await act(async () => { clickButton(host.querySelector('[data-previous-cycle]') as HTMLElement, '折叠'); await settle() })
    expect(host.querySelector('[data-previous-cycle]')!.textContent).toContain('未更新 · 学员还看不到这些改动')
    const unload = new Event('beforeunload', { cancelable: true })
    await act(async () => { window.dispatchEvent(unload); await settle() })
    expect(unload.defaultPrevented).toBe(true)
    await act(async () => { clickNav(host, '总览'); await settle() })
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })); await settle() })
    expect(host.querySelector('[aria-label="搜索命令"]')).toBeNull()
    await answerPrompt(false)
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click(); await settle() })
    const previousOption = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(item => item.textContent?.includes('力量基础'))!
    await act(async () => { previousOption.click(); await settle() })
    await answerPrompt(false)
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })); await settle() })
    const search = host.querySelector<HTMLInputElement>('[aria-label="搜索命令"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '另一个学员')
      search.dispatchEvent(new Event('input', { bubbles: true })); await settle()
    })
    await act(async () => { search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle() })
    await answerPrompt(false)
    expect(host.querySelector('[data-previous-cycle]')).not.toBeNull()
    expect(api.batchDays).not.toHaveBeenCalled()
    await act(async () => { root.render(<PlanWorkspace key="refresh" me={me} onLogout={() => {}} />); await settle() })
    const previous = host.querySelector('[data-previous-cycle]') as HTMLElement
    expect(previous.querySelector('[data-testid="draft-mirror-banner"]')).not.toBeNull()
    await act(async () => { clickButton(previous, '恢复'); clickButton(previous, '展开'); await settle() })
    expect(previous.textContent).toContain('135')
    expect(previous.textContent).toContain('未更新 · 学员还看不到这些改动')
    expect(host.querySelector('[data-current-cycle]')!.textContent).toContain('100')
    expect(api.batchDays).not.toHaveBeenCalled()
  })

  it.each([true, false])('030-B serializes both delivery directions and disables the other submit button: previousFirst=%s', async previousFirst => {
    await openEditableCycles()
    await changeCycleWeight(true, '135')
    await changeCycleWeight(false, '145')
    const batch = api.batchDays.getMockImplementation()!
    let finish!: () => void
    api.batchDays.mockImplementationOnce((...args) => new Promise(resolve => { finish = () => { void Promise.resolve(batch(...args)).then(resolve) } }))
    await act(async () => {
      if (previousFirst) clickButton(host, '更新上一周期')
      else { host.querySelector<HTMLButtonElement>('.block-topbar .block-primary')!.click() }
      await settle()
    })
    if (!previousFirst) await act(async () => { clickButton(host.querySelector('[role="dialog"]') as HTMLElement, '更新当前周期'); await settle() })
    const otherButton = previousFirst ? host.querySelector<HTMLButtonElement>('.block-topbar .block-primary')!
      : [...host.querySelectorAll<HTMLButtonElement>('[data-previous-cycle] button')].find(b => b.textContent === '更新上一周期')!
    expect(otherButton.disabled).toBe(true)
    expect(api.batchDays.mock.calls.map(call => call[0])).toEqual([previousFirst ? 'previous' : 'plan'])
    await act(async () => { otherButton.click(); await settle() })
    expect(api.batchDays).toHaveBeenCalledOnce()
    await act(async () => { finish(); await settle() })
    expect(otherButton.disabled).toBe(false)
  })

  it('030-B retries previous delivery once and reports failure without writing current', async () => {
    await openEditableCycles()
    await changeCycleWeight(true, '135')
    api.batchDays.mockRejectedValue(new Error('offline'))
    await act(async () => { clickButton(host, '更新上一周期'); await settle() })
    expect(api.batchDays.mock.calls.map(call => call[0])).toEqual(['previous'])
    expect(host.querySelector<HTMLButtonElement>('.block-topbar .block-primary')!.disabled).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); await settle() })
    expect(api.batchDays.mock.calls.map(call => call[0])).toEqual(['previous', 'previous'])
    expect(promptText()).toContain('offline')
    await acknowledge()
    expect(host.querySelector('[data-previous-cycle]')!.textContent).toContain('未更新 · 学员还看不到这些改动')
    expect(host.querySelector('[data-current-cycle]')!.textContent).toContain('100')
    expect(host.querySelector<HTMLButtonElement>('.block-topbar .block-primary')!.disabled).toBe(false)
  })

  it('030-B reads a remote previous snapshot only on explicit recovery, without opening writes', async () => {
    const trees = await openEditableCycles()
    const old = trees.get('previous')!
    old.pending_revision_saved_at = '2026-11-16T11:00:00Z'
    api.getStudentPlans.mockResolvedValue([trees.get('plan'), old])
    await act(async () => { root.render(<PlanWorkspace key="remote-device" me={me} onLogout={() => {}} />); await settle() })
    expect(api.getPendingRevision.mock.calls.some(call => call[0] === 'previous')).toBe(false)
    expect(api.putPendingRevision).not.toHaveBeenCalled()
    expect(api.deletePendingRevision).not.toHaveBeenCalled()
    const { mapPlanToWeeks } = await import('../plan-editor/mapping')
    const { createDraftMirror } = await import('../plan-editor/draftMirror')
    const content = mapPlanToWeeks(old, new Map([['exercise', { name: '深蹲', custom: false }]]))
    content[0].days[0].rows[0].boxes[0].val = '155'
    const mirror = createDraftMirror('previous', { weeks: content, planStartDate: old.start_date, weeksCount: 1 })
    api.getPendingRevision.mockResolvedValue({ plan_id: 'previous', version: mirror.version, content_hash: mirror.contentHash, content: mirror.content, saved_at: mirror.savedAt })
    const area = host.querySelector('[data-previous-cycle]') as HTMLElement
    await act(async () => { clickButton(area, '查看未提交的改动'); await settle() })
    expect(api.getPendingRevision.mock.calls.filter(call => call[0] === 'previous')).toHaveLength(1)
    await act(async () => { clickButton(area, '恢复'); await settle() })
    expect(area.textContent).toContain('155')
    expect(area.textContent).toContain('未更新 · 学员还看不到这些改动')
    expect(api.batchDays).not.toHaveBeenCalled()
  })

  it('030-B shifts and undoes previous dates through its own HTTP plan without changing current', async () => {
    const trees = await openEditableCycles()
    const old = trees.get('previous')!
    const latest = { batch_id: 'shift-old', actor_role: 'coach' as const, anchor_date: '2026-10-19', offset_days: 1, created_at: '2026-11-16T12:00:00Z' }
    api.shiftPlan.mockImplementation(async () => {
      trees.set('previous', { ...old, total_shift_days: 1, latest_shift: latest,
        days: old.days.map(day => ({ ...day, shifted_to_date: '2026-10-20' })) })
      return { ...latest, total_shift_days: 1, shifted_days: [{ day_id: 'old-day', shifted_to_date: '2026-10-20' }], skipped_completed_day_ids: [] }
    })
    api.undoPlanShift.mockImplementation(async () => { trees.set('previous', old) })
    const area = host.querySelector('[data-previous-cycle]') as HTMLElement
    await act(async () => { area.querySelector<HTMLButtonElement>('[data-block-week="1"][data-dow="0"] [aria-label="后移…"]')!.click(); await settle() })
    await act(async () => { clickButton(document.querySelector('[data-plan-shift-panel]') as HTMLElement, '后移 1 天'); await settle() })
    expect(api.shiftPlan).toHaveBeenCalledWith('previous', { anchor_date: '2026-10-19', offset_days: 1 })
    expect(area.textContent).toContain('10/20')
    expect(area.querySelector('[data-plan-shift-undo]')).not.toBeNull()
    await act(async () => { area.querySelector<HTMLButtonElement>('[data-plan-shift-undo]')!.click(); await settle() })
    await answerPrompt(true)
    expect(api.undoPlanShift).toHaveBeenCalledWith('previous')
    expect(area.textContent).toContain('10/19')
    expect(host.querySelector('[data-current-cycle]')!.textContent).toContain('11/23')
    expect(api.batchDays).not.toHaveBeenCalled()
  })

  const importAvailable = { enabled: true, daily_limit: 3, remaining_today: 1 }

  it('067 opens the block in use rather than newer imported history', async () => {
    const current = { ...plan('current'), id: 'current', updated_at: '2026-01-01T00:00:00Z' }
    const history = { ...plan('history'), id: 'history', status: 'completed' as const, imported_history: true, updated_at: '2026-06-01T00:00:00Z' }
    api.getStudentPlans.mockResolvedValue([history, current])
    api.getPlan.mockClear().mockImplementation(async (id: string) => id === 'history' ? history : current)
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    expect(api.getPlan.mock.calls[0][0]).toBe('current')
    expect(localStorage.getItem('mpw.lastPlan.student')).toBe('current')
  })

  it('067 waiting tab reads items without opening storage or deleting via the plan menu, then takes over', async () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'locks')
    let take!: () => Promise<void>
    const request = vi.fn(async (_: string, options: LockOptions, run: (lock?: object | null) => Promise<void>) => {
      if (options.ifAvailable) return run(null)
      take = () => run({})
    })
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } })
    try {
      const current = plan('draft')
      api.getStudentPlans.mockResolvedValue([current])
      api.getPlan.mockResolvedValue(current)
      vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
      const list = vi.fn(async () => [])
      const browser = vi.spyOn(batchBrowser, 'browserStore').mockReturnValue({ list, save: async () => {}, remove: async () => {} })
      vi.spyOn(batchApi, 'batchStatus').mockResolvedValue(importAvailable)
      const items = vi.spyOn(batchApi, 'listItems').mockResolvedValue([{ client_key: 'k', id: 'i', plan_id: current.id, trainee_id: 'student', student_label:'A', start_date:'2026-01-05', plan_weeks:1 } as batchApi.ImportItem])
      await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
      expect(items).toHaveBeenCalledTimes(1)
      expect(browser).not.toHaveBeenCalled()
      await act(async () => api.captureEditorProps.mock.lastCall![0].onPlanAction(current.id, 'delete'))
      await act(async () => { clickButton(host, '删除计划'); await settle() })
      expect(host.querySelector('[role=alert]')!.textContent).toBe('正在另一个标签页导入')
      expect(api.deletePlan).not.toHaveBeenCalled()
      await act(async () => clickButton(host.querySelector('[aria-labelledby=delete-plan-title]')!, '取消'))
      items.mockClear()
      const calls = api.listExercises.mock.calls.length
      await act(async () => { void take(); await settle() })
      expect(api.listExercises).toHaveBeenCalledTimes(calls + 1)
      expect(items).toHaveBeenCalledTimes(1)
      expect(list).toHaveBeenCalledTimes(1)
      await act(async () => api.captureEditorProps.mock.lastCall![0].onPlanAction(current.id, 'delete'))
      await act(async () => { clickButton(host, '删除计划'); await settle() })
      expect(api.deletePlan).toHaveBeenCalledWith(current.id)
    } finally {
      if (previous) Object.defineProperty(navigator, 'locks', previous)
      else Reflect.deleteProperty(navigator, 'locks')
    }
  })

  it.each([
    ['another tab saved it after the last poll', 'imported', null, false],
    ['the list cannot be read', 'offline', null, false],
    ['the plan is not an import', 'ordinary', null, true],
    ['nobody holds the import lock', 'imported', {}, true],
    ['the server has no imports', 'legacy', null, true],
  ] as const)('067 checks the server before deleting while the import status is unknown: %s', async (_, reply, lock, deleted) => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'locks')
    const request = vi.fn(async (_name: string, _options: LockOptions, run: (lock: object | null) => Promise<unknown>) => run(lock))
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } })
    try {
      const current = plan('draft')
      api.getStudentPlans.mockResolvedValue([current])
      api.getPlan.mockResolvedValue(current)
      api.deletePlan.mockClear().mockResolvedValue(undefined)
      vi.spyOn(batchBrowser, 'browserStore').mockReturnValue({ list: async () => [], save: async () => {}, remove: async () => {} })
      // Still backing off, so this tab does not know whether anyone is importing.
      vi.spyOn(batchApi, 'batchStatus').mockReturnValue(new Promise(() => {}))
      await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
      await act(async () => api.captureEditorProps.mock.lastCall![0].onPlanAction(current.id, 'delete'))
      const items = vi.mocked(batchApi.listItems)
      if (reply === 'offline') items.mockRejectedValue(new Error('offline'))
      if (reply === 'legacy') items.mockRejectedValue(new ApiException(404, 'NOT_FOUND'))
      if (reply === 'imported') items.mockResolvedValue([{ client_key: 'k', plan_id: current.id } as batchApi.ImportItem])
      await act(async () => { clickButton(host, '删除计划'); await settle() })
      expect(api.deletePlan).toHaveBeenCalledTimes(Number(deleted))
      if (!deleted) expect(host.querySelector('[role=alert]')!.textContent).toBe(reply === 'offline' ? '删除失败，请稍后重试' : '正在另一个标签页导入')
    } finally {
      if (previous) Object.defineProperty(navigator, 'locks', previous)
      else Reflect.deleteProperty(navigator, 'locks')
    }
  })

  it('067 names an exercise in the preview that only the reloaded library knows', async () => {
    history.replaceState(null, '', '/coach')
    api.getPlan.mockResolvedValue(plan('other'))
    const added = { ...exercise, id: 'added', name: '甲动作', created_by_coach_id: 'coach' }
    // The first list missed the exercise: its creation succeeded, but the answer was lost.
    api.listExercises.mockResolvedValueOnce([exercise]).mockResolvedValue([exercise, added])
    vi.spyOn(batchBrowser, 'browserStore').mockReturnValue({ list: async () => [], save: async () => {}, remove: async () => {} })
    vi.spyOn(batchApi, 'batchStatus').mockResolvedValue(importAvailable)
    vi.mocked(batchApi.listItems).mockResolvedValue([{ client_key: 'k', id: 'i', name: '旧周期', plan_id: 'history', ended: true, student_label: 'A', trainee_id: 'student', plan_weeks: 1, start_date: '2026-01-05', created_at: '2026-01-01' } as batchApi.ImportItem])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    await act(async () => clickButton(host, '导入计划'))
    await act(async () => clickButton(host.querySelector('.import-dialog')!, '看计划'))
    const saved = plan('')
    saved.days[0].exercises[0].exercise_id = added.id
    api.getPlan.mockResolvedValue(saved)
    await act(async () => { clickButton(host.querySelector('.batch-cycle')!, '看计划'); await settle() })
    const preview = host.querySelector('.batch-preview')!
    expect(preview.textContent).toContain('甲动作')
    expect(preview.textContent).not.toContain('未知动作')
  })

  it.each(['plan list', 'profile'])('067 opens an imported draft even if another one is saved while its %s loads', async slow => {
    history.replaceState(null, '', '/coach')
    api.refreshCoachStudents.mockResolvedValue(['student', 'b'].map(id => ({ id, display_name: id, status: 'active' })))
    const target = { ...plan('target'), id: 'target', trainee_id: 'b' }
    const second = { ...plan('second'), id: 'second', trainee_id: 'b', name: '第二份' }
    api.getPlan.mockImplementation(async (id: string) => id === 'target' ? target : plan('other'))
    api.getStudentPlans.mockImplementation(async (id: string) => id === 'b' ? [target] : [plan('other')])
    let finish!: () => void
    vi.spyOn(batchApi, 'postItem').mockImplementation(body => new Promise(resolve => {
      finish = () => resolve({ ...body, trainee_id: 'b', plan_id: 'second', id: 'i2', created_at: '', assigned_at: null, ended: false })
    }))
    vi.spyOn(batchBrowser, 'browserStore').mockReturnValue({ save: async () => {}, remove: async () => {},
      list: async () => [{ id: 'j', fileId: 'j', filename: 'f', order: Date.now(), student_label: 'B', trainee_id: 'b', parts: [],
        prepared: [{ body: { client_key: 'k2', name: '第二份', start_date: '2026-02-02', plan_weeks: 1 } as batchApi.ImportBody }] }] })
    vi.spyOn(batchApi, 'batchStatus').mockResolvedValue(importAvailable)
    vi.mocked(batchApi.listItems).mockResolvedValue([{ client_key: 'k', id: 'i', name: '第一份', plan_id: 'target', student_label: 'B', trainee_id: 'b', plan_weeks: 1, start_date: '2026-01-05', created_at: '2026-01-01' } as batchApi.ImportItem])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    await act(async () => clickButton(host, '导入计划'))
    await act(async () => clickButton(host.querySelector('.import-dialog')!, '看计划'))
    let profile = () => {}
    if (slow === 'profile') api.getStudentOnboarding.mockImplementationOnce(() => new Promise(resolve => { profile = () => resolve(null) }))
    let first!: () => void
    api.getStudentPlans.mockImplementationOnce(() => new Promise(resolve => { first = () => resolve([target]) }))
      .mockResolvedValue([target, second])
    await act(async () => { clickButton([...host.querySelectorAll<HTMLElement>('.batch-cycle')].find(row => row.textContent!.includes('第一份'))!, '打开'); await settle() })
    if (slow === 'plan list') await act(async () => { finish(); await settle() })
    await act(async () => { first(); await settle() })
    if (slow === 'profile') await act(async () => { finish(); await settle() })
    await act(async () => { profile(); await settle() })
    const props = api.captureEditorProps.mock.lastCall![0]
    expect(props.currentPlanId).toBe('target')
    expect(props.plans.map((option: { id: string }) => option.id)).toContain('second')
    expect(host.querySelector('.batch-page')).toBeNull()
  })

  it('067 forgets the unanswered save of a draft that is deleted before imports start', async () => {
    const current = plan('draft')
    api.getStudentPlans.mockResolvedValue([current])
    api.getPlan.mockResolvedValue(current)
    api.deletePlan.mockClear().mockResolvedValue(undefined)
    const entry = (key: string) => ({ sending: true, body: { client_key: key, name: key, start_date: '2026-01-05', plan_weeks: 1 } as batchApi.ImportBody })
    const job = (id: string, ...keys: string[]) => ({ id, fileId: id, filename: id, order: Date.now(), student_label: 'A', trainee_id: 'student', parts: [], prepared: keys.map(entry) })
    const save = vi.fn(async () => {}), remove = vi.fn(async () => {})
    vi.spyOn(batchBrowser, 'browserStore').mockReturnValue({ save, remove, list: async () => [job('one', 'k'), job('two', 'k', 'other'), job('three', 'other')] })
    vi.spyOn(batchApi, 'batchStatus').mockReturnValue(new Promise(() => {}))
    vi.mocked(batchApi.listItems).mockResolvedValue([{ client_key: 'k', plan_id: current.id } as batchApi.ImportItem])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    await act(async () => api.captureEditorProps.mock.lastCall![0].onPlanAction(current.id, 'delete'))
    await act(async () => { clickButton(host, '删除计划'); await settle() })
    expect(api.deletePlan).toHaveBeenCalledOnce()
    expect(remove.mock.calls).toEqual([['one']])
    expect(save.mock.calls).toEqual([[expect.objectContaining({ id: 'two', prepared: [entry('other')] })]])
  })

  it('067 keeps the plan if its unanswered save cannot be forgotten', async () => {
    const current = plan('draft')
    api.getStudentPlans.mockResolvedValue([current])
    api.getPlan.mockResolvedValue(current)
    api.deletePlan.mockClear().mockResolvedValue(undefined)
    vi.spyOn(batchBrowser, 'browserStore').mockReturnValue({ save: async () => {}, remove: async () => { throw Error('aborted') },
      list: async () => [{ id: 'one', fileId: 'one', filename: 'f', order: Date.now(), student_label: 'A', trainee_id: 'student', parts: [],
        prepared: [{ sending: true, body: { client_key: 'k' } as batchApi.ImportBody }] }] })
    vi.spyOn(batchApi, 'batchStatus').mockReturnValue(new Promise(() => {}))
    vi.mocked(batchApi.listItems).mockResolvedValue([{ client_key: 'k', plan_id: current.id } as batchApi.ImportItem])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    await act(async () => api.captureEditorProps.mock.lastCall![0].onPlanAction(current.id, 'delete'))
    await act(async () => { clickButton(host, '删除计划'); await settle() })
    expect(api.deletePlan).not.toHaveBeenCalled()
    expect(host.querySelector('[role=alert]')!.textContent).toBe('删除失败，请稍后重试')
  })

  it('067 opens the first plan of a student that was imported while the profile loads', async () => {
    api.refreshCoachStudents.mockResolvedValue(['student', 'b'].map(id => ({ id, display_name: id, status: 'active' })))
    const first = { ...plan('first'), id: 'first', trainee_id: 'b' }
    api.getPlan.mockImplementation(async (id: string) => id === 'first' ? first : plan('other'))
    api.getStudentPlans.mockImplementation(async (id: string) => id === 'b' ? [] : [plan('other')])
    let finish!: () => void
    vi.spyOn(batchApi, 'postItem').mockImplementation(body => new Promise(resolve => {
      finish = () => resolve({ ...body, trainee_id: 'b', plan_id: 'first', id: 'i', created_at: '', assigned_at: null, ended: false })
    }))
    vi.spyOn(batchBrowser, 'browserStore').mockReturnValue({ save: async () => {}, remove: async () => {},
      list: async () => [{ id: 'j', fileId: 'j', filename: 'f', order: Date.now(), student_label: 'B', trainee_id: 'b', parts: [],
        prepared: [{ body: { client_key: 'k', name: '第一份', start_date: '2026-01-05', plan_weeks: 1 } as batchApi.ImportBody }] }] })
    vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
    vi.spyOn(batchApi, 'batchStatus').mockResolvedValue(importAvailable)
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    let profile!: () => void
    api.getStudentOnboarding.mockImplementationOnce(() => new Promise(resolve => { profile = () => resolve(null) }))
    await act(async () => { void api.captureEditorProps.mock.lastCall![0].onSwitchStudent('b'); await settle() })
    api.getStudentPlans.mockResolvedValue([first])
    await act(async () => { finish(); await settle() })
    await act(async () => { profile(); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0].currentPlanId).toBe('first')
  })

  it('067 a waiting tab knows the exercises of plans another tab has just imported', async () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'locks')
    const request = vi.fn(async (_: string, options: LockOptions, run: (lock?: object | null) => Promise<void>) => {
      if (options.ifAvailable) return run(null)
    })
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } })
    try {
      history.replaceState(null, '', '/coach')
      api.getPlan.mockResolvedValue(plan('other'))
      const added = { ...exercise, id: 'added', name: '甲动作', created_by_coach_id: 'coach' }
      api.listExercises.mockResolvedValueOnce([exercise]).mockResolvedValue([exercise, added])
      vi.spyOn(batchApi, 'batchStatus').mockResolvedValue(importAvailable)
      vi.mocked(batchApi.listItems).mockResolvedValue([{ client_key: 'k', id: 'i', name: '旧周期', plan_id: 'history', ended: true, student_label: 'A', trainee_id: 'student', plan_weeks: 1, start_date: '2026-01-05', created_at: '2026-01-01' } as batchApi.ImportItem])
      await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
      await act(async () => clickButton(host, '正在另一个标签页导入'))
      const saved = plan('')
      saved.days[0].exercises[0].exercise_id = added.id
      api.getPlan.mockResolvedValue(saved)
      await act(async () => { clickButton(host.querySelector('.batch-cycle')!, '看计划'); await settle() })
      expect(host.querySelector('.batch-preview')!.textContent).toContain('甲动作')
    } finally {
      if (previous) Object.defineProperty(navigator, 'locks', previous)
      else Reflect.deleteProperty(navigator, 'locks')
    }
  })

  it('067 confirms before signing in again from the error page with unsaved imports', async () => {
    api.getPlan.mockResolvedValue(plan('other')); history.replaceState(null, '', '/coach')
    const fail = async () => { throw new Error('blocked') }
    // Storage is unavailable, so the refused submission exists only in this tab.
    vi.spyOn(batchBrowser, 'browserStore').mockReturnValue({ save: fail, remove: fail, setIntent: fail,
      list: async () => [{ id: 'j', fileId: 'j', filename: 'f', order: Date.now(), student_label: 'B', trainee_id: null, parts: [],
        prepared: [{ body: { client_key: 'x', name: 'x', start_date: '2026-01-05', plan_weeks: 1 } as batchApi.ImportBody }] }] })
    vi.spyOn(batchApi, 'postItem').mockRejectedValue(new ApiException(409, 'IMPORT_ITEM_LIMIT'))
    vi.spyOn(batchApi, 'batchStatus').mockResolvedValue(importAvailable)
    vi.spyOn(batchApi, 'listItems').mockResolvedValue([{ client_key: 'k', id: 'i', name: '导入草稿', plan_id: 'target', student_label: 'A', trainee_id: 'student', plan_weeks: 1, start_date: '2026-01-05', created_at: '2026-01-01' } as batchApi.ImportItem])
    const onLogout = vi.fn()
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={onLogout} />); await settle() })
    await act(async () => clickButton(host, '导入计划'))
    await act(async () => clickButton(host.querySelector('.import-dialog')!, '看计划'))
    api.getPlan.mockRejectedValue(Error('offline'))
    await act(async () => clickButton([...host.querySelectorAll<HTMLElement>('.batch-cycle')].find(row => row.textContent!.includes('导入草稿'))!, '打开'))
    await act(async () => clickButton(host, '退出重登'))
    expect(document.body.textContent).toContain('离开会丢失尚未读完的表格')
    await act(async () => clickButton(document.body, '取消'))
    expect(onLogout).not.toHaveBeenCalled()
    await act(async () => clickButton(host, '退出重登'))
    await act(async () => clickButton(document.body, '离开'))
    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('067 keeps single import mounted if a background plan refresh fails', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('原计划'))
    vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
    vi.spyOn(batchApi, 'batchStatus').mockResolvedValue(importAvailable)
    vi.spyOn(batchApi, 'listItems').mockResolvedValue([])
    let finish!: () => void
    vi.spyOn(batchApi, 'postItem').mockImplementation(body => new Promise(resolve => {
      finish = () => resolve({ ...body, trainee_id:'student', plan_id:'p', id:'i', created_at:'', assigned_at:null, ended:false })
    }))
    vi.spyOn(batchBrowser,'browserStore').mockReturnValue({
      list:async()=>[{id:'j',fileId:'j',filename:'f',order:Date.now(),student_label:'A',trainee_id:'student',parts:[],
        prepared:[{body:{client_key:'k',name:'draft',start_date:'2026-01-05',plan_weeks:1} as batchApi.ImportBody}]}],
      save:async()=>{},remove:async()=>{},
    })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    act(() => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    await act(async () => clickButton(document.querySelector('[role="menu"]')!, '↑ 导入计划'))
    const input = host.querySelector('.import-dialog textarea')
    expect(input).toBeTruthy()
    api.getStudentPlans.mockRejectedValueOnce(Error('offline'))
    await act(async()=>{finish(); await settle()})
    expect(host.querySelector('.import-dialog textarea')).toBe(input)
  })

  it('067 retries opening the exact imported draft after a failed read', async()=>{
    api.getPlan.mockResolvedValue(plan('other')); history.replaceState(null,'','/coach')
    vi.spyOn(batchBrowser,'browserStore').mockReturnValue({list:async()=>[],save:async()=>{},remove:async()=>{}})
    vi.spyOn(batchApi,'batchStatus').mockResolvedValue(importAvailable)
    vi.spyOn(batchApi,'listItems').mockResolvedValue([{client_key:'k', id:'i',name:'导入草稿',plan_id:'target',student_label:'A',trainee_id:'student',plan_weeks:1,start_date:'2026-01-05',created_at:'2026-01-01'} as batchApi.ImportItem])
    await act(async()=>{root.render(<PlanWorkspace me={me} onLogout={vi.fn()}/>);await settle()})
    expect(host.textContent).toContain('导入计划')
    await act(async()=>clickButton(host,'导入计划'))
    await act(async()=>clickButton(host.querySelector('.import-dialog')!,'看计划'))
    api.getPlan.mockClear().mockRejectedValueOnce(Error('offline')).mockResolvedValue({...plan('target'),id:'target'})
    await act(async()=>clickButton(host.querySelector('.batch-cycle')!,'打开'))
    await act(async()=>clickButton(host,'重试'))
    expect(api.getPlan.mock.calls.map(call=>call[0])).toEqual(['target','target'])
  })

  it('054 refreshes an exhausted quota on the next day for the same student', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 21, 23, 59))
    api.getStudentPlans.mockResolvedValue([])
    vi.mocked(planImports.getImportStatus)
      .mockResolvedValueOnce({ ...importAvailable, remaining_today: 0 })
      .mockResolvedValueOnce({ ...importAvailable, remaining_today: 3 })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    await act(async () => clickButton(host, '↑ 从表格导入'))
    expect(host.textContent).toContain('今天还能为 学员 导入 0 次')
    await act(async () => clickButton(host.querySelector('.import-dialog')!, '取消'))
    vi.setSystemTime(new Date(2026, 11, 22, 0, 1))
    await act(async () => clickButton(host, '↑ 从表格导入'))
    expect(host.textContent).toContain('今天还能为 学员 导入 3 次')
    expect(planImports.getImportStatus).toHaveBeenCalledTimes(2)
  })

  it('054 opens import directly from the cycle menu and reuses the updated quota on reopen', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('原计划'))
    vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
    vi.spyOn(planImports, 'outlineImport').mockResolvedValue({
      import_id: 'sheet', sheet: 'Paste', truncated_rows: 0, header_region: null,
      weeks: [{ index: 0, label: 'W1', start_date: null, training_days: 1, region: { r1: 1, r2: 1, c1: 1, c2: 2 } }],
    })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    const open = async () => {
      act(() => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
      await act(async () => clickButton(document.querySelector('[role="menu"]')!, '↑ 从表格导入'))
      expect(host.querySelector('[role="dialog"] h3')?.textContent).toBe('从表格导入')
    }
    await open()
    expect(host.textContent).toContain('今天还能为 学员 导入 1 次')
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: { getData: (type: string) => type === 'text/plain' ? '深蹲\t100' : '' } })
    act(() => { host.querySelector('.import-dialog textarea')!.dispatchEvent(paste) })
    await act(async () => clickButton(host, '开始识别'))
    await act(async () => clickButton(host, '换一个表格'))
    await act(async () => clickButton(host.querySelector('.import-dialog')!, '取消'))
    await open()
    expect(host.textContent).toContain('今天还能为 学员 导入 0 次')
    expect(host.querySelector<HTMLButtonElement>('.import-dialog .primary')?.disabled).toBe(true)
    expect(vi.mocked(planImports.getImportStatus).mock.calls).toEqual([['student']])
  })

  it('054 places import beside new block in the empty state and opens the imported draft', async () => {
    api.getStudentPlans.mockResolvedValue([])
    vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
    const draft = studentPlan({ id: 'imported', studentId: 'student', name: '导入草稿' })
    vi.spyOn(importDialog, 'ImportPlanDialog').mockImplementation(props =>
      <button onClick={() => props.onCreated({ plan: draft, weeks: [], weekdays: [0], exercises: [] })}>创建草稿计划</button>)
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    const create = [...host.querySelectorAll('button')].find(b => b.textContent === '＋ 新建周期')!
    expect(create.nextElementSibling?.textContent).toBe('↑ 从表格导入')
    await act(async () => clickButton(host, '↑ 从表格导入'))
    expect(host.querySelector('form[role="dialog"]')).toBeNull()
    await act(async () => clickButton(host, '创建草稿计划'))
    expect(api.captureEditorProps.mock.lastCall![0]).toMatchObject({ currentPlanId: 'imported', planStatus: 'draft' })
    expect(host.textContent).not.toContain('创建草稿计划')
  })

  it.each(['disabled', 'offline'])('054 hides both import entries when status is %s', async reason => {
    api.realEditor = true
    api.getStudentPlans.mockResolvedValue([])
    if (reason === 'offline') vi.mocked(planImports.getImportStatus).mockRejectedValue(new Error('offline'))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    expect(host.textContent).toContain('＋ 新建周期')
    expect(host.textContent).not.toContain('从表格导入')
    act(() => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    const menu = document.querySelector('[role="menu"]')!
    expect(menu.textContent).toContain('＋ 新建周期')
    expect(menu.textContent).not.toContain('从表格导入')
    expect(planImports.getImportStatus).toHaveBeenCalledOnce()
  })

  it('054 never reuses an earlier student’s status during a switch or after a late response', async () => {
    api.getStudentPlans.mockResolvedValue([])
    api.refreshCoachStudents.mockResolvedValue(['student', 'b', 'c'].map(id => ({ id, display_name: id, status: 'active' })))
    let resolveB!: (status: planImports.ImportStatus) => void
    vi.mocked(planImports.getImportStatus).mockResolvedValueOnce(importAvailable)
      .mockImplementationOnce(() => new Promise(resolve => { resolveB = resolve }))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />); await settle() })
    expect(host.textContent).toContain('↑ 从表格导入')
    await act(async () => { await api.captureEditorProps.mock.lastCall![0].onSwitchStudent('b') })
    expect(host.textContent).not.toContain('从表格导入')
    await act(async () => { await api.captureEditorProps.mock.lastCall![0].onSwitchStudent('c') })
    await act(async () => resolveB(importAvailable))
    expect(host.textContent).not.toContain('从表格导入')
    expect(vi.mocked(planImports.getImportStatus).mock.calls).toEqual([['student'], ['b'], ['c']])
  })

  it.each(['＋ 新建周期', '↑ 从表格导入'])('054 sends expired VIPs to the plan gate from %s', async label => {
    api.getStudentPlans.mockResolvedValue([])
    vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
    vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
      if (String(url).endsWith('/entitlement')) return Response.json({ billingEnforced: true, status: 'expired', daysLeft: 0, boundStudents: 1 })
      if (String(url).endsWith('/tiers')) return Response.json({ tiers: [] })
      throw Error(String(url))
    })
    await act(async () => { root.render(<VipProvider><PlanWorkspace me={me} onLogout={vi.fn()} /></VipProvider>); await settle() })
    await act(async () => { clickButton(host, label); await settle() })
    expect(host.querySelector('dialog.pm')?.textContent).toContain('开通后可继续新建和发布计划')
    expect(host.querySelector('.block-plan-dialog, .import-dialog')).toBeNull()
  })

  async function submitMondayPlan(): Promise<void> {
    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    await act(async () => clickButton(host, '新建周期'))
    const startDate = host.querySelector<HTMLInputElement>('input[type="date"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(startDate, '2026-08-10')
      startDate.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      clickButton(host, '创建周期')
      await settle()
    })
  }

  it.each([true,false])('068 introduces batch import to a coach without students when recognition is %s', async enabled => {
    history.replaceState(null,'','/coach')
    vi.useFakeTimers({toFake:['Date']})
    vi.setSystemTime(new Date('2027-01-02T00:00:00Z'))
    const writes:string[] = []
    vi.spyOn(globalThis,'fetch').mockImplementation(async (url,init) => {
      if (url === '/api/me/intros') return Response.json({seen:[],registered_at:'2020-01-01T00:00:00Z'})
      if (String(url).includes('/plan-imports') && String(url).includes('/status')) return Response.json({enabled,daily_limit:60,remaining_today:60})
      if (init?.method === 'PUT') { writes.push(String(url)); return new Response(null,{status:204}) }
      return url === '/api/coach/plan-templates' ? Response.json([]) : new Response(null,{status:404})
    })
    api.refreshCoachStudents.mockResolvedValue([])
    await act(async () => root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />))
    await act(async () => vi.dynamicImportSettled())
    const intro = host.querySelector<HTMLElement>('dialog[aria-label="新功能"]')
    if (!enabled) { expect(intro).toBeNull(); expect(writes).toEqual([]); return }
    expect(intro?.textContent).toContain('一次全导进来')
    expect(intro?.textContent).not.toContain('1 / 2')
    await act(async () => clickButton(intro!,'去试试'))
    expect(writes).toEqual(['/api/me/intros/coach_web_batch_import'])
  })

  it('068 does not acknowledge the save-template tour when new blocks are blocked', async () => {
    history.replaceState(null,'','/coach')
    vi.useFakeTimers({toFake:['Date']})
    vi.setSystemTime(new Date('2027-01-02T00:00:00Z'))
    const writes:string[] = []
    vi.spyOn(globalThis,'fetch').mockImplementation(async (url,init) => {
      if (url === '/api/me/intros') return Response.json({seen:['coach_web_training_one_rm','coach_web_day_skip'],registered_at:'2020-01-01T00:00:00Z'})
      if (init?.method === 'PUT') writes.push(String(url))
      return url === '/api/coach/plan-templates' ? Response.json([]) : new Response(null,{status:404})
    })
    api.getPlan.mockResolvedValue(plan(''))
    await act(async () => root.render(<VipContext.Provider value={{
      state:{billingEnforced:true,status:'expired',daysLeft:0,boundStudents:1,tier:null,lastTier:null,studentLimit:null,
        until:null,graceUntil:null,trialImports:null,lastDates:{vipUntil:null,trialUntil:null,legacyFreeUntil:null}},
      enforced:true,open:vi.fn(),refresh:vi.fn(),paidVersion:0,overviewVersion:0,
    }}><PlanWorkspace me={me} onLogout={vi.fn()} /></VipContext.Provider>))
    await act(async () => vi.dynamicImportSettled())
    expect(host.querySelector('dialog[aria-label="新功能"]')).toBeNull()
    expect(writes).toEqual([])
  })

  it.each([[true,true,false],[true,false,false],[false,true,false],[false,false,false],[false,false,true],[false,true,true]])(
    '068 chooses an actionable destination with templates=%s, current plan=%s, another plan=%s', async (hasTemplates,hasPlan,other) => {
    const otherPlan = {...plan('other'),id:'plan2',trainee_id:'other'}
    if (other) {
      api.refreshCoachStudents.mockResolvedValue(['student','ended','other'].map(id => ({
        id,display_name:id,status:'active',bond_status:id === 'ended' ? 'ended' : 'active',
      })))
      api.getStudentPlans.mockImplementation(async id => id === 'student' ? hasPlan ? [plan('')] : [] : [otherPlan])
    } else if (!hasPlan) {
      api.getStudentPlans.mockResolvedValue([])
      localStorage.setItem('mpw.lastPlan.student','removed')
    }
    api.realEditor = true
    history.replaceState(null,'','/coach')
    vi.useFakeTimers({toFake:['Date']})
    vi.setSystemTime(new Date(2027,0,2))
    api.getPlan.mockImplementation(async id => id === 'plan2' ? otherPlan : plan(''))
    const writes:string[] = []
    vi.spyOn(globalThis,'fetch').mockImplementation(async (url,init) => {
      if (url === '/api/me/intros') return Response.json({seen:['coach_web_training_one_rm','coach_web_day_skip'],registered_at:'2020-01-01T00:00:00Z'})
      if (init?.method === 'PUT') { writes.push(String(url)); return new Response(null,{status:204}) }
      if (url === '/api/coach/plan-templates') return Response.json(hasTemplates
        ? [{id:'t',name:'方案',weeks_count:1,training_days:[[true,false,false,false,false,false,false]]}] : [])
      return new Response(null,{status:404})
    })
    await act(async () => root.render(<PlanWorkspace onLogout={vi.fn()} me={me}/>))
    await act(async () => vi.dynamicImportSettled())
    const intro = host.querySelector<HTMLElement>('dialog[aria-label="新功能"]')
    if (!hasTemplates && !hasPlan && !other) {
      expect(intro).toBeNull()
      expect(writes).toEqual([])
      return
    }
    expect(intro?.textContent).toContain(hasTemplates ? '点上面的周期' : '点右边的模板')
    await act(async () => clickButton(intro!,'去试试'))
    expect(writes).toEqual(['/api/me/intros/coach_web_block_template'])
    expect(host.textContent).toContain(hasTemplates ? '用模板' : '＋ 新建模板')
    if (!hasTemplates) {
      expect(api.captureEditorProps.mock.lastCall![0].currentPlanId).toBe(hasPlan ? 'plan' : 'plan2')
      await act(async () => clickButton(host,'＋ 新建模板'))
      expect([...host.querySelectorAll('button')].find(b => b.textContent === '从这份计划存为模板…')?.disabled).toBe(false)
    }
    expect(host.querySelector('dialog[aria-label="新功能"]')).toBeNull()
  })

  it.each(['before launch','no students','at launch'])('070 W11 shows and acknowledges the day skip intro once: %s', async scenario => {
    history.replaceState(null,'','/coach')
    vi.useFakeTimers({toFake:['Date']})
    const launch = Date.parse(releases.find(entry => entry.key === 'coach_web_day_skip')!.released)
    vi.setSystemTime(scenario === 'before launch' ? launch - 1 : launch)
    if (scenario === 'no students') api.refreshCoachStudents.mockResolvedValue([])
    api.getStudentPlans.mockResolvedValue([])
    const seen = ['coach_web_block_template','coach_web_batch_import','coach_web_training_one_rm']
    const writes:string[] = []
    vi.spyOn(globalThis,'fetch').mockImplementation(async (url,init) => {
      if (url === '/api/me/intros') return Response.json({seen,registered_at:'2020-01-01T00:00:00Z'})
      if (init?.method === 'PUT') {
        writes.push(String(url))
        seen.push(String(url).split('/').pop()!)
        return new Response(null,{status:204})
      }
      return new Response(null,{status:404})
    })
    const open = async () => {
      await act(async () => root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />))
      await act(async () => vi.dynamicImportSettled())
      return host.querySelector<HTMLElement>('dialog[aria-label="新功能"]')
    }
    const intro = await open()
    expect(writes).toEqual([])
    if (scenario !== 'at launch') { expect(intro).toBeNull(); return }
    expect(intro?.textContent).toContain('跳过训练日')
    await act(async () => clickButton(intro!,'知道了'))
    expect(host.querySelector('dialog[aria-label="新功能"]')).toBeNull()
    expect(writes).toEqual(['/api/me/intros/coach_web_day_skip'])
    act(() => root.render(null))
    expect(await open()).toBeNull()
    expect(writes).toHaveLength(1)
  })

  it('069 introduces training 1RM editing and opens the profile card from "try it"', async () => {
    api.realEditor = true
    history.replaceState(null,'','/coach')
    vi.useFakeTimers({toFake:['Date']})
    vi.setSystemTime(new Date(2027,0,2))
    api.getPlan.mockResolvedValue(plan(''))
    const writes:string[] = []
    vi.spyOn(globalThis,'fetch').mockImplementation(async (url,init) => {
      // The other intros were already seen: only the new one is in play.
      if (url === '/api/me/intros') return Response.json({seen:['coach_web_block_template','coach_web_batch_import','coach_web_day_skip'],registered_at:'2020-01-01T00:00:00Z'})
      if (init?.method === 'PUT') { writes.push(String(url)); return new Response(null,{status:204}) }
      return url === '/api/coach/plan-templates' ? Response.json([]) : new Response(null,{status:404})
    })
    await act(async () => root.render(<PlanWorkspace onLogout={vi.fn()} me={me}/>))
    await act(async () => vi.dynamicImportSettled())
    const intro = host.querySelector<HTMLElement>('dialog[aria-label="新功能"]')
    expect(intro?.textContent).toContain('点训练 1RM 里的数字')
    await act(async () => clickButton(intro!,'去试试'))
    await act(async () => vi.dynamicImportSettled())
    expect(writes).toEqual(['/api/me/intros/coach_web_training_one_rm'])
    expect(host.querySelector('dialog[aria-label="新功能"]')).toBeNull()
    expect(document.querySelector('.student-profile-card')).not.toBeNull()
    // Keyboard starts on the name, so Tab walks into the card.
    expect(document.activeElement).toBe(host.querySelector('[data-student-profile-trigger]'))
    // The request is spent: closing the card and coming back does not reopen it.
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})) })
    expect(document.querySelector('.student-profile-card')).toBeNull()
    await act(async () => { clickNav(host,'总览'); await settle() })
    await act(async () => { clickNav(host,'计划工作台'); await settle() })
    expect(document.querySelector('.student-profile-card')).toBeNull()
  })

  it.each(['edit','tour','payment','results','recovery','new','none','offline'])('068 defers on %s without acknowledging or interrupting later', async reason => {
    api.realEditor = true
    vi.useFakeTimers({toFake:['Date']})
    vi.setSystemTime(new Date(2027,0,2))
    api.getPlan.mockResolvedValue(plan(''))
    if (reason === 'none') api.refreshCoachStudents.mockResolvedValue([])
    if (reason === 'recovery') {
      const { saveDraftMirror,editorMirrorContent } = await import('../plan-editor/draftMirror')
      const { mapPlanToWeeks } = await import('../plan-editor/mapping')
      saveDraftMirror('plan',editorMirrorContent(mapPlanToWeeks(plan('本机未保存'),new Map()),'2026-01-05'))
    }
    const writes:string[] = []
    let finish!: (r: Response) => void
    const account = new Promise<Response>(resolve => { finish = resolve })
    const http = vi.spyOn(globalThis,'fetch').mockImplementation(async (url,init) => {
      if (url === '/api/me/intros') return account
      if (init?.method === 'PUT') writes.push(String(url))
      return url === '/api/coach/plan-templates' ? Response.json([]) : new Response(null,{status:404})
    })
    const modal = document.createElement('dialog')
    if (reason === 'payment' || reason === 'results') {
      if (reason === 'payment') modal.open = true
      else modal.setAttribute('role','dialog')
      document.body.appendChild(modal)
      onTestFinished(() => modal.remove())
    }
    await act(async () => root.render(<PlanWorkspace onLogout={vi.fn()} me={me} tourPending={reason==='tour'}/>))
    if (reason === 'edit') host.dispatchEvent(new Event('input',{bubbles:true}))
    if (reason === 'recovery') expect(host.querySelector('[data-testid=draft-mirror-banner]')).not.toBeNull()
    if (reason === 'edit' || reason === 'offline') expect(http.mock.calls.some(([path]) => path === '/api/me/intros')).toBe(true)
    await act(async () => {
      finish(reason === 'offline' ? new Response(null,{status:404}) :
        Response.json({seen:[],registered_at:reason === 'new' ? '2027-01-01T01:00:00Z' : '2020-01-01T00:00:00Z'}))
      await vi.dynamicImportSettled()
    })
    modal.remove()
    await act(async () => vi.dynamicImportSettled())
    expect(host.querySelector('dialog[aria-label="新功能"]')).toBeNull()
    expect(writes).toEqual([])
  })

  async function openTemplateCreation(failDetail = false, beforeDetail?: Promise<void>) {
    api.getStudentPlans.mockResolvedValue([])
    const training_days = Array.from({length:6}, () => [false,true,false,true,false,false,false])
    const summary = {id:'t', name:'方案A', weeks_count:6, updated_at:'2026-12-01', training_days}
    const sets = Array.from({length:3}, (_,i) => ({set_number:i+1, target_reps:12, target_reps_max:null,
      set_type:'working', load_mode:null, target_pct:null, target_rpe:null}))
    const weeks = training_days.map(() => ({days:[2,4].map(day_of_week => ({day_of_week,exercises:[
      {exercise_id:'exercise', sort_order:0, is_main_lift:false, needs_review:day_of_week===4, sets},
    ]}))}))
    vi.spyOn(globalThis,'fetch').mockImplementation(async url => {
      if (url === '/api/coach/plan-templates') return Response.json([summary])
      if (url === '/api/coach/plan-templates/t' && !failDetail) {
        await beforeDetail
        return Response.json({...summary,content:{weeks}})
      }
      return new Response(null,{status:404})
    })
    await act(async () => root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />))
    await act(async () => clickButton(host,'新建周期'))
    const dialog = host.querySelector<HTMLElement>('.block-plan-dialog')!
    await act(async () => clickButton(dialog,'方案A'))
    return dialog
  }

  it('066 discards a template fetched after switching students', async () => {
    api.refreshCoachStudents.mockResolvedValue(['student','other'].map(id => ({id,display_name:id,status:'active'})))
    let release!:() => void
    const dialog = await openTemplateCreation(false,new Promise<void>(resolve => { release = resolve }))
    api.createPlan.mockRejectedValue(new ApiException(400,'STALE'))
    await act(async () => clickButton(dialog,'创建周期'))
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid=switch-other]')!.click())
    await act(async () => release())
    expect(api.createPlan).not.toHaveBeenCalled()
    expect(host.querySelector('[data-testid=current-student]')?.textContent).toBe('other')
  })

  it('066 reads template details before creating any draft', async () => {
    const dialog = await openTemplateCreation(true)
    await act(async () => clickButton(dialog,'创建周期'))
    expect(dialog.querySelector('[role=alert]')?.textContent).toContain('模板')
    expect(api.createPlan).not.toHaveBeenCalled()
    expect(api.createPlanGroup).not.toHaveBeenCalled()
    expect(dialog.isConnected).toBe(true)
  })

  it('066 attributes immediate publication to a template while creating a coach plan', async () => {
    api.realEditor = true
    const dialog = await openTemplateCreation()
    let draft:PlanWithChildren
    api.createPlan.mockImplementation(async body => (draft = {...plan(''),...body,id:'new',days:[]}))
    api.getPlan.mockImplementation(async () => draft)
    api.reconcilePlan.mockImplementationOnce(async (_id,weeks) => {
      draft = {...draft,days:plan('ready').days}
      return {weeks}
    })
    measurement.mockClear()
    await act(async () => clickButton(dialog,'创建周期'))
    expect(api.createPlan).toHaveBeenCalledWith(expect.objectContaining({source:'coach'}))
    api.publishPlan.mockResolvedValue({...draft!,status:'published'})
    await act(async () => clickButton(host,'发布给学员'))
    for (const key of ['plan_start','publish']) {
      expect(measurement).toHaveBeenCalledWith(key,'click',expect.objectContaining({plan_id:'new',source:'template'}))
    }
  })

  it.each([false,true])('066 creates a full 12-week template within the backend body limits with review=%s', async review => {
    const training_days = Array.from({length:12}, () => [true,true,true,true,true,false,false])
    const summary = {id:'big',name:'长模板',weeks_count:12,updated_at:'2026-12-01',training_days}
    const sets = Array.from({length:6},(_,i) => ({set_number:i+1,target_reps:12,target_reps_max:null,
      set_type:'working',load_mode:null,target_pct:null,target_rpe:null}))
    const weeks = training_days.map((_,w) => ({days:[1,2,3,4,5].map(day_of_week => ({day_of_week,
      exercises:Array.from({length:10},(_,sort_order) => ({exercise_id:'exercise',sort_order,
        is_main_lift:false,needs_review:review && !w && day_of_week===1 && !sort_order,sets})),
    }))}))
    api.getStudentPlans.mockResolvedValue([])
    vi.spyOn(globalThis,'fetch').mockImplementation(async url => {
      if (url === '/api/coach/plan-templates') return Response.json([summary])
      if (url === '/api/coach/plan-templates/big') return Response.json({...summary,content:{weeks}})
      return new Response(null,{status:404})
    })
    await act(async () => root.render(<PlanWorkspace onLogout={vi.fn()} me={me}/>))
    await act(async () => clickButton(host,'新建周期'))
    const dialog = host.querySelector<HTMLElement>('.block-plan-dialog')!
    await act(async () => clickButton(dialog,'长模板'))
    const real = await vi.importActual<typeof import('../plan-editor/reconcile')>('../plan-editor/reconcile')
    api.reconcilePlan.mockImplementation(real.reconcilePlan)
    let draft: PlanWithChildren
    api.createPlan.mockImplementation(async body => (draft = {...plan(''),...body,id:'draft',days:[],rest_days_enabled:true}))
    api.getPlan.mockImplementation(async () => draft)
    const versions:string[] = []
    const bytes = (value:unknown) => new TextEncoder().encode(JSON.stringify(value)).length
    api.batchDays.mockImplementation(async (_,body) => {
      versions.push(draft.updated_at)
      if (bytes(body) > 5*1024*1024) throw new ApiException(413,'PAYLOAD_TOO_LARGE')
      const days = body.upsert_days.map((day:PlanWithChildren['days'][number]) => {
        const id = day.week_number+'-'+day.day_of_week
        return {...day,id,exercises:day.exercises.map((ex,j) => ({...ex,id:id+'-'+j}))}
      })
      return draft = {...draft,updated_at:new Date(versions.length*1000).toISOString(),days:[...draft.days,...days]}
    })
    await act(async () => clickButton(dialog,'创建周期'))
    expect(api.createPlan).toHaveBeenCalledOnce()
    const batches = api.batchDays.mock.calls.map(([,body]) => body)
    expect(batches.map(body => body.expected_updated_at)).toEqual(versions)
    const exercises = draft!.days.flatMap(day => day.exercises)
    expect(new Set(draft!.days.filter(day => day.exercises.length).map(day => day.id)).size).toBe(60)
    expect(exercises).toHaveLength(600)
    expect(exercises.flatMap(ex => ex.sets)).toHaveLength(review ? 3594 : 3600)
    expect(api.putPendingRevision).toHaveBeenCalledTimes(review ? 1 : 0)
    if (review) {
      const snapshot = api.putPendingRevision.mock.calls[0][1].content
      expect(bytes(snapshot)).toBeGreaterThan(1024*1024)
      expect(bytes(snapshot)).toBeLessThan(8*1024*1024)
      expect(snapshot.weeks[0].days[0].rows[0].importDoubts).toEqual(['inferred'])
    }
    expect(dialog.isConnected).toBe(false)
    expect(api.captureEditorProps.mock.lastCall![0].currentPlanId).toBe('draft')
  })

  it('066 opens the draft and warns once when only the weekday pattern fails', async () => {
    const dialog = await openTemplateCreation()
    let draft:PlanWithChildren
    api.createPlan.mockImplementation(async body => (draft = {...plan(''),...body,id:'large',days:[]}))
    api.getPlan.mockImplementation(async () => draft)
    const set = localStorage.setItem
    vi.spyOn(localStorage,'setItem').mockImplementation((key,value) => {
      if (key.includes('weekdays')) throw new DOMException('full','QuotaExceededError')
      set(key,value)
    })
    await act(async () => clickButton(dialog,'创建周期'))
    expect(api.putPendingRevision).toHaveBeenCalledOnce()
    expect(promptText()).toContain('星期规律')
    await acknowledge()
    expect(dialog.isConnected).toBe(false)
    expect(api.captureEditorProps.mock.lastCall![0].currentPlanId).toBe('large')
    expect(api.createPlan).toHaveBeenCalledOnce()
  })

  it.each(['single','group','old','ambiguous','partial','split','filled'])('066 checks the whole set after a lost %s creation response', async scenario => {
    const dialog = await openTemplateCreation()
    const group = ['group','partial','split','filled'].includes(scenario)
    if (group) {
      act(() => clickButton(dialog,'再加一个周期'))
      act(() => clickButton(dialog,'方案A'))
      const input = dialog.querySelector<HTMLInputElement>('label input')!
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'备赛')
        input.dispatchEvent(new Event('input',{bubbles:true}))
      })
    }
    let drafts:PlanWithChildren[] = []
    const old = {...plan(''),id:'old',name:'方案A',plan_weeks:6,days:[]}
    api.getStudentPlans.mockImplementation(async () => [old,...drafts])
    const create = group ? api.createPlanGroup : api.createPlan
    create.mockImplementation(async body => {
      const bodies:PlanResponse[] = group ? body.plans : [body]
      old.start_date = bodies[0].start_date
      drafts = bodies.map((block,i) => ({...plan(''),...block,id:'new'+i,days:[],
        group:group ? {id:scenario==='split' ? 'g'+i : 'g',name:'备赛',position:i+1,size:2} : null}))
      if (scenario === 'old') drafts = []
      if (scenario === 'partial') drafts.pop()
      if (scenario === 'ambiguous') drafts.push({...drafts[0],id:'other'})
      if (scenario === 'filled') drafts[1].days = plan('foreign').days
      throw Error('lost confirmation')
    })
    api.getPlan.mockImplementation(async id => [old,...drafts].find(d => d.id === id))
    await act(async () => clickButton(dialog,group ? '创建 2 个周期' : '创建周期'))
    expect(create).toHaveBeenCalledOnce()
    if (scenario === 'single' || scenario === 'group') {
      expect(api.reconcilePlan.mock.calls.map(([id]) => id)).toEqual(drafts.map(d => d.id))
      expect(api.captureEditorProps.mock.lastCall![0].currentPlanId).toBe('new0')
    } else {
      expect(api.reconcilePlan).not.toHaveBeenCalled()
      expect(api.putPendingRevision).not.toHaveBeenCalled()
      expect(promptText()).toContain('周期菜单')
      await acknowledge()
    }
  })

  it.each(['published','changed','snapshot','conflict'])('066 stops before overwriting a %s draft', async reason => {
    const dialog = await openTemplateCreation()
    const real = await vi.importActual<typeof import('../plan-editor/reconcile')>('../plan-editor/reconcile')
    api.reconcilePlan.mockImplementation(real.reconcilePlan)
    let draft:PlanWithChildren
    api.createPlan.mockImplementation(async body => (draft = {...plan(''),...body,id:'draft',days:[]}))
    api.getPlan.mockImplementation(async () => draft)
    api.batchDays.mockImplementation(async () => {
      if (reason === 'conflict') throw new ApiException(409,'PLAN_VERSION_CONFLICT')
      if (reason === 'published') throw Error('lost response')
      return draft = {...draft, updated_at:'2026-01-02T00:00:00Z',days:plan('').days}
    })
    if (reason === 'changed' || reason === 'snapshot') api.putPendingRevision.mockRejectedValueOnce(Error('offline'))
    await act(async () => clickButton(dialog,'创建周期'))
    if (reason !== 'conflict') {
      expect(dialog.querySelector('[role=alert]')?.textContent).toContain('方案A')
      if (reason === 'published') draft = {...draft!,status:'published'}
      if (reason === 'changed') draft = {...draft!,updated_at:'2026-01-03T00:00:00Z'}
      if (reason === 'snapshot') api.getPendingRevision.mockResolvedValue({content_hash:'another-window'})
      await act(async () => clickButton(dialog,'重试'))
    }
    expect(api.batchDays).toHaveBeenCalledOnce()
    expect(api.putPendingRevision).toHaveBeenCalledTimes(['changed','snapshot'].includes(reason) ? 1 : 0)
    expect(promptText()).toContain('周期菜单')
    expect(api.createPlan).toHaveBeenCalledOnce()
    expect(api.batchDays.mock.calls[0][1].expected_updated_at).toBe('2026-01-01T00:00:00Z')
    await acknowledge()
  })

  it.each([5,8])('066 resumes the same %i-week draft after a snapshot write fails', async count => {
    const dialog = await openTemplateCreation()
    const real = await vi.importActual<typeof import('../plan-editor/reconcile')>('../plan-editor/reconcile')
    api.reconcilePlan.mockImplementation(real.reconcilePlan)
    let draft: PlanWithChildren
    api.createPlan.mockImplementation(async body => (draft = {...plan(''),...body,id:'draft',days:[],rest_days_enabled:true}))
    api.getPlan.mockImplementation(async () => draft)
    api.batchDays.mockImplementation(async (_,body) => (draft = {...draft, days:body.upsert_days.map(
      (day:PlanWithChildren['days'][number],i:number) => ({...day,id:'d'+i,
        exercises:day.exercises.map((ex,j) => ({...ex,id:'e'+i+'-'+j}))}))}))
    api.putPendingRevision.mockRejectedValueOnce(Error('offline'))
    for (let i=0;i<Math.abs(count-6);i++) act(() => clickButton(dialog.querySelector('.cycle-step')!,count===5?'−':'＋'))
    await act(async () => clickButton(dialog,'创建周期'))
    expect(api.createPlan).toHaveBeenCalledWith(expect.objectContaining({source:'coach',anchor_weekday:2,plan_weeks:count}))
    expect(dialog.querySelector('[role=alert]')?.textContent).toContain('方案A')
    await act(async () => clickButton(dialog,'重试'))
    expect(api.createPlan).toHaveBeenCalledOnce()
    expect(api.publishPlan).not.toHaveBeenCalled()
    expect(api.putPendingRevision.mock.calls.map(([id]) => id)).toEqual(['draft','draft'])
    expect(api.putPendingRevision.mock.lastCall![1].content.weeks[0].days[2].rows[0].importDoubts).toEqual(['inferred'])
    const days = api.batchDays.mock.calls[0][1].upsert_days
    expect(days).toHaveLength(count*2)
    expect(days[0].exercises[0].sets.map((set:{load_mode:string}) => set.load_mode)).toEqual(Array(3).fill('free_weight'))
    expect(days.slice(12).map((d:{week_number:number;day_of_week:number;is_rest:boolean;exercises:unknown[]}) =>
      [d.week_number,d.day_of_week,d.is_rest,d.exercises])).toEqual(count===5 ? [] : [[7,1,false,[]],[7,3,false,[]],[8,1,false,[]],[8,3,false,[]]])
    expect(localStorage.getItem('meetpr.plan-editor.weekdays.draft')).toBe('[1,3]')
    expect(dialog.isConnected).toBe(false)

    // Server tree may have zero-set placeholders. Both reloads must show the
    // actual prescription and review flag without asking to restore a copy.
    api.realEditor = true
    api.getStudentPlans.mockImplementation(async () => [draft])
    const snapshot = api.putPendingRevision.mock.lastCall![1]
    api.getPendingRevision.mockResolvedValue({plan_id:'draft',version:snapshot.version,
      content_hash:snapshot.contentHash,content:snapshot.content,saved_at:'2026-06-01T00:00:00Z'})
    for (const pass of [1,2]) {
      localStorage.removeItem('meetpr.planEditor.draftMirror.draft')
      await act(async () => root.render(<PlanWorkspace key={pass} onLogout={vi.fn()} me={me}/>))
      expect(host.querySelector('[data-testid=draft-mirror-banner]')).toBeNull()
      expect(host.querySelectorAll('[data-import-doubt=true]').length).toBe(Math.min(count,6))
    }
    await act(async () => root.render(null))
  })

  it('066 retries only the unfinished draft in a mixed group, including blank training days', async () => {
    const dialog = await openTemplateCreation()
    act(() => clickButton(dialog,'再加一个周期'))
    act(() => clickButton(dialog,'方案A'))
    act(() => clickButton(dialog,'再加一个周期'))
    for (const [selector,value] of [['label input','备赛'],['[aria-label="周期名 3"]','空白']]) {
      const input = dialog.querySelector<HTMLInputElement>(selector)!
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value)
        input.dispatchEvent(new Event('input',{bubbles:true}))
      })
    }
    const drafts = new Map<string,PlanWithChildren>()
    api.createPlanGroup.mockImplementation(async ({plans}:{plans:PlanResponse[]}) => {
      plans.forEach((body,i) => drafts.set('b'+i,{...plan(''),...body,id:'b'+i,days:[],rest_days_enabled:true}))
      return {plans:[...drafts.values()].reverse()}
    })
    api.getPlan.mockImplementation(async id => drafts.get(id))
    api.batchDays.mockImplementation(async id => ({...drafts.get(id),days:plan('').days}))
    api.reconcilePlan.mockImplementationOnce(async (_,weeks) => ({weeks})).mockRejectedValueOnce(Error('offline'))
    await act(async () => clickButton(dialog,'创建 3 个周期'))
    expect(api.createPlanGroup).toHaveBeenCalledOnce()
    expect(api.createPlan).not.toHaveBeenCalled()
    expect(dialog.querySelector('[role=alert]')?.textContent).toContain('方案A')
    expect(dialog.querySelector('[role=alert]')?.textContent).not.toContain('空白')
    localStorage.setItem('meetpr.plan-editor.weekdays.b0','[1,4]')
    await act(async () => clickButton(dialog,'重试'))
    expect(localStorage.getItem('meetpr.plan-editor.weekdays.b0')).toBe('[1,4]')
    expect(api.createPlanGroup).toHaveBeenCalledOnce()
    expect(api.reconcilePlan.mock.calls.map(([id]) => id)).toEqual(['b0','b1','b1'])
    expect(api.batchDays.mock.calls.map(([id]) => id)).toEqual(['b2'])
    expect(api.captureEditorProps.mock.lastCall![0].currentPlanId).toBe('b0')
  })

  it.each([false,true])('creates three consecutive drafts once and keeps them after a day-write failure=%s', async fails => {
    api.getStudentPlans.mockResolvedValue([])
    const names = ['新周期','力量','巅峰']
    const starts = ['2026-09-28','2026-10-26','2026-11-23']
    const drafts = starts.map((start,i) => ({...plan('group'), id:'draft'+i, name:names[i], start_date:start, plan_weeks:4, days:[], rest_days_enabled:true}))
    api.createPlanGroup.mockResolvedValue({group:{id:'g',name:'备赛'},plans:drafts})
    api.getPlan.mockImplementation(async id => drafts.find(d => d.id === id))
    api.batchDays.mockImplementation(async id => {
      if (fails && id === 'draft1') throw Error('offline')
      return {...drafts.find(d => d.id === id), days:plan('days').days}
    })
    await act(async () => {root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle()})
    await act(async () => clickButton(host,'新建周期'))
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    for (let i=0;i<2;i++) act(() => clickButton(dialog,'再加一个周期'))
    const fill = (input: HTMLInputElement, value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value)
      input.dispatchEvent(new Event(input.type === 'date' ? 'change' : 'input',{bubbles:true}))
    })
    fill(dialog.querySelector('label input')!, '备赛')
    fill(dialog.querySelector('input[aria-label="周期名 2"]')!,names[1])
    fill(dialog.querySelector('input[aria-label="周期名 3"]')!,names[2])
    act(() => clickButton(dialog,'倒推到比赛日'))
    fill(dialog.querySelector('input[type="date"]')!, '2026-12-16')
    await act(async () => {clickButton(dialog,'创建 3 个周期'); await settle()})
    expect(api.createPlanGroup.mock.calls).toEqual([[{trainee_id:'student',name:'备赛',plans:starts.map((start,i) => ({
      start_date:start, end_date:['2026-10-25','2026-11-22','2026-12-20'][i], name:names[i],plan_weeks:4,anchor_weekday:1,
    }))}]])
    expect(api.createPlan).not.toHaveBeenCalled()
    expect(api.batchDays.mock.calls.map(([id]) => id)).toEqual(drafts.map(d => d.id))
    expect(api.captureEditorProps.mock.lastCall![0].currentPlanId).toBe('draft0')
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    if (fails) expect(promptText()).toContain('力量')
    else expect(host.textContent).toContain('已建 3 个草稿周期')
  })

  it('sends the selected D1 weekday in the create-plan request', async () => {
    const created = studentPlan({ id: 'new-plan', studentId: 'student', name: '新周期', startDate: '2026-08-10' })
    api.getStudentPlans.mockResolvedValue([])
    api.createPlan.mockResolvedValue(created)
    api.getPlan.mockResolvedValue(created)

    await submitMondayPlan()

    expect(api.createPlan).toHaveBeenCalledTimes(1)
    expect(api.createPlan).toHaveBeenCalledWith(expect.objectContaining({
      start_date: '2026-08-10',
      plan_weeks: 4,
      anchor_weekday: 1,
    }))
    expect(api.patchPlan).not.toHaveBeenCalled()
    expect(JSON.parse(window.localStorage.getItem('meetpr.plan-editor.weekdays.new-plan')!)).toEqual([0, 2, 4, 5])
  }, 15_000)

  it.each([true])('creates the selected empty training days in the new draft tree (retry=%s)', async retry => {
    const created = { ...studentPlan({ id: 'training-draft', studentId: 'student', name: '新周期', startDate: '2026-08-10' }), plan_weeks: 4 }
    api.getStudentPlans.mockResolvedValue([])
    api.createPlan.mockResolvedValue(created)
    api.getPlan.mockResolvedValue({ ...created, rest_days_enabled: true })
    api.batchDays.mockResolvedValue({ ...created, rest_days_enabled: true })
    if (retry) api.getPlan.mockRejectedValueOnce(new Error('offline'))
    await submitMondayPlan()
    if (retry) await act(async () => { clickButton(host, '重试'); await settle() })
    expect(api.createPlan).toHaveBeenCalledOnce()
    expect(api.batchDays).toHaveBeenCalledOnce()
    const [id, body] = api.batchDays.mock.calls[0]
    expect(id).toBe(created.id)
    expect(body.expected_updated_at).toBe(created.updated_at)
    expect(body.upsert_days.map((day: { week_number: number; day_of_week: number }) => [day.week_number, day.day_of_week]))
      .toEqual([1,2,3,4].flatMap(week => [1,3,5,6].map(day => [week,day])))
  })

  it('falls back to legacy create then patches the weekday when create validation rejects anchor_weekday', async () => {
    const created = studentPlan({ id: 'legacy-plan', studentId: 'student', name: '新周期', startDate: '2026-08-10' })
    api.getStudentPlans.mockResolvedValue([])
    api.createPlan
      .mockRejectedValueOnce(new ApiException(400, 'VALIDATION_ERROR', {
        issues: [{ path: ['body', 'anchor_weekday'], message: 'unexpected field' }],
      }))
      .mockResolvedValueOnce(created)
    api.patchPlan.mockResolvedValue({ ...created, anchor_weekday: 1 })
    api.getPlan.mockResolvedValue({ ...created, anchor_weekday: 1 })

    await submitMondayPlan()

    expect(api.createPlan).toHaveBeenCalledTimes(2)
    expect(api.createPlan.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ anchor_weekday: 1 }))
    expect(api.createPlan.mock.calls[1]?.[0]).not.toHaveProperty('anchor_weekday')
    expect(api.patchPlan).toHaveBeenCalledWith('legacy-plan', { anchor_weekday: 1 })
  }, 15_000)

  it('re-fetches the current plan and mounts the editor from the latest server weeks', async () => {
    api.getPlan
      .mockResolvedValueOnce(plan('加载时快照'))
      .mockResolvedValueOnce(plan('服务端最新备注'))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('加载时快照')

    await act(async () => {
      clickButton(host, '动作库')
      await settle()
    })
    expect(host.querySelector('[data-testid="editor-note"]')).toBeNull()

    await act(async () => {
      clickButton(host, '计划工作台')
      await settle()
    })

    expect(api.getPlan).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('服务端最新备注')
  }, 15_000)

  it('discards an exercise command when the editor leave guard cancels navigation', async () => {
    api.getPlan.mockResolvedValue(plan('未保存编辑'))
    api.guardLeave.mockResolvedValue(false)

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.coach-search-shell')?.click()
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    const search = host.querySelector<HTMLInputElement>('[aria-label="搜索命令"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, '深蹲')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(1)
    expect(host.querySelector('[role="option"]')?.textContent).toContain('深蹲')
    await act(async () => {
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
    })

    expect(api.guardLeave).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-testid="editor-note"]')).not.toBeNull()

    api.guardLeave.mockResolvedValue(true)
    await act(async () => {
      clickButton(host, '动作库')
      await settle()
    })
    expect(host.querySelector('[data-testid="command-exercise"]')?.textContent).toBe('')
  }, 15_000)

  it.each(['board', 'requests', null])('019 R1 always starts in planning without persisting navigation: %s', async stored => {
    if (stored) localStorage.setItem('mpw.coachView', stored)
    api.getPlan.mockResolvedValue(plan('启动计划'))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(host.querySelector('.coach-nav-item.active')?.textContent).toContain('计划工作台')
    await act(async () => { clickNav(host, '总览'); await settle() })
    expect(localStorage.getItem('mpw.coachView')).toBe(stored)
  })

  it.each(['card', 'switcher', 'command', 'same-student command'])('019 R1 marks only an explicitly opened student plan: %s', async entry => {
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student', display_name: '学员', status: 'active', evaluation: null },
      { id: 'second', display_name: '乙', status: 'active', evaluation: null },
    ])
    const second = { ...plan('乙计划'), id: 'second-plan', trainee_id: 'second' }
    api.getStudentPlans.mockImplementation(async id => [id === 'second' ? second : plan('首个计划')])
    api.getPlan.mockImplementation(async id => id === 'second-plan' ? second : plan('首个计划'))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(host.querySelector('[data-testid="current-student"]')?.textContent).toBe('student')
    expect(api.markPlanViewed).not.toHaveBeenCalled()
    const target = entry === 'same-student command' ? 'student' : 'second'
    if (entry === 'switcher') {
      await act(async () => { host.querySelector<HTMLButtonElement>('[data-testid="switch-second"]')!.click(); await settle() })
    } else if (entry.includes('command')) {
      await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })); await settle() })
      const search = host.querySelector<HTMLInputElement>('[aria-label="搜索命令"]')!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, target === 'second' ? '乙' : '学员')
        search.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => { search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle() })
    } else {
      await act(async () => { clickNav(host, '总览'); await settle() })
      await act(async () => { clickButton([...host.querySelectorAll<HTMLElement>('[data-category=schedule] .trow')].find(row => row.querySelector('.tn')?.textContent === '乙')!, '去排'); await settle() })
    }
    expect(host.querySelector('[data-testid="current-student"]')?.textContent).toBe(target)
    expect(api.markPlanViewed).toHaveBeenCalledTimes(1)
    expect(api.markPlanViewed).toHaveBeenCalledWith(target)
  })

  it('opens an ended student from the wall in a read-only editor',async()=>{
    vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
    const history={...plan('历史计划','published'),id:'archive',trainee_id:'alumnus'}
    api.refreshCoachStudents.mockResolvedValue([{ id:'alumnus',display_name:'老学员',bond_status:'ended',ended_at:'2026-10-11',status:'active',evaluation:null }])
    api.getStudentPlans.mockResolvedValue([history])
    api.getPlan.mockResolvedValue(history)
    await act(async()=>{root.render(<PlanWorkspace me={me} onLogout={()=>{}}/>);await settle()})
    await act(async()=>{clickNav(host,'总览');await settle()})
    await act(async()=>host.querySelector<HTMLButtonElement>('.ended-head button')!.click())
    await act(async()=>{host.querySelector<HTMLButtonElement>('.erow')!.click();await settle()})
    expect(api.captureEditorProps.mock.lastCall![0]).toMatchObject({currentStudentId:'alumnus',readOnly:true,currentPlanId:'archive'})
    expect(api.captureEditorProps.mock.lastCall![0].onNewPlan).toBeUndefined()
    expect(api.captureEditorProps.mock.lastCall![0].onImportPlan).toBeUndefined()
  })

  it('049 measures a usable workspace and actual invite copy without sending the code', async () => {
    measurement.mockClear()
    api.getPlan.mockResolvedValue(plan('邀请缓存'))
    api.getInviteCodes.mockResolvedValue([{ code: 'INVITE', type: 'personal_permanent', revoked_at: null }])
    const clipboard = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: clipboard }, configurable: true })
    onTestFinished(() => { Reflect.deleteProperty(navigator, 'clipboard') })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(measurement).toHaveBeenCalledWith('ready', 'success', expect.objectContaining({ active_ms: expect.any(Number) }))
    await act(async () => { clickNav(host, '总览'); await settle() })
    expect(measurement.mock.calls.some(([k]) => k === 'invite_copy')).toBe(false)
    await act(async () => { host.querySelector<HTMLButtonElement>('.overview-invitation-actions button')!.click(); await settle() })
    expect(clipboard).toHaveBeenCalledTimes(1)
    expect(measurement.mock.calls.filter(([k]) => k === 'invite_copy')).toEqual([
      ['invite_copy', 'click', {operation_id:'operation'}],
      ['invite_copy', 'success', {operation_id:'operation'}],
    ])
  })

  it('019 R1 caches invitation requests across overview visits within one workspace session', async () => {
    api.getPlan.mockResolvedValue(plan('邀请缓存'))
    api.getInviteCodes.mockResolvedValue([{ code: 'INVITE', type: 'personal_permanent', revoked_at: null }])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(api.meRequest).not.toHaveBeenCalled()
    for (let visit = 0; visit < 2; visit++) {
      await act(async () => { clickNav(host, '总览'); await settle() })
      expect(host.querySelector('.overview-invitation')?.textContent).toContain('INVITE')
      await act(async () => { clickNav(host, '计划工作台'); await settle() })
    }
    expect(api.meRequest).toHaveBeenCalledTimes(1)
    expect(api.getInviteCodes).toHaveBeenCalledTimes(1)
    expect(api.publicInvite).toHaveBeenCalledTimes(1)
    await act(async () => { root.render(<PlanWorkspace key="new-session" me={me} onLogout={() => {}} />); await settle() })
    await act(async () => { clickNav(host, '总览'); await settle() })
    expect(api.meRequest).toHaveBeenCalledTimes(2)
    expect(api.getInviteCodes).toHaveBeenCalledTimes(2)
    expect(api.publicInvite).toHaveBeenCalledTimes(2)
  })

  it('033 visits all five tour targets and saves completion before closing', async () => {
    api.refreshCoachStudents.mockResolvedValue([])
    await act(async () => { root.render(<PlanWorkspace me={me} tourPending onLogout={() => {}} />); await settle() })
    const headings = ['总览', '计划工作台', '动作库', '追踪', '先邀请学员']
    for (let i = 0; i < headings.length; i++) {
      const tour = host.querySelector('[role="dialog"][aria-label="首次引导"]')!
      expect(tour?.querySelector('h3')?.textContent).toBe(headings[i])
      if (i === 0) expect(tour.querySelector('p')?.textContent).toBe('一眼看清所有学员的进度。')
      expect(tour.textContent).toContain(`${i + 1} / 5`)
      expect(host.querySelector('.coach-nav-item[aria-current=page]')?.textContent).toContain(i === 4 ? '总览' : headings[i])
      if (i === 4) expect(host.querySelector('.overview-page .overview-invite')).not.toBeNull()
      const next = [...tour.querySelectorAll('button')].find(b => b.textContent === (i === 4 ? '完成' : '下一步'))!
      await act(async () => { next.click(); await settle() })
    }
    expect(api.meRequest.mock.calls.filter(([path]) => path === '/coach/tour/complete')).toHaveLength(1)
    expect(host.querySelector('[aria-label="首次引导"]')).toBeNull()
    await act(async () => { root.render(<PlanWorkspace key="later-session" me={me} tourPending={false} onLogout={() => {}} />); await settle() })
    expect(host.querySelector('[aria-label="首次引导"]')).toBeNull()
  })

  it('033 lets a coach retry a failed skip and closes after the server acknowledges it', async () => {
    api.refreshCoachStudents.mockResolvedValue([])
    await act(async () => { root.render(<PlanWorkspace me={me} tourPending onLogout={() => {}} />); await settle() })
    const skip = () => [...host.querySelectorAll('button')].find(b => b.textContent === '跳过')!
    api.meRequest.mockRejectedValueOnce(new Error('offline'))
    await act(async () => { skip().click(); await settle() })
    expect(host.querySelector('[aria-label="首次引导"] [role="alert"]')).not.toBeNull()
    await act(async () => { skip().click(); await settle() })
    expect(host.querySelector('[aria-label="首次引导"]')).toBeNull()
  })

  it('019 R1 retries failed invitations and caches the successful retry', async () => {
    api.getPlan.mockResolvedValue(plan('重试邀请'))
    api.getInviteCodes.mockResolvedValue([{ code: 'INVITE', type: 'personal_permanent', revoked_at: null }])
    api.publicInvite.mockRejectedValueOnce(new Error('offline'))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    await act(async () => { clickNav(host, '总览'); await settle() })
    expect(host.querySelector('.overview-invite [role="alert"]')).not.toBeNull()
    await act(async () => { host.querySelector<HTMLButtonElement>('.overview-invite [role="alert"] button')!.click(); await settle() })
    expect(host.querySelector('.overview-invitation')?.textContent).toContain('INVITE')
    await act(async () => { clickNav(host, '计划工作台'); await settle() })
    await act(async () => { clickNav(host, '总览'); await settle() })
    expect(api.meRequest).toHaveBeenCalledTimes(2)
    expect(api.getInviteCodes).toHaveBeenCalledTimes(2)
    expect(api.publicInvite).toHaveBeenCalledTimes(2)
  })

  it('019 shows invitations and requests above the two-section five-column overview', async () => {
    api.getPlan.mockResolvedValue(plan('总览'))
    api.getBindRequests.mockResolvedValue([bindRequest])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    await act(async () => { clickNav(host, '总览'); await settle() })
    expect(host.querySelector('.overview-invite')?.textContent).toContain('邀请学员')
    expect(host.querySelectorAll('.overview-invite li')).toHaveLength(4)
    expect(host.querySelector('.request-card')?.textContent).toContain('新学员')
    expect(host.querySelectorAll('.wall .card')).toHaveLength(1)
    expect(host.querySelector('.fbar')).toBeNull()
    expect(host.querySelector('.roster-segments')).toBeNull()
    expect([...host.querySelectorAll('.coach-nav-item')].some(el => el.textContent?.includes('学员申请'))).toBe(false)
    expect(host.querySelector('.coach-queue-heading')).toBeNull()
  })

  const storageKey = 'meetpr:plan-ending-dismissed:' + me.id
  const endingAlert = { student_id: 'student', plan_id: 'p', plan_name: '计划', end_date: '2026-12-12', days_left: 1 }
  const bell = () => host.querySelector<HTMLButtonElement>('.coach-topbar .training-alert-bell')!
  const alertList = () => document.querySelector<HTMLElement>('.training-alert-stack')!
  const openAlerts = async () => {
    api.getPlan.mockResolvedValue(plan('训练计划'))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
  }

  const skipRequest = { request_id: 'req', student_id: 'student', message_id: 'msg', plan_id: 'plan', plan_day_id: 'day',
    week_number: 1, day_number: 1, date: '2026-01-05', requested_at: '2026-12-23T12:00:00Z',
    reason: '出差', first_exercise_id: 'exercise', exercise_count: 1 }
  const skipAlerts = { generated_at: '', plan_ending: [], training: [], skip_requests: [skipRequest] }

  const suggestion = { student_id: 'student', lift: 'squat', current_kg: '125.00', kg: '130.00', source: 'training',
    source_id: 'log', source_date: '2026-12-27', at: '2026-12-27T10:48:00Z', seen_through: '2026-12-27T11:00:00Z' }
  const suggested = { ...skipAlerts, skip_requests: [], one_rm_suggestions: [suggestion] }
  const suggestionButtons = () => [...document.querySelectorAll<HTMLButtonElement>('.training-alert-card[data-kind=one_rm] button')]
  const pollAlerts = async () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
  function suggestionHttp() {
    api.getOverviewAlerts.mockResolvedValue(suggested)
    const send = vi.fn<(_init?: RequestInit) => Promise<Response>>()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) =>
      url === '/api/coach/students/student/one-rm-suggestions/squat' ? send(init) : Response.json({ items: [] }))
    return send
  }

  it('071 S4 keeps the five-second deadline for skip and ordinary cards after ignoring a suggestion', async () => {
    vi.useFakeTimers()
    const send = suggestionHttp()
    send.mockResolvedValueOnce(new Response(null, { status: 204 }))
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, plan_ending: [endingAlert], one_rm_suggestions: [suggestion] })
    await openAlerts()
    act(() => vi.advanceTimersByTime(4000))
    await act(async () => { suggestionButtons()[0].click(); await settle() })
    expect(alertList().querySelectorAll('article')).toHaveLength(2)
    act(() => vi.advanceTimersByTime(1000))
    expect(alertList()).toBeNull()
    expect(bell().textContent).toBe('2')
  })

  it('071 keeps a failed suggestion visible past the deadline until manually collapsed', async () => {
    vi.useFakeTimers()
    const send = suggestionHttp()
    send.mockRejectedValueOnce(new Error('offline'))
    await openAlerts()
    act(() => vi.advanceTimersByTime(4200))
    await act(async () => { suggestionButtons()[1].click(); await settle() })
    act(() => vi.advanceTimersByTime(12000))
    expect(alertList()?.querySelector('[role=alert]')?.textContent).toBe('没保存上，再试一次')
    act(() => bell().click())
    act(() => bell().click())
    expect(alertList()).toBeNull()
  })

  it('071 S12 keeps a busy suggestion and its error across a hidden tab while folding other cards', async () => {
    const send = suggestionHttp()
    let fail!: () => void
    send.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new Error('offline')) }))
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, plan_ending: [endingAlert], one_rm_suggestions: [suggestion] })
    await openAlerts()
    act(() => suggestionButtons()[1].click())
    let finish!: () => void
    api.getAlertStates.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ states: [] }) }))
    await pollAlerts()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); finish(); await settle() })
    expect(suggestionButtons()).toHaveLength(2)
    expect(alertList().querySelectorAll('article')).toHaveLength(1)
    await act(async () => { fail(); await settle() })
    visibility.mockRestore()
    await pollAlerts()
    expect(alertList()?.querySelector('[role=alert]')?.textContent).toBe('没保存上，再试一次')
    expect(bell().textContent).toBe('3')
  })

  it('071 P6 retains only busy and failed suggestions when shown state is unavailable', async () => {
    const send = suggestionHttp()
    let fail!: () => void
    send.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new Error('offline')) }))
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, plan_ending: [endingAlert], one_rm_suggestions: [suggestion] })
    await openAlerts()
    act(() => suggestionButtons()[0].click())
    api.getAlertStates.mockRejectedValue(new Error('offline'))
    await pollAlerts()
    expect(suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')).toEqual([true, true])
    expect(alertList().querySelectorAll('article')).toHaveLength(1)
    await act(async () => { fail(); await settle() })
    await pollAlerts()
    expect(alertList()?.querySelector('[role=alert]')?.textContent).toBe('没保存上，再试一次')
    expect(bell().textContent).toBe('3')
  })

  it('071 S13 leaves body Tab to the browser only until a brick is selected', async () => {
    api.realEditor = true
    suggestionHttp()
    await openAlerts()
    act(() => bell().click())
    act(() => bell().click())
    const tab = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    expect(tab()).toBe(true)
    act(() => host.querySelector<HTMLElement>('.block-brick')!.click())
    act(() => { expect(tab()).toBe(false) })
  })

  it.each(['bell', 'stack'])('071 S7 protects the selected brick from shortcuts on the %s', async target => {
    api.realEditor = true
    suggestionHttp()
    await openAlerts()
    const brick = host.querySelector<HTMLElement>('.block-brick')!
    act(() => brick.click())
    expect(brick.classList.contains('row-sel')).toBe(true)
    act(() => bell().click())
    const control = target === 'bell' ? bell() : suggestionButtons()[0]
    act(() => control.focus())
    const keys = ['Delete', 'Backspace']
    if (target === 'stack') keys.push('ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'c', 'v', 'x', 'z')
    for (const key of keys) {
      const event = new KeyboardEvent('keydown', { key, ctrlKey: key.length === 1, bubbles: true, cancelable: true })
      act(() => { control.dispatchEvent(event) })
      expect(host.querySelector('.block-brick.row-sel'), key).toBe(brick)
      expect(event.defaultPrevented, key).toBe(false)
      expect(document.activeElement).toBe(control)
    }
  })

  it('071 S7 keeps keyboard focus on a failed action and protects the selected brick', async () => {
    api.realEditor = true
    const send = suggestionHttp()
    let fail!: () => void
    send.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new Error('offline')) }))
    await openAlerts()
    const brick = host.querySelector<HTMLElement>('.block-brick')!
    act(() => brick.click())
    const [ignore, adopt] = suggestionButtons()
    act(() => { adopt.focus(); adopt.click() })
    for (const button of [ignore, adopt]) {
      expect(button.disabled).toBe(false)
      expect(button.getAttribute('aria-disabled')).toBe('true')
      act(() => button.click())
    }
    expect(send).toHaveBeenCalledOnce()
    await act(async () => { fail(); await settle() })
    expect(document.activeElement).toBe(adopt)
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true })) })
    expect(host.querySelector('.block-brick.row-sel')).toBe(brick)
  })

  it('071 S9 skips both busy buttons when handing off keyboard focus', async () => {
    const send = suggestionHttp()
    let finish!: () => void
    send.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(new Response(null, { status: 204 })) }))
    api.getOverviewAlerts.mockResolvedValue({ ...suggested, one_rm_suggestions: [suggestion, { ...suggestion, lift: 'bench' }] })
    await openAlerts()
    const [busy, , ignore] = suggestionButtons()
    act(() => busy.click())
    await act(async () => { ignore.focus(); ignore.click(); await settle() })
    expect(document.activeElement).toBe(bell())
    await act(async () => { finish(); await settle() })
  })

  it.each([0, 1])('071 S9 moves focus to the next action then the bell only for keyboard clicks (detail %i)', async detail => {
    const send = suggestionHttp()
    send.mockResolvedValueOnce(new Response(null, { status: 204 }))
    api.getOverviewAlerts.mockResolvedValue({ ...suggested, plan_ending: [endingAlert] })
    await openAlerts()
    act(() => bell().click())
    const activate = async (button: HTMLButtonElement) => act(async () => {
      button.focus()
      button.dispatchEvent(new MouseEvent('click', { detail, bubbles: true }))
      await settle()
    })
    await activate(suggestionButtons()[0])
    const next = alertList().querySelector<HTMLButtonElement>('.training-alert-action')!
    expect(document.activeElement === next).toBe(detail === 0)
    await activate(alertList().querySelector<HTMLButtonElement>('.training-alert-close')!)
    expect(document.activeElement === bell()).toBe(detail === 0)
  })

  it('071 S9 returns focus to the bell after the last automatic suggestion unmounts', async () => {
    const send = suggestionHttp()
    send.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await openAlerts()
    await act(async () => {
      const ignore = suggestionButtons()[0]
      ignore.focus()
      ignore.click()
      await settle()
    })
    expect(alertList()).toBeNull()
    expect(document.activeElement === bell()).toBe(true)
  })

  it('071 preserves shown suggestions and skip through clear and reload without replaying other alerts', async () => {
    const meet = { ...suggestion, source: 'meet', source_id: 'cup', lift: 'bench' }
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, plan_ending: [endingAlert], one_rm_suggestions: [suggestion, meet],
      training: [{ student_id: 'student', latest_at: suggestion.at, items: [{ type: 'rpe_over', actual_rpe: '9',
        target_rpe: '8', date: skipRequest.date, plan_day_id: 'd', plan_exercise_id: 'row', exercise_id: 'exercise', set_index: 0 }] }] })
    api.getAlertStates.mockResolvedValue({ states: [{ key: 'ending:p:3', shown_at: suggestion.at }] })
    await openAlerts()
    expect(bell().textContent).toBe('5')
    expect(alertList().querySelectorAll('article')).toHaveLength(4)
    expect(alertList().querySelector('[data-kind=plan_ending]')).toBeNull()
    const keys = ['onerm:student:squat:log:130.00','onerm:student:bench:cup:130.00']
    expect(api.postAlertStates).toHaveBeenCalledWith('shown', expect.arrayContaining(keys))
    act(() => bell().click())
    expect(alertList().querySelectorAll('article')).toHaveLength(5)
    await act(async () => { clickButton(alertList(), '全部清除'); await settle() })
    expect(alertList()).toBeNull()
    expect(bell().textContent).toBe('3')
    expect(api.postAlertStates).toHaveBeenCalledWith('dismissed', ['ending:p:3'])
    act(() => root.render(null))
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, one_rm_suggestions: [suggestion, meet] })
    api.getAlertStates.mockResolvedValue({ states: [...keys, 'skip:req'].map(key => ({ key, shown_at: suggestion.at })) })
    await openAlerts()
    expect(alertList()).toBeNull()
    act(() => bell().click())
    expect(suggestionButtons()).toHaveLength(4)
  })

  it.each(['adopt','ignore'])('071 %s sends the exact contract once, survives a page switch and an older poll', async action => {
    const send = suggestionHttp()
    let finish!: (response: Response) => void
    send.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const initial = { squat_1rm_kg: '125.00', bench_1rm_kg: '75', deadlift_1rm_kg: '150' }
    api.getStudentOnboarding.mockResolvedValue(initial)
    await openAlerts()
    const button = suggestionButtons()[action === 'adopt' ? 1 : 0]
    expect(button).toBeTruthy()
    act(() => { button.click(); button.click() })
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0][0]?.method).toBe('POST')
    expect(JSON.parse(String(send.mock.calls[0][0]?.body))).toEqual({ action, kg: '130.00', seen_through: suggestion.seen_through })
    await act(async () => { clickNav(host, '总览'); await settle() })
    act(() => host.querySelector<HTMLElement>('[data-wall-id=student]')!.click())
    await pollAlerts()
    expect(suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')).toEqual([true,true])
    let release!: () => void
    api.getOverviewAlerts.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(suggested) }))
    await pollAlerts()
    const updated = { ...initial, squat_1rm_kg: '130.00', updated_at: suggestion.seen_through }
    api.getStudentOnboarding.mockClear().mockResolvedValue(updated)
    api.getExerciseStatsOverview.mockClear()
    await act(async () => {
      finish(action === 'adopt' ? Response.json(updated) : new Response(null, { status: 204 }))
      await settle()
    })
    expect(bell().textContent).toBe('')
    if (action === 'adopt') {
      expect(host.textContent).toContain('已采用 · 学员 深蹲 130')
      expect(host.querySelector('.rmrow .flash')?.textContent).toBe('130深蹲')
      expect(api.getStudentOnboarding).toHaveBeenCalledWith('student')
      expect(api.getExerciseStatsOverview).toHaveBeenCalledWith('student')
    } else {
      expect(host.querySelector('.coach-toast')).toBeNull()
      expect(host.querySelector('.rmrow')?.textContent).toContain('125深蹲')
      expect(api.getStudentOnboarding).not.toHaveBeenCalled()
    }
    await act(async () => { release(); await settle() })
    expect(bell().textContent).toBe('')
    api.getOverviewAlerts.mockResolvedValue({ ...suggested, one_rm_suggestions: [{ ...suggestion, kg: '140.00' }] })
    await pollAlerts()
    expect(suggestionButtons()[1].textContent).toBe('采用 140')
  })

  it.each(['adopt', 'ignore'])('071 keeps the wall open for %s and reads the server state on remount', async action => {
    const send = suggestionHttp()
    let answered = false
    const weight = () => answered && action === 'adopt' ? '130.00' : '125.00'
    api.getStudentOnboarding.mockImplementation(async () => ({ squat_1rm_kg: weight() }))
    api.getOverviewAlerts.mockImplementation(async () => answered ? { ...suggested, one_rm_suggestions: [] } : suggested)
    send.mockImplementation(async () => {
      answered = true
      return action === 'ignore' ? new Response(null, { status: 204 }) : Response.json({ squat_1rm_kg: weight() })
    })
    await openAlerts()
    await act(async () => { clickNav(host, '总览'); await settle() })
    const expand = () => act(async () => { host.querySelector<HTMLElement>('[data-wall-id=student]')!.click(); await settle() })
    await expand()
    const button = suggestionButtons()[action === 'adopt' ? 1 : 0]
    act(() => button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    await act(async () => { button.click(); await settle() })
    const expected = action === 'adopt' ? '130深蹲' : '125深蹲'
    expect(host.querySelector('.rmrow')?.textContent).toContain(expected)
    act(() => root.render(null))
    await openAlerts()
    if (!host.querySelector('.overview-wall')) await act(async () => { clickNav(host, '总览'); await settle() })
    await expand()
    expect(host.querySelector('.rmrow')?.textContent).toContain(expected)
    expect(host.querySelector('.rmrow .flash')).toBeNull()
    expect(bell().textContent).toBe('')
    expect(send).toHaveBeenCalledOnce()
  })

  it('071 retires the same candidate when a lighter record advanced seen_through during the write', async () => {
    const send = suggestionHttp()
    let finish!: (response: Response) => void
    send.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    await openAlerts()
    act(() => suggestionButtons()[1].click())
    const later = { ...suggestion, seen_through: '2026-12-27T12:00:00Z' }
    api.getOverviewAlerts.mockResolvedValue({ ...suggested, one_rm_suggestions: [later] })
    await pollAlerts()
    expect(suggestionButtons().every(b => b.getAttribute('aria-disabled') === 'true')).toBe(true)
    api.getOverviewAlerts.mockRejectedValueOnce(new Error('offline'))
    await act(async () => { finish(Response.json({ squat_1rm_kg: '130.00' })); await settle() })
    expect(bell().textContent).toBe('')
    // A genuinely newer candidate may have the same source and weight.
    api.getOverviewAlerts.mockResolvedValue({ ...suggested, one_rm_suggestions: [{ ...later, at: later.seen_through }] })
    await pollAlerts()
    expect(bell().textContent).toBe('1')
  })

  // A real response always parses into a new array.
  const newSnapshot = () => ({ ...suggested, one_rm_suggestions: [...suggested.one_rm_suggestions] })
  const locked = () => suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')

  it.each([[0, 1], [1, 0]])('071 S15 keeps a 409 locked until a newer snapshot is shown (reply order %i, %i)', async (first, second) => {
    const send = suggestionHttp()
    send.mockResolvedValueOnce(Response.json({ error: 'ONE_RM_SUGGESTION_CHANGED' }, { status: 409 }))
    await openAlerts()
    const replies: (() => void)[] = []
    api.getOverviewAlerts.mockImplementation(() => new Promise(resolve => { replies.push(() => resolve(newSnapshot())) }))
    await act(async () => { suggestionButtons()[1].click(); await settle() })
    await pollAlerts()
    expect(replies).toHaveLength(2)
    expect(locked()).toEqual([true, true])
    await act(async () => { suggestionButtons()[1].click(); await settle() })
    expect(send).toHaveBeenCalledTimes(1)
    // Reply 0 was superseded by the poll, so only reply 1 may unlock.
    await act(async () => { replies[first](); await settle() })
    expect(locked()).toEqual(first === 1 ? [false, false] : [true, true])
    await act(async () => { replies[second](); await settle() })
    expect(locked()).toEqual([false, false])
  })

  it('071 reads the athlete again on every opening of the big card, showing the cached numbers meanwhile', async () => {
    const students = ['student', 'other'].map(id => ({ id, display_name: id, status: 'active' }))
    api.refreshCoachStudents.mockResolvedValue(students)
    api.getStudentPlans.mockResolvedValue([])
    api.getStudentOnboarding.mockResolvedValue({ squat_1rm_kg: '125' })
    await openAlerts()
    await act(async () => { clickNav(host, '总览'); await settle() })
    let release!: () => void
    api.getStudentOnboarding.mockClear().mockImplementationOnce(() => new Promise(resolve => {
      release = () => resolve({ squat_1rm_kg: '140' })
    }))
    await act(async () => { host.querySelector<HTMLElement>('[data-wall-id=other]')!.click(); await settle() })
    expect(api.getStudentOnboarding.mock.calls).toEqual([['other']])
    expect(host.querySelector('.rmrow')?.textContent).toContain('125深蹲')
    await act(async () => { release(); await settle() })
    expect(host.querySelector('.rmrow')?.textContent).toContain('140深蹲')
  })

  it('071 S25 brings the plan percentages along when the big card reads a newer number', async () => {
    api.getStudentOnboarding.mockResolvedValue({ squat_1rm_kg: '125', bench_1rm_kg: '75', deadlift_1rm_kg: null })
    api.getExerciseStatsOverview.mockResolvedValue({ one_rm: { squat: '125', bench: '75', deadlift: null } })
    await openAlerts()
    await act(async () => { clickNav(host, '总览'); await settle() })
    api.getStudentOnboarding.mockResolvedValue({ squat_1rm_kg: '140', bench_1rm_kg: '75', deadlift_1rm_kg: null })
    await act(async () => { host.querySelector<HTMLElement>('[data-wall-id=student]')!.click(); await settle() })
    await act(async () => { clickNav(host, '计划工作台'); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0].exerciseStatsOverview?.one_rm)
      .toEqual({ squat: '140', bench: '75', deadlift: null })
  })

  it('071 loads a student who was bound while the page was open when the big card opens', async () => {
    await openAlerts()
    await act(async () => { clickNav(host, '总览'); await settle() })
    api.refreshCoachStudents.mockResolvedValue(['student', 'new'].map(id => ({ id, display_name: id, status: 'active' })))
    await act(async () => { window.dispatchEvent(new Event('focus')); await settle() })
    api.getStudentOnboarding.mockClear().mockResolvedValue({ squat_1rm_kg: '140' })
    await act(async () => { host.querySelector<HTMLElement>('[data-wall-id=new]')!.click(); await settle() })
    expect(api.getStudentOnboarding.mock.calls).toEqual([['new']])
    expect(host.querySelector('.rmrow')?.textContent).toContain('140深蹲')
  })

  it('071 S14 unlocks after the 409 alert refresh while profile and overview are pending', async () => {
    const send = suggestionHttp()
    send.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ error: 'ONE_RM_SUGGESTION_CHANGED' }, { status: 409 }))
    api.getStudentOnboarding.mockResolvedValue({ squat_1rm_kg: '125' })
    await openAlerts()
    await act(async () => { suggestionButtons()[1].click(); await settle() })
    let finish!: () => void
    api.getStudentOnboarding.mockClear().mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ squat_1rm_kg: '130' })
    }))
    let finishOverview!: () => void
    api.getExerciseStatsOverview.mockClear().mockImplementationOnce(() => new Promise(resolve => {
      finishOverview = () => resolve(null)
    }))
    api.getOverviewAlerts.mockClear().mockResolvedValue(newSnapshot())
    await act(async () => { suggestionButtons()[1].click(); await settle() })
    expect(api.getOverviewAlerts).toHaveBeenCalledWith(true)
    expect(api.getStudentOnboarding.mock.calls).toEqual([['student']])
    expect(api.getExerciseStatsOverview.mock.calls).toEqual([['student']])
    expect(suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')).toEqual([false, false])
    api.getStudentOnboarding.mockResolvedValue({ squat_1rm_kg: '130' })
    await act(async () => { finish(); finishOverview(); await settle() })
    await act(async () => { clickNav(host, '总览'); await settle() })
    await act(async () => { host.querySelector<HTMLElement>('[data-wall-id=student]')!.click(); await settle() })
    expect(host.querySelector('.rmrow')?.textContent).toContain('130深蹲')
  })

  it('071 S3 unlocks the same suggestion when the 409 refresh returns it', async () => {
    const send = suggestionHttp()
    send.mockResolvedValueOnce(Response.json({ error: 'ONE_RM_SUGGESTION_CHANGED' }, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    await openAlerts()
    let finish!: () => void
    api.getOverviewAlerts.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(newSnapshot()) }))
    await act(async () => { suggestionButtons()[0].click(); await settle() })
    expect(suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')).toEqual([true, true])
    await act(async () => { finish(); await settle() })
    expect(suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')).toEqual([false, false])
    await act(async () => { suggestionButtons()[0].click(); await settle() })
    await pollAlerts()
    expect(send).toHaveBeenCalledTimes(2)
    expect(bell().textContent).toBe('')
  })

  it('071 retries by hand after network loss or 403 and refreshes changed suggestions on 409', async () => {
    const send = suggestionHttp()
    send.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ error: 'AUTHORIZATION_FORBIDDEN' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ error: 'ONE_RM_SUGGESTION_CHANGED' }, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    await openAlerts()
    for (const n of [1,2]) {
      await act(async () => { suggestionButtons()[0].click(); await settle() })
      expect(send).toHaveBeenCalledTimes(n)
      expect(alertList().querySelector('[role=alert]')?.textContent).toBe('没保存上，再试一次')
      expect(suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')).toEqual([false,false])
    }
    api.getOverviewAlerts.mockResolvedValue({ ...suggested, one_rm_suggestions: [{ ...suggestion, kg: '135.00' }] })
    await act(async () => { suggestionButtons()[1].click(); await settle() })
    expect(host.textContent).toContain('这条提醒已经变了')
    expect(suggestionButtons()[1].textContent).toBe('采用 135')
    await act(async () => { suggestionButtons()[0].click(); await settle() })
    expect(bell().textContent).toBe('')
  })

  it('071 keeps the lock across portal replacement, collapse and student switch without blocking another lift', async () => {
    vi.useFakeTimers()
    api.realEditor = true
    const send = suggestionHttp()
    let finish!: (response: Response) => void
    send.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    api.refreshCoachStudents.mockResolvedValue(['student','other'].map(id => ({ id, display_name: id, status: 'active' })))
    api.getStudentPlans.mockResolvedValue([])
    api.getStudentOnboarding.mockImplementation(async (id: string) => ({ squat_1rm_kg: id === 'student' ? '125' : '85' }))
    api.getOverviewAlerts.mockResolvedValue({ ...suggested, one_rm_suggestions: [
      suggestion, { ...suggestion, lift: 'bench' }, { ...suggestion, student_id: 'other' },
    ] })
    await openAlerts()
    act(() => suggestionButtons()[1].click())
    expect(suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')).toEqual([true,true,false,false,false,false])
    await act(async () => { vi.advanceTimersByTime(6000); await settle() })
    expect(suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')).toEqual([true,true])
    expect(bell().textContent).toBe('3')
    const dialog = document.createElement('dialog')
    document.body.append(dialog)
    onTestFinished(() => dialog.remove())
    await act(async () => { dialog.open = true; await settle() })
    expect(dialog.querySelectorAll('button[aria-disabled="true"]')).toHaveLength(2)
    await act(async () => { dialog.open = false; await settle() })
    act(() => bell().click())
    act(() => bell().click())
    expect(alertList()).toBeNull()
    await act(async () => host.querySelector('aside.student-rail')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    await act(async () => {
      const other = [...host.querySelectorAll<HTMLButtonElement>('.student-rail-row')].find(b => b.querySelector('b')?.textContent === 'other')!
      other.click()
      await settle()
    })
    act(() => bell().click())
    expect(suggestionButtons().map(b => b.getAttribute('aria-disabled') === 'true')).toEqual([true,true,false,false,false,false])
    api.getStudentOnboarding.mockClear()
    await act(async () => { finish(Response.json({ squat_1rm_kg: '130.00' })); await settle() })
    expect(api.getStudentOnboarding.mock.calls).toEqual([['student']])
    expect(bell().textContent).toBe('2')
    act(() => host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!.click())
    expect(document.querySelector('.training-rm')?.textContent).toContain('深蹲85')
  })

  it('071 S5 preserves updated overview references on failed re-read and reports an initial failure', async () => {
    const send = suggestionHttp()
    api.getExerciseStatsOverview.mockRejectedValueOnce(new Error('offline'))
    await openAlerts()
    expect(api.captureEditorProps.mock.lastCall![0].exerciseStatsOverview).toBeNull()
    act(() => root.render(null))
    const one_rm = { squat: '125', bench: '75', deadlift: '150' }
    api.getExerciseStatsOverview.mockResolvedValueOnce({ one_rm })
    await openAlerts()
    api.getExerciseStatsOverview.mockRejectedValueOnce(new Error('offline'))
    send.mockResolvedValueOnce(Response.json({ squat_1rm_kg: '130.00' }))
    await act(async () => { suggestionButtons()[1].click(); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0].exerciseStatsOverview?.one_rm)
      .toEqual({ ...one_rm, squat: '130.00' })
  })

  it('071 P4 replaces retry with loading during the post-adopt read and allows retry after failure', async () => {
    const send = suggestionHttp()
    api.getStudentOnboarding.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'))
    await openAlerts()
    await act(async () => { clickNav(host, '总览'); await settle() })
    // Opening the card reads once more; that fails too.
    await act(async () => { host.querySelector<HTMLElement>('[data-wall-id=student]')!.click(); await settle() })
    const row = () => host.querySelector<HTMLElement>('.rmrow')!
    expect(row().textContent).toContain('没读到')
    let fail!: () => void
    api.getStudentOnboarding.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new Error('offline')) }))
    send.mockResolvedValueOnce(Response.json({ squat_1rm_kg: '130.00' }))
    await act(async () => { suggestionButtons()[1].click(); await settle() })
    expect(row().querySelector('[aria-busy=true]')).toBeTruthy()
    expect(row().querySelector('button')).toBeNull()
    await act(async () => { fail(); await settle() })
    api.getStudentOnboarding.mockResolvedValueOnce({ squat_1rm_kg: '130' })
    await act(async () => { clickButton(row(), '重试'); await settle() })
    expect(row().textContent).toContain('130深蹲')
    expect(api.getStudentOnboarding).toHaveBeenCalledTimes(4)
  })

  it('071 uses the existing profile, tells a failed read from a missing profile and handles an authoritative 404', async () => {
    api.getStudentOnboarding.mockRejectedValueOnce(new ApiException(404, 'OTHER'))
      .mockRejectedValueOnce(new ApiException(404, 'OTHER'))
      .mockRejectedValueOnce(new ApiException(404, 'ONBOARDING_NOT_FOUND'))
    await openAlerts()
    await act(async () => { clickNav(host, '总览'); await settle() })
    await act(async () => { host.querySelector<HTMLElement>('[data-wall-id=student]')!.click(); await settle() })
    expect(host.querySelector('.rmrow')?.textContent).toContain('没读到')
    expect(api.getStudentOnboarding).toHaveBeenCalledTimes(2)
    await act(async () => { clickButton(host.querySelector('.rmrow')!, '重试'); await settle() })
    expect(host.querySelector('.rmrow')?.textContent).toBe('训练 1RM—深蹲—卧推—硬拉')
    expect(api.getStudentOnboarding.mock.calls).toEqual([['student'], ['student'], ['student']])
  })

  it.each([
    ['en', 'Training 1RM can be updated', "Today's training", 'Use 130', 'Ignore', 'Updated · 学员 Squat 130'],
    ['zh-Hant', '訓練 1RM 可更新', '今天訓練', '採用 130', '忽略', '已採用 · 学员 深蹲 130'],
  ] as const)('071 uses the localized controls and allows native Tab / Enter in the real editor (%s)', async (lang, title, from, adopt, ignore, receipt) => {
    setLocale(lang)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 27, 12))
    api.realEditor = true
    const send = suggestionHttp()
    send.mockResolvedValueOnce(Response.json({ squat_1rm_kg: '130.00' }))
    await openAlerts()
    expect(host.querySelector('.training-alert-banners')).toBeNull()
    expect(alertList().textContent).toContain(title)
    expect(alertList().textContent).toContain(from)
    expect(suggestionButtons().map(b => b.textContent)).toEqual([ignore, adopt])
    const key = (el: HTMLElement, key: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    act(() => bell().click())
    act(() => bell().click())
    expect(alertList()).toBeNull()
    const search = host.querySelector<HTMLButtonElement>('.coach-search-shell')!
    act(() => search.focus())
    expect(key(search, 'Tab')).toBe(true)
    act(() => bell().focus())
    expect(key(bell(), 'Enter')).toBe(true)
    act(() => bell().click())
    const buttons = suggestionButtons()
    act(() => { key(bell(), 'Tab') })
    expect(document.activeElement).toBe(buttons[0])
    expect(key(buttons[0], 'Tab')).toBe(true)
    act(() => buttons[1].focus())
    expect(key(buttons[1], 'Enter')).toBe(true)
    await act(async () => { buttons[1].click(); await settle() })
    expect(host.textContent).toContain(receipt)
    expect(host.querySelector('.block-edit-head')).toBeNull()
  })

  it('070 W3 keeps pending requests after close, RPE acknowledgement, clear and reload', async () => {
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, skip_requests: [skipRequest,
      { ...skipRequest, request_id: 'second', plan_day_id: 'other' }], training: [{
      student_id: 'student', latest_at: skipRequest.requested_at, items: [{ type: 'rpe_over', actual_rpe: '9',
        target_rpe: '8', date: skipRequest.date, plan_day_id: 'd', plan_exercise_id: 'row', exercise_id: 'exercise', set_index: 0 }],
    }] })
    await openAlerts()
    expect(bell().textContent).toBe('3')
    await act(async () => { clickButton(alertList().querySelector('[data-kind=skip]')!, '×'); await settle() })
    expect(bell().textContent).toBe('3')
    expect(alertList().querySelectorAll('article')).toHaveLength(2)
    expect(api.markPlanViewed).not.toHaveBeenCalled()
    await act(async () => { clickButton(alertList().querySelector('[data-kind=rpe_over]')!, '×'); await settle() })
    expect(bell().textContent).toBe('2')
    act(() => bell().click())
    expect(alertList().querySelectorAll('[data-kind=skip]')).toHaveLength(2)
    await act(async () => { clickButton(alertList(), '全部清除'); await settle() })
    expect(alertList()).toBeNull()
    expect(bell().textContent).toBe('2')
    expect(api.markPlanViewed).toHaveBeenCalledOnce()
    expect(api.postAlertStates).not.toHaveBeenCalledWith('dismissed', expect.anything())
    act(() => root.render(null))
    api.getAlertStates.mockResolvedValue({ states: [{ key: 'skip:req', shown_at: skipRequest.requested_at, dismissed_at: null }] })
    api.getOverviewAlerts.mockResolvedValue(skipAlerts)
    await openAlerts()
    expect(alertList()).toBeNull()
    expect(bell().textContent).toBe('1')
    act(() => bell().click())
    expect(alertList().textContent).toContain('出差')
  })

  it.each(['总览', '动作库', '新建弹窗', '其他学员'])('070 W4 jumps from %s to the exact plan and briefly highlights without editing', async source => {
    vi.useFakeTimers()
    api.realEditor = true
    const scroll = vi.fn<Element['scrollIntoView']>()
    const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scroll })
    onTestFinished(() => {
      if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original)
      else Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    })
    const layout = ['动作库', '其他学员'].includes(source) ? 'by-day' : 'by-week'
    localStorage.setItem('meetpr.plan-editor.block-layout', layout)
    const target = { ...plan('目标', 'published'), id: 'target', trainee_id: 'b' }
    target.days[0].id = 'requested'
    const other = plan('草稿')
    api.refreshCoachStudents.mockResolvedValue(['student', 'b'].map(id => ({ id, display_name: id, status: 'active' })))
    api.getStudentPlans.mockImplementation(async id => id === 'b' ? [target] : [other])
    api.getPlan.mockImplementation(async id => id === 'target' ? target : other)
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, skip_requests: [{ ...skipRequest, student_id: 'b', plan_id: 'target', plan_day_id: 'requested' }] })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    if (source === '新建弹窗') {
      await act(async () => { api.captureEditorProps.mock.lastCall![0].onNewPlan(); await settle() })
      expect(host.querySelector('form[role=dialog]')).not.toBeNull()
    } else if (source !== '其他学员') await act(async () => { clickNav(host, source); await settle() })
    await act(async () => { clickButton(alertList(), '查看这天'); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0]).toMatchObject({ currentStudentId: 'b', currentPlanId: 'target' })
    expect(host.querySelector('form[role=dialog], .block-edit-head')).toBeNull()
    const highlighted = host.querySelector('[data-layout=' + layout + '] [data-block-day-id=requested].day-feedback-highlight')
    expect(highlighted).not.toBeNull()
    expect(highlighted?.querySelector('.skip-actions')?.textContent).toBe('不同意同意跳过')
    act(() => vi.advanceTimersByTime(32))
    const targetScroll = scroll.mock.contexts.lastIndexOf(highlighted!)
    expect(scroll.mock.calls[targetScroll]).toEqual([{ block: 'center', inline: 'nearest' }])
    act(() => vi.advanceTimersByTime(1600))
    expect(host.querySelector('.day-feedback-highlight')).toBeNull()
  })

  const skip = { id: 'req', status: 'pending' as const, reason: '出差', requested_at: skipRequest.requested_at, decided_at: null }
  const dayCell = () => host.querySelector<HTMLElement>('[data-block-day-id=day]')!
  async function openSkipPlan(current = plan('备注', 'published')) {
    api.realEditor = true
    api.getPlan.mockResolvedValue(current)
    api.getStudentPlans.mockResolvedValue([current])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
  }

  it.each(['paused', 'completed', 'history'] as const)('070 W9 displays reason without decisions on %s plans', async state => {
    const current = plan('原样', state === 'history' ? 'published' : state)
    current.imported_history = state === 'history'
    current.days[0].skip = skip
    await openSkipPlan(current)
    expect(dayCell().textContent).toContain('申请跳过')
    expect(dayCell().textContent).toContain('学员：出差')
    expect(dayCell().textContent).not.toContain('同意')
    openBlockDay(host)
    expect(dayCell().textContent).not.toContain('同意')
  })

  it('070 W9 keeps approved days editable, replacing the badge on a later request and clearing withdrawn requests', async () => {
    const current = plan('原样', 'published')
    current.days[0].skip = { ...skip, status: 'approved' }
    await openSkipPlan(current)
    expect(dayCell().textContent).toContain('已跳过')
    openBlockDay(host)
    expect(dayCell().querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(false)
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, skip_requests: [{ ...skipRequest, request_id: 'later' }] })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(dayCell().textContent).toContain('学员：出差')
    expect(dayCell().textContent).toContain('不同意同意跳过')
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, skip_requests: [] })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(dayCell().textContent).not.toContain('跳过')
    expect(bell().textContent).toBe('')
  })

  function decisionHttp() {
    let finish!: (response: Response) => void
    const send = vi.fn((_init?: RequestInit) => new Promise<Response>(resolve => { finish = resolve }))
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) =>
      url === '/api/plans/days/day/skip-decision' ? send(init) : Response.json([]))
    return { send, reply: async (body: unknown, status = 200) => act(async () => {
      finish(Response.json(body, { status }))
      await settle()
    }) }
  }

  it.each(['approve', 'decline'] as const)('070 W6/W8 %s submits once without selecting, opening or dragging', async decision => {
    const http = decisionHttp()
    api.listConversations.mockResolvedValue([chatConversation(1)])
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, skip_requests: [{ ...skipRequest, message_id: chatMessage.id }] })
    await openSkipPlan()
    const cell = dayCell()
    const bubble = host.querySelector<HTMLElement>('.editor-communication .chat-bubble')!
    expect(bubble.textContent).toContain('查看这天')
    await act(async () => { clickButton(bubble, '查看这天'); await settle() })
    expect(cell.classList.contains('day-feedback-highlight')).toBe(true)
    const before = cell.className
    const buttons = [...cell.querySelectorAll<HTMLButtonElement>('.skip-actions button')]
    expect(buttons.map(b => b.textContent)).toEqual(['不同意', '同意跳过'])
    const action = buttons[decision === 'approve' ? 1 : 0]
    act(() => {
      action.focus()
      action.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 80, clientY: 80 }))
    })
    expect(document.activeElement).toBe(action)
    expect(host.querySelector('.block-marquee, .block-fill-ghost, .block-brick-drag-ghost')).toBeNull()
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      action.click()
      action.click()
    })
    expect(cell.className).toBe(before)
    expect(cell.querySelector('.block-edit-head')).toBeNull()
    expect(buttons.every(b => b.disabled)).toBe(true)
    expect(http.send).toHaveBeenCalledOnce()
    const init = http.send.mock.calls[0][0]!
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ request_id: 'req', decision })
    await http.reply({ skip: { ...skip, status: decision === 'approve' ? 'approved' : 'declined', decided_at: '2026-12-24T00:00:00Z' } })
    expect(host.querySelector('.editor-communication .chat-bubble')?.textContent).toBe('新消息')
    expect(cell.textContent).not.toContain('同意')
    expect(cell.textContent?.includes('已跳过')).toBe(decision === 'approve')
    expect(host.textContent).toContain(decision === 'approve' ? '已同意，学员会收到通知' : '已告诉学员')
    expect(alertList()).toBeNull()
    expect(bell().textContent).toBe('')
    expect(api.reconcilePlan).not.toHaveBeenCalled()
    // A late poll can still carry the resolved ID.
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(bell().textContent).toBe('')
    expect(cell.querySelector('.skip-actions')).toBeNull()
    expect(cell.textContent?.includes('已跳过')).toBe(decision === 'approve')
  })

  it('070 W5 keeps dirty edits and undo history through approval and updating the plan', async () => {
    vi.useFakeTimers()
    const http = decisionHttp()
    api.getOverviewAlerts.mockResolvedValue(skipAlerts)
    await openSkipPlan()
    openBlockDay(host)
    const input = () => dayCell().querySelector<HTMLInputElement>('[data-c=weight] input')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), '125')
      input().dispatchEvent(new Event('input', { bubbles: true }))
    })
    api.getPlan.mockClear()
    act(() => clickButton(dayCell(), '同意跳过'))
    await http.reply({ skip: { ...skip, status: 'approved' } })
    expect(api.getPlan).not.toHaveBeenCalled()
    expect(input().value).toBe('125')
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(api.putPendingRevision).toHaveBeenCalledOnce()
    const local = localStorage.getItem('meetpr.planEditor.draftMirror.plan')
    for (const snapshot of [local, JSON.stringify(api.putPendingRevision.mock.calls[0][1].content)]) {
      expect(snapshot).toContain('125')
      expect(snapshot).not.toContain('出差')
      expect(snapshot).not.toContain('approved')
    }
    await blockKey('z', { metaKey: true })
    expect(input().value).toBe('100')
    await blockKey('z', { metaKey: true, shiftKey: true })
    expect(input().value).toBe('125')
    await act(async () => { clickButton(host, '更新计划'); await settle() })
    expect(api.reconcilePlan).toHaveBeenCalledOnce()
    expect(JSON.stringify(api.reconcilePlan.mock.calls[0][1])).not.toContain('出差')
    expect(dayCell().textContent).toContain('已跳过')
  })

  it('070 W7 refreshes both sources on SKIP_REQUEST_CHANGED without replacing editor contents', async () => {
    const http = decisionHttp()
    api.getOverviewAlerts.mockResolvedValue(skipAlerts)
    await openSkipPlan()
    openBlockDay(host)
    const changed = plan('服务器改动', 'published')
    changed.days[0].skip = { ...skip, status: 'approved' }
    api.getOverviewAlerts.mockClear().mockResolvedValue({ ...skipAlerts, skip_requests: [] })
    api.getPlan.mockClear().mockResolvedValue(changed)
    act(() => clickButton(dayCell(), '不同意'))
    await http.reply({ error: 'SKIP_REQUEST_CHANGED' }, 409)
    expect(host.textContent).toContain('这条申请已经变了')
    expect(api.getOverviewAlerts).toHaveBeenCalledOnce()
    expect(api.getPlan).toHaveBeenCalledWith('plan')
    expect(dayCell().textContent).toContain('已跳过')
    expect(dayCell().querySelector<HTMLTextAreaElement>('.note-cell textarea')?.value).toBe('备注')
    expect(bell().textContent).toBe('')
  })

  it('070 W7 restores buttons and does not resend after network loss', async () => {
    const http = decisionHttp()
    http.send.mockRejectedValue(new TypeError('offline'))
    api.getOverviewAlerts.mockResolvedValue(skipAlerts)
    await openSkipPlan()
    await act(async () => { clickButton(dayCell(), '同意跳过'); await settle() })
    expect(dayCell().querySelectorAll('.skip-actions button:enabled')).toHaveLength(2)
    expect(host.textContent).toContain('更新失败')
    expect(http.send).toHaveBeenCalledOnce()
    expect(bell().textContent).toBe('1')
  })

  it('070 W10 renders Traditional Chinese alerts, actions and the decision receipt', async () => {
    setLocale('zh-Hant')
    const http = decisionHttp()
    api.getOverviewAlerts.mockResolvedValue(skipAlerts)
    await openSkipPlan()
    expect(alertList().textContent).toContain('申請跳過一天')
    expect(alertList().textContent).toContain('檢視這天')
    expect(dayCell().textContent).toContain('申請跳過')
    expect(dayCell().textContent).toContain('不同意同意跳過')
    act(() => clickButton(dayCell(), '同意跳過'))
    await http.reply({ skip: { ...skip, status: 'approved' } })
    expect(dayCell().textContent).toContain('已跳過')
    expect(host.textContent).toContain('已同意，学员會收到通知')
  })

  it('070 W3 clears RPE, failed sets, countdown and VIP while keeping only skip requests in the bell', async () => {
    vi.useFakeTimers()
    api.getPlan.mockResolvedValue(plan('训练计划'))
    const item = { date: skipRequest.date, plan_day_id: 'd', plan_exercise_id: 'row', exercise_id: 'exercise', set_index: 0 }
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, plan_ending: [endingAlert],
      skip_requests: [skipRequest, { ...skipRequest, request_id: 'second', plan_day_id: 'other' }],
      training: [{ student_id: 'student', latest_at: skipRequest.requested_at, items: [
        { ...item, type: 'rpe_over', actual_rpe: '9', target_rpe: '8' },
        { ...item, type: 'incomplete', reason: 'failed' },
      ] }],
    })
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      billingEnforced: true, status: 'vip', until: '2026-12-26', daysLeft: 2, lastDates: { vipUntil: '2026-12-26' },
    }))
    await act(async () => { root.render(<VipProvider><PlanWorkspace me={me} onLogout={vi.fn()} /></VipProvider>); await settle() })
    expect(bell().textContent).toBe('6')
    act(() => bell().click())
    await act(async () => { clickButton(alertList(), '全部清除'); await settle() })
    expect(alertList()).toBeNull()
    expect(bell().textContent).toBe('2')
    expect(api.markPlanViewed).toHaveBeenCalledOnce()
    expect(api.markPlanViewed).toHaveBeenCalledWith('student')
    expect(api.postAlertStates.mock.calls.filter(([action]) => action === 'dismissed')).toEqual([['dismissed', ['ending:p:3']]])
    act(() => bell().click())
    expect([...alertList().querySelectorAll('article')].map(card => card.dataset.kind)).toEqual(['skip', 'skip'])
  })

  it('070 W4 closes the overview batch import dialog on a successful jump', async () => {
    history.replaceState(null, '', '/coach')
    vi.spyOn(batchBrowser, 'browserStore').mockReturnValue({ list: async () => [], save: async () => {}, remove: async () => {} })
    vi.spyOn(batchApi, 'batchStatus').mockResolvedValue(importAvailable)
    api.getOverviewAlerts.mockResolvedValue(skipAlerts)
    await openSkipPlan()
    await act(async () => clickButton(host, '导入计划'))
    expect(host.querySelector('.import-dialog')).not.toBeNull()
    await act(async () => { clickButton(alertList(), '查看这天'); await settle() })
    expect(host.querySelector('.import-dialog')).toBeNull()
    expect(dayCell().classList.contains('day-feedback-highlight')).toBe(true)
  })

  it('070 W6 updates the overview group and WallCard count immediately after approving a missed day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 0, 7, 12))
    const http = decisionHttp()
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: 'plan', plans: [] })
    api.getOverviewAlerts.mockResolvedValue(skipAlerts)
    const current = plan('原样', 'published')
    current.days[0].skip = skip
    await openSkipPlan(current)
    act(() => clickButton(dayCell(), '同意跳过'))
    await http.reply({ skip: { ...skip, status: 'approved' } })
    await act(async () => { clickNav(host, '总览'); await settle() })
    expect(host.querySelector('.weekly-group .mini-body .ch small')?.textContent).toBe('0/0')
    expect(host.querySelector('.weekly-group.behind')).toBeNull()
    expect(host.querySelector('.weekly-group.onTrack')).not.toBeNull()
  })

  it('070 W6 applies remote approval and recovery from existing plan polling', async () => {
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: 'plan', plans: [] })
    const current = plan('原样', 'published')
    await openSkipPlan(current)
    const poll = async () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    current.days[0].skip = { ...skip, status: 'approved' }
    await poll()
    expect(dayCell().textContent).toContain('已跳过')
    current.days[0].skip = null
    await poll()
    expect(dayCell().textContent).not.toContain('跳过')
  })

  it('070 W6 an older overview waiting for alert states cannot override a newer approval', async () => {
    let finish!: () => void
    api.getAlertStates.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({ states: [] }) }))
    api.getOverviewAlerts.mockResolvedValue(skipAlerts)
    const current = plan('原样', 'published')
    current.days[0].skip = { ...skip, status: 'approved' }
    await openSkipPlan(current)
    expect(dayCell().textContent).toContain('已跳过')
    await act(async () => { finish(); await settle() })
    expect(dayCell().textContent).toContain('已跳过')
    expect(bell().textContent).toBe('')
  })

  it.each(['cancel', 'missing'])('070 W4 preserves the current editor when navigation fails (%s)', async reason => {
    api.getOverviewAlerts.mockResolvedValue({ ...skipAlerts, skip_requests: [{ ...skipRequest, plan_id: 'target' }] })
    await openAlerts()
    api.guardLeave.mockResolvedValue(false)
    const target = { ...plan('其他', 'published'), id: 'target' }
    if (reason === 'missing') target.days = []
    api.getPlan.mockResolvedValue(target)
    await act(async () => { clickButton(alertList(), '查看这天'); await settle() })
    if (reason === 'cancel') expect(api.guardLeave).toHaveBeenCalledOnce()
    else expect(promptText()).toContain('未找到提醒对应的训练日')
    expect(host.querySelector('[data-testid=editor-note]')?.textContent).toBe('训练计划')
    expect(bell().textContent).toBe('1')
  })

  it('070 W9 leaves an unbound student read-only even with a pending plan detail', async () => {
    api.refreshCoachStudents.mockResolvedValue([{ id: 'student', display_name: '学员', bond_status: 'ended',
      ended_at: '2026-10-11', status: 'active', evaluation: null }])
    const current = plan('历史', 'published')
    current.days[0].skip = skip
    await openSkipPlan(current)
    await act(async () => { clickNav(host, '总览'); await settle() })
    await act(async () => host.querySelector<HTMLButtonElement>('.ended-head button')!.click())
    await act(async () => { host.querySelector<HTMLButtonElement>('.erow')!.click(); await settle() })
    expect(dayCell().textContent).toContain('申请跳过')
    expect(dayCell().querySelector('.skip-actions')).toBeNull()
  })

  it('070 W9 keeps existing progress when a skip snapshot conflicts with training logs', async () => {
    const current = plan('原样', 'published')
    current.days[0].skip = skip
    current.days[0].exercises[0].has_logs = true
    api.getStudentSetLogs.mockResolvedValue([{ id: 'log', plan_exercise_id: 'plan-exercise', logged_date: '2026-01-05',
      logged_at: '2026-01-05T20:00:00Z', weight_kg: '100', reps: 5, set_index: 0, completed: true }])
    await openSkipPlan(current)
    expect(dayCell().textContent).toContain('全部完成')
    expect(dayCell().textContent).not.toContain('跳过')
  })

  it('070 W9 advances the existing student cursor past approved days without renumbering D2', async () => {
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: 'plan', plans: [] })
    const current = plan('原样', 'published')
    current.days[0].completed_at = null
    current.days.push({ ...current.days[0], id: 'next', day_of_week: 3 })
    current.days[0].skip = { ...skip, status: 'approved' }
    await openSkipPlan(current)
    expect(api.captureEditorProps.mock.lastCall![0].studentPlanCursor).toMatchObject({ dayId: 'next', dayOrdinal: 2 })
  })

  it('070 W1 renders the existing editor without either new field', async () => {
    await openSkipPlan()
    expect(bell().textContent).toBe('')
    expect(dayCell().textContent).toContain('深蹲')
    expect(dayCell().textContent).not.toContain('跳过')
    expect(dayCell().querySelector('.skip-actions')).toBeNull()
    openBlockDay(host)
    expect(dayCell().querySelector('.block-edit-head')).not.toBeNull()
  })

  it('062 still delivers VIP reminders across workspace views when student alerts are offline', async () => {
    vi.useFakeTimers()
    let daysLeft = 4
    api.getPlan.mockResolvedValue(plan('训练计划'))
    api.getOverviewAlerts.mockRejectedValue(new Error('offline'))
    api.getAlertStates.mockRejectedValue(new Error('offline'))
    vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
      if (String(url).endsWith('/entitlement')) return Response.json({
        billingEnforced: true, status: 'vip', daysLeft, until: '2026-12-26', lastDates: { vipUntil: '2026-12-26' },
      })
      throw Error(String(url))
    })
    await act(async () => { root.render(<VipProvider><PlanWorkspace me={me} onLogout={vi.fn()} /></VipProvider>); await settle() })
    expect(bell().textContent).toBe('')
    for (const view of ['总览', '动作库', '追踪', '计划工作台']) {
      await act(async () => { clickNav(host, view); await settle() })
      expect(host.querySelector('.coach-nav-item.active')?.textContent).toContain(view)
      daysLeft--
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
      expect(alertList()?.querySelector('strong')?.textContent).toBe(daysLeft ? `VIP 还剩 ${daysLeft} 天` : 'VIP 今天到期')
      expect(bell().textContent).toBe('1')
      act(() => clickButton(alertList(), '×'))
      expect(bell().textContent).toBe('')
    }
    expect(api.postAlertStates).not.toHaveBeenCalled()
    expect(api.markPlanViewed).not.toHaveBeenCalled()
  })

  it('062 sends only student keys when a coach clears a mixed first batch', async () => {
    vi.useFakeTimers()
    api.getPlan.mockResolvedValue(plan('训练计划'))
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      billingEnforced: true, status: 'trial', until: '2026-12-26', daysLeft: 2,
    }))
    await act(async () => { root.render(<VipProvider><PlanWorkspace me={me} onLogout={vi.fn()} /></VipProvider>); await settle() })
    expect(bell().textContent).toBe('2')
    expect(alertList().querySelector('strong')?.textContent).toBe('试用还剩 2 天')
    act(() => bell().click())
    await act(async () => { clickButton(alertList(), '全部清除'); await settle() })
    expect(bell().textContent).toBe('')
    expect(api.postAlertStates.mock.calls).toEqual([['shown', ['ending:p:3']], ['dismissed', ['ending:p:3']]])
    expect(api.markPlanViewed).not.toHaveBeenCalled()
  })

  it('051 does not mark a banner shown while the workspace is still loading', async () => {
    let ready!: (value: ReturnType<typeof plan>) => void
    api.getPlan.mockReturnValue(new Promise(resolve => { ready = resolve }))
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(api.getPlan).toHaveBeenCalled()
    expect(api.postAlertStates).not.toHaveBeenCalled()
    await act(async () => { ready(plan('训练计划')); await settle() })
    expect(document.querySelector('.training-alert-stack')).not.toBeNull()
    expect(api.postAlertStates).toHaveBeenCalledWith('shown', ['ending:p:3'])
  })

  it('051 keeps a failed dismissal for migration on the next load', async () => {
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    await openAlerts()
    api.postAlertStates.mockRejectedValueOnce(new Error('offline'))
    act(() => bell().click())
    await act(async () => { clickButton(alertList(), '×'); await settle() })
    expect(api.postAlertStates).toHaveBeenLastCalledWith('dismissed', ['ending:p:3'])
    expect(localStorage.getItem(storageKey)).toBe('["p:3"]')
    expect(bell().textContent).toBe('')
  })

  it('053 records a batch once, pins the same list, and clears each student and ending node', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 19, 12))
    const item = { date: '2026-12-19', plan_day_id: 'day', plan_exercise_id: 'row', exercise_id: 'exercise', set_index: 0 }
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', plan_ending: [endingAlert], training: [{
      student_id: 'student', latest_at: '2026-12-19T10:00:00Z', items: [
        { ...item, type: 'rpe_over', actual_rpe: '9', target_rpe: '8' },
        { ...item, type: 'incomplete', reason: 'failed' },
      ],
    }] })
    await openAlerts()
    expect(api.postAlertStates).toHaveBeenCalledWith('shown', [
      'set:student:rpe_over:2026-12-19:row:0', 'set:student:incomplete:2026-12-19:row:0', 'ending:p:3',
    ])
    expect(document.querySelectorAll('.training-alert-stack article')).toHaveLength(3)
    act(() => { vi.advanceTimersByTime(5000) })
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(api.postAlertStates).toHaveBeenCalledOnce()
    expect(bell().textContent).toBe('3')
    for (const close of ['toggle', 'Escape']) {
      act(() => bell().click())
      expect(alertList().querySelectorAll('article')).toHaveLength(3)
      expect(document.querySelector('.training-alert-panel')).toBeNull()
      act(() => {
        if (close === 'toggle') bell().click()
        else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      })
      expect(alertList()).toBeNull()
      expect(bell().textContent).toBe('3')
    }
    act(() => bell().click())
    await act(async () => { clickButton(alertList(), '全部清除'); await settle() })
    expect(api.markPlanViewed).toHaveBeenCalledOnce()
    expect(api.markPlanViewed).toHaveBeenCalledWith('student')
    expect(api.postAlertStates).toHaveBeenCalledWith('dismissed', ['ending:p:3'])
    expect(bell().textContent).toBe('')
  })

  it('053 prepends later arrivals even with older dates, including while pinned', async () => {
    const load = (...plans: string[]) => api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [],
      plan_ending: plans.map((plan_id, i) => ({ ...endingAlert, plan_id, end_date: '2026-12-' + (12 - i), days_left: i + 1 })) })
    load('p')
    await openAlerts()
    for (const plans of [['p', 'q'], ['p', 'q', 'r']]) {
      load(...plans)
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
      expect(document.querySelectorAll('.training-alert-stack')).toHaveLength(1)
      expect(alertList().querySelectorAll('article')).toHaveLength(plans.length)
      expect(alertList().querySelector('article')?.textContent).toContain('计划还剩 ' + plans.length + ' 天')
      expect(api.postAlertStates).toHaveBeenLastCalledWith('shown', ['ending:' + plans.at(-1) + ':3'])
      act(() => bell().click())
    }
    expect(alertList()).toBeNull()
  })

  it('051 detects a newly logged earlier set in prescription order exactly once', async () => {
    const set = (set_index: number) => ({ type: 'rpe_over', date: '2026-12-19', plan_day_id: 'day',
      plan_exercise_id: 'row', exercise_id: 'exercise', set_index, actual_rpe: '9', target_rpe: '8' })
    const load = (...indices: number[]) => api.getOverviewAlerts.mockResolvedValue({ generated_at: '', plan_ending: [],
      training: [{ student_id: 'student', latest_at: '2026-12-19T10:00:00Z', items: indices.map(set) }] })
    const poll = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    load(0, 2)
    await openAlerts()
    expect(api.postAlertStates).toHaveBeenCalledWith('shown', ['set:student:rpe_over:2026-12-19:row:2'])
    act(() => bell().click())
    act(() => bell().click())
    load(0, 1, 2)
    await poll()
    expect(api.postAlertStates).toHaveBeenLastCalledWith('shown', ['set:student:rpe_over:2026-12-19:row:1'])
    expect(document.querySelector('.training-alert-stack')?.textContent).toContain('RPE 超了 3 组')
    expect(bell().textContent).toBe('1')
    await poll()
    expect(api.postAlertStates).toHaveBeenCalledTimes(2)
    expect(document.querySelector('.training-alert-stack')).not.toBeNull()
  })

  it('051 keeps polling when the state request stalls', async () => {
    api.realEditor = true
    vi.useFakeTimers()
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    api.getAlertStates.mockReturnValueOnce(new Promise(() => {}))
    await openAlerts()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(bell().textContent).toBe('1')
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    expect(host.querySelector('.training-alert-banners')?.textContent).toContain('计划还剩 1 天')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(api.postAlertStates).toHaveBeenCalledWith('shown', ['ending:p:3'])
  })

  it('051 retries a failed shown write without flashing the same banner again', async () => {
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    api.getAlertStates.mockImplementation(async () => ({ states: [] }))
    api.postAlertStates.mockRejectedValueOnce(new Error('offline'))
    await openAlerts()
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    api.postAlertStates.mockReturnValueOnce(new Promise(() => {}))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(api.postAlertStates).toHaveBeenCalledTimes(2)
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    expect(bell().textContent).toBe('1')
  })

  it('051 waits for a visible page before recording an in-flight batch', async () => {
    let ready!: () => void
    api.getAlertStates.mockReturnValueOnce(new Promise(resolve => { ready = () => resolve({ states: [] }) }))
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    await openAlerts()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); ready(); await settle() })
    expect(api.postAlertStates).not.toHaveBeenCalled()
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    visibility.mockRestore()
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(api.postAlertStates).toHaveBeenCalledWith('shown', ['ending:p:3'])
    expect(document.querySelector('.training-alert-stack')).not.toBeNull()
  })

  it.each([[1, '1'], [9, '9'], [12, '12'], [120, '99+']] as const)('051 displays the bell count for %i cards', async (count, label) => {
    const students = Array.from({ length: count }, (_, i) => ({ id: i ? 'student-' + i : 'student', display_name: '学员' + i, status: 'active' }))
    api.refreshCoachStudents.mockResolvedValue(students)
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: students.map(s => ({
      ...endingAlert, student_id: s.id, plan_id: 'plan-' + s.id,
    })) })
    await openAlerts()
    expect(bell().textContent).toBe(label)
    expect(bell().getAttribute('aria-label')).toBe('训练提醒 (' + count + ')')
    act(() => bell().click())
    expect(alertList().querySelectorAll('article')).toHaveLength(count)
  })

  it('051 accepts a newly polled alert while the new plan dialog is open', async () => {
    await openAlerts()
    await act(async () => { api.captureEditorProps.mock.lastCall![0].onNewPlan(); await settle() })
    const dialog = host.querySelector('form[role="dialog"]')
    expect(dialog).not.toBeNull()
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    const stack = document.querySelector<HTMLElement>('.training-alert-stack')!
    expect(stack.textContent).toContain('计划还剩 1 天')
    await act(async () => { clickButton(stack, '×'); await settle() })
    expect(dialog?.isConnected).toBe(true)
    expect(stack.isConnected).toBe(false)
    expect(bell().textContent).toBe('')
  })

  it('051 keeps shown alerts only in the bell and dismisses them there', async () => {
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    api.getAlertStates.mockResolvedValue({ states: [{ key: 'ending:p:3', shown_at: '2026-12-09', dismissed_at: null }] })
    await openAlerts()
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    expect(bell().textContent).toBe('1')
    act(() => bell().click())
    await act(async () => { clickButton(alertList(), '×'); await settle() })
    expect(api.postAlertStates).toHaveBeenCalledWith('dismissed', ['ending:p:3'])
    expect(bell().textContent).toBe('')
  })

  it.each(['404', 'write failure'])('051 falls back to local dismissal on %s', async failure => {
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    if (failure === '404') api.getAlertStates.mockRejectedValue(new ApiException(404, 'NOT_FOUND'))
    else api.postAlertStates.mockRejectedValue(new Error('offline'))
    await openAlerts()
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    expect(bell().textContent).toBe('1')
    act(() => bell().click())
    await act(async () => { clickButton(alertList(), '×'); await settle() })
    expect(bell().textContent).toBe('')
    expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual(['p:3'])
    if (failure === '404') expect(api.postAlertStates).not.toHaveBeenCalled()
  })

  it.each([true, false])('051 migrates legacy dismissals and deletes only after success (%s)', async succeeds => {
    localStorage.setItem(storageKey, JSON.stringify(['p:3', 'q:0']))
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [endingAlert] })
    if (!succeeds) api.postAlertStates.mockRejectedValue(new Error('offline'))
    await openAlerts()
    expect(api.postAlertStates).toHaveBeenCalledOnce()
    expect(api.postAlertStates).toHaveBeenCalledWith('dismissed', ['ending:p:3', 'ending:q:0'])
    expect(localStorage.getItem(storageKey)).toBe(succeeds ? null : '["p:3","q:0"]')
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    expect(bell().textContent).toBe('')
  })

  it('043 opens the alert day in another plan for the already selected student and keeps red banners for the visit', async () => {
    api.realEditor = true
    const other = { ...plan('草稿'), id: 'draft', days: [] }
    const target = plan('提醒训练日', 'published')
    target.plan_weeks = 2
    target.end_date = '2026-01-18'
    const firstDay = target.days[0]
    const exercise = firstDay.exercises[0]
    target.days.push({ ...firstDay, id: 'second-week', week_number: 2, exercises: [
      { ...exercise, id: 'other-row', plan_day_id: 'second-week' },
      { ...exercise, id: 'alert-row', sort_order: 1, plan_day_id: 'second-week', sets: [1, 2, 3].map(n => ({
        ...exercise.sets[0], id: 'set-' + n, set_number: n, plan_exercise_id: 'alert-row',
      })) },
    ] })
    localStorage.setItem('mpw.lastPlan.student', other.id)
    api.getStudentPlans.mockResolvedValue([other, target])
    api.getPlan.mockImplementation(async id => id === other.id ? other : target)
    const item = { date: '2026-12-08', plan_day_id: 'second-week', plan_exercise_id: 'alert-row', exercise_id: 'exercise', set_index: 2 }
    let seen = false
    api.markPlanViewed.mockImplementation(async () => { seen = true })
    api.getOverviewAlerts.mockImplementation(async () => ({ generated_at: '', plan_ending: [], training: seen ? [] : [{
      student_id: 'student', latest_at: item.date, items: [
        { ...item, type: 'rpe_over', actual_rpe: '9', target_rpe: '8' },
        { ...item, type: 'incomplete', reason: 'failed' },
      ],
    }] }))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    const stack = document.querySelector<HTMLElement>('.training-alert-stack')
    expect(stack).not.toBeNull()
    act(() => bell().click())
    await act(async () => { clickButton(alertList(), '查看'); await settle() })
    expect(bell().textContent).toBe('')
    expect(alertList()).toBeNull()
    expect(api.captureEditorProps.mock.lastCall![0]).toMatchObject({ currentPlanId: target.id,
      dayIntent: { planDayId: 'second-week', planExerciseId: 'alert-row', setIndex: 2 } })
    expect(host.querySelector('.block-edit-head')).not.toBeNull()
    expect(host.querySelector('.row-sel[data-alert-set-index="2"] .overview-set-highlight')?.textContent).toBe('第 3 组')
    expect(host.querySelector('.row-sel .set-numbers [data-alert-highlight="true"]')?.textContent).toBe('3')
    expect(api.markPlanViewed).toHaveBeenCalledWith('student')
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    const banners = host.querySelector<HTMLElement>('.training-alert-banners')!
    expect(banners.querySelectorAll('button')).toHaveLength(2)
    const token = api.captureEditorProps.mock.lastCall![0].dayIntent.token
    await act(async () => { clickButton(banners, '定位'); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0].dayIntent.token).not.toBe(token)
    await act(async () => { banners.querySelectorAll('button')[1].click(); await settle() })
    expect(measurement).toHaveBeenCalledWith('incomplete','shown',expect.objectContaining({ plan_id:target.id, student_id:'student' }))
    await act(async () => { clickNav(host, '总览'); await settle() })
    await act(async () => { clickNav(host, '计划工作台'); await settle() })
    expect(host.querySelector('.training-alert-banners')).toBeNull()
  })

  it('043 closes the prior plan confirmation and command palette when navigating from a toast', async () => {
    api.getPlan.mockResolvedValue(plan('原计划', 'published'))
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [{
      student_id: 'student', plan_id: 'plan', plan_name: '原计划', end_date: '2026-12-31', days_left: 2,
    }] })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    await act(async () => { api.captureEditorProps.mock.lastCall![0].onMarkComplete(); await settle() })
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })); await settle() })
    expect(host.querySelector('.command-palette')).not.toBeNull()
    await act(async () => { clickButton(document.querySelector('.training-alert-stack')!, '去排下周'); await settle() })
    expect(host.querySelector('.command-palette')).toBeNull()
    expect(host.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    expect(host.querySelector<HTMLInputElement>('[role="dialog"] input[type="date"]')?.value).toBe('2027-01-01')
  })

  it('043 leaves the current plan and alert intact if the target training day no longer exists', async () => {
    api.getPlan.mockResolvedValue(plan('保留我'))
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', plan_ending: [], training: [{
      student_id: 'student', latest_at: '2026-12-08', items: [{ type: 'incomplete', date: '2026-12-08',
        plan_day_id: 'removed', plan_exercise_id: 'row', exercise_id: 'exercise', set_index: 0, reason: 'failed' }],
    }] })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    await act(async () => { clickButton(document.querySelector('.training-alert-stack')!, '查看'); await settle() })
    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('保留我')
    expect(document.querySelector('.training-alert-stack')).not.toBeNull()
    expect(api.markPlanViewed).not.toHaveBeenCalled()
  })

  it.each(['offline', 'write failed'])('053 restores a single set dismissal after reload and retries it when online (%s)', async failure => {
    const item = { date: '2026-12-08', plan_day_id: 'day', plan_exercise_id: 'row', exercise_id: 'exercise', set_index: 0 }
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', plan_ending: [], training: [{
      student_id: 'student', latest_at: item.date, items: [
        { ...item, type: 'rpe_over', actual_rpe: '9', target_rpe: '8' },
        { ...item, type: 'incomplete', reason: 'failed' },
      ],
    }] })
    if (failure === 'offline') api.getAlertStates.mockRejectedValueOnce(new Error('offline'))
    await openAlerts()
    if (failure === 'write failed') api.postAlertStates.mockRejectedValueOnce(new Error('offline'))
    act(() => bell().click())
    await act(async () => { clickButton(alertList(), '×'); await settle() })
    expect(bell().textContent).toBe('1')
    api.postAlertStates.mockClear()
    act(() => { root.unmount(); root = createRoot(host) })
    await openAlerts()
    expect(bell().textContent).toBe('1')
    expect(alertList().querySelector('article')?.dataset.kind).toBe('incomplete')
    expect(api.postAlertStates).toHaveBeenCalledWith('dismissed', ['set:student:rpe_over:2026-12-08:row:0'])
  })

  it('053 dismisses one red type without navigating and keeps the opening batch when new sets arrive', async () => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('训练计划'))
    const item = { date: '2026-12-08', plan_day_id: 'day', plan_exercise_id: 'plan-exercise', exercise_id: 'exercise', set_index: 0 }
    let seen = false, fresh = false
    api.markPlanViewed.mockImplementation(async () => { seen = true })
    api.getOverviewAlerts.mockImplementation(async () => ({ plan_ending: [], generated_at: '', training: fresh || !seen ? [{
      student_id: 'student', latest_at: item.date, items: fresh
        ? [{ ...item, set_index: 1, type: 'rpe_over', actual_rpe: '10', target_rpe: '7' }]
        : [{ ...item, type: 'rpe_over', actual_rpe: '9', target_rpe: '8' }, { ...item, type: 'incomplete', reason: 'failed' }],
    }] : [] }))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(host.querySelector('.block-edit-head')).toBeNull()
    await act(async () => { clickButton(document.querySelector('.training-alert-stack')!, '×'); await settle() })
    expect(api.markPlanViewed).not.toHaveBeenCalled()
    const key = 'set:student:rpe_over:2026-12-08:plan-exercise:0'
    expect(api.postAlertStates).toHaveBeenCalledWith('dismissed', [key])
    expect(bell().textContent).toBe('1')
    expect(alertList().querySelector('article')?.dataset.kind).toBe('incomplete')
    api.getAlertStates.mockResolvedValue({ states: [{ key, dismissed_at: item.date, shown_at: item.date }] })
    await act(async () => { root.unmount(); root = createRoot(host); root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(bell().textContent).toBe('1')
    expect(alertList().querySelector('article')?.dataset.kind).toBe('incomplete')
    await act(async () => { clickButton(alertList(), '×'); await settle() })
    expect(api.markPlanViewed).toHaveBeenCalledWith('student')
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    expect(host.querySelector('.block-edit-head')).toBeNull()
    expect(host.querySelector('.training-alert-banners')?.textContent).toContain('RPE 9（计划 8）')
    fresh = true
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(document.querySelector('.training-alert-stack')?.textContent).toContain('RPE 10（计划 7）')
    expect(host.querySelector('.training-alert-banners')?.textContent).toContain('RPE 9（计划 8）')
    fresh = false
    await act(async () => { root.unmount(); root = createRoot(host); root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    expect(host.querySelector('.training-alert-banners')).toBeNull()
  })

  it('043 resolves the alert against the student selected on the board even while another editor plan is cached', async () => {
    const first = plan('甲计划'), second = { ...plan('乙计划', 'published'), id: 'second', trainee_id: 'b' }
    second.days[0].id = 'day-b'
    api.refreshCoachStudents.mockResolvedValue(['student', 'b'].map(id => ({ id, display_name: id, status: 'active' })))
    api.getStudentPlans.mockImplementation(async id => [id === 'b' ? second : first])
    api.getPlan.mockImplementation(async id => id === 'second' ? second : first)
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', plan_ending: [], training: [{
      student_id: 'b', latest_at: '2026-12-08', items: [{ type: 'incomplete', date: '2026-12-08',
        plan_day_id: 'day-b', plan_exercise_id: 'plan-exercise', exercise_id: 'exercise', set_index: 0, reason: 'failed' }],
    }] })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    await act(async () => { clickNav(host, '总览'); await settle() })
    await act(async () => { clickButton(document.querySelector('.training-alert-stack')!, '查看'); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0]).toMatchObject({ currentStudentId: 'b', currentPlanId: second.id,
      dayIntent: { planDayId: 'day-b' } })
  })

  it.each(['manual', 'import'])('043 keeps the selected student when a previous %s plan creation finishes late', async method => {
    const first = plan('甲计划'), second = { ...plan('乙计划', 'published'), id: 'second', trainee_id: 'b' }
    const created = { ...first, id: 'created-for-a' }
    let finish!: () => void | Promise<void>
    api.createPlan.mockImplementation(() => new Promise(resolve => { finish = () => resolve(created) }))
    vi.mocked(planImports.getImportStatus).mockResolvedValue(importAvailable)
    vi.spyOn(importDialog, 'ImportPlanDialog').mockImplementation(props => (
      <button onClick={() => { finish = () => props.onCreated({ plan: created, weeks: [], weekdays: [0], exercises: [] }) }}>开始导入</button>
    ))
    api.refreshCoachStudents.mockResolvedValue(['student', 'b'].map(id => ({ id, display_name: id, status: 'active' })))
    api.getStudentPlans.mockImplementation(async id => [id === 'b' ? second : first])
    api.getPlan.mockImplementation(async id => id === 'second' ? second : id === created.id ? created : first)
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', plan_ending: [], training: [{
      student_id: 'b', latest_at: '2026-12-08', items: [{ type: 'incomplete', date: '2026-12-08',
        plan_day_id: 'day', plan_exercise_id: 'plan-exercise', exercise_id: 'exercise', set_index: 0, reason: 'failed' }],
    }] })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    if (method === 'import') {
      await act(async () => { api.captureEditorProps.mock.lastCall![0].onImportPlan(); await settle() })
      act(() => clickButton(host, '开始导入'))
    } else {
      await act(async () => { api.captureEditorProps.mock.lastCall![0].onNewPlan(); await settle() })
      await act(async () => { host.querySelector('form[role="dialog"]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await settle() })
    }
    await act(async () => { clickButton(document.querySelector('.training-alert-stack')!, '查看'); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0]).toMatchObject({ currentStudentId: 'b', currentPlanId: second.id })
    await act(async () => { await finish(); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0]).toMatchObject({ currentStudentId: 'b', currentPlanId: second.id })
    expect(api.markPlanViewed).toHaveBeenCalledWith('b')
  })

  it('043 plans the next week for the alert student and dismisses just the countdown toast', async () => {
    api.realEditor = true
    const target = studentPlan({ id: 'second', studentId: 'b', name: '乙计划' })
    api.refreshCoachStudents.mockResolvedValue(['student', 'b'].map(id => ({ id, display_name: id, status: 'active' })))
    api.getStudentPlans.mockImplementation(async id => [id === 'b' ? target : plan('甲计划')])
    api.getPlan.mockImplementation(async id => id === 'second' ? target : plan('甲计划'))
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [{
      student_id: 'b', plan_id: 'second', plan_name: '乙计划', end_date: '2026-12-31', days_left: 2,
    }] })
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    for (const label of ['总览', '追踪', '动作库']) {
      await act(async () => { clickNav(host, label); await settle() })
      expect(document.querySelector('.training-alert-stack')?.textContent).toContain('计划还剩 2 天')
    }
    const stack = document.querySelector<HTMLElement>('.training-alert-stack')
    expect(stack).not.toBeNull()
    await act(async () => { clickButton(stack!, '去排下周'); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0].currentStudentId).toBe('b')
    expect(host.querySelector<HTMLInputElement>('[role="dialog"] input[type="date"]')?.value).toBe('2027-01-01')
    expect(stack!.isConnected).toBe(true)
    await act(async () => { clickButton(stack!, '×'); await settle() })
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    expect(api.postAlertStates).toHaveBeenCalledWith('dismissed', ['ending:second:3'])
    expect(localStorage.getItem(storageKey)).toBeNull()
    api.getAlertStates.mockResolvedValue({ states: [{ key: 'ending:second:3', shown_at: null, dismissed_at: '2026-12-28' }] })
    expect(host.querySelector('.training-alert-banners')?.textContent).toContain('计划还剩 2 天')
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
    await act(async () => { root.unmount(); root = createRoot(host); root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [{
      student_id: 'b', plan_id: 'second', plan_name: '乙计划', end_date: '2026-12-31', days_left: 0,
    }] })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(document.querySelector('.training-alert-stack')?.textContent).toContain('计划今天结束')
    api.getOverviewAlerts.mockResolvedValue({ generated_at: '', training: [], plan_ending: [] })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(document.querySelector('.training-alert-stack')).toBeNull()
  })

  it('019 rejects a request in the overview after opening its onboarding details', async () => {
    api.getPlan.mockResolvedValue(plan('计划'))
    api.getBindRequests.mockResolvedValue([bindRequest])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    await act(async () => { clickNav(host, '总览'); await settle() })
    await act(async () => host.querySelector<HTMLElement>('.request-row')!.click())
    expect(host.querySelector('.request-detail')).not.toBeNull()
    expect(host.querySelector('.request-card')?.textContent).not.toContain('INVITE')
    await act(async () => { host.querySelector<HTMLButtonElement>('.request-reject')!.click(); await settle() })
    expect(api.rejectBindRequest).not.toHaveBeenCalled()
    await act(async () => { host.querySelector<HTMLButtonElement>('.request-dialog button[type=submit]')!.click(); await settle() })
    expect(promptDialog()).toBeNull()
    expect(api.rejectBindRequest).toHaveBeenCalledWith('request')
    expect(host.querySelector('.request-card')).toBeNull()
    expect(host.querySelector('.overview-requests')?.textContent).toContain('暂无新申请')
  })

  it('019 refreshes alerts only while visible and plan-viewed failures never block editing', async () => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    api.getPlan.mockResolvedValue(plan('可用计划'))
    api.markPlanViewed.mockRejectedValue(new Error('offline'))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('可用计划')
    expect(api.markPlanViewed).not.toHaveBeenCalled()
    await act(async () => { clickNav(host, '总览'); await settle() })
    await act(async () => { clickButton([...host.querySelectorAll<HTMLElement>('[data-category=schedule] .trow')].find(row => row.querySelector('.tn')?.textContent === '学员')!, '去排'); await settle() })
    expect(api.markPlanViewed).toHaveBeenCalledWith('student')
    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('可用计划')
    const before = api.getOverviewAlerts.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); await settle() })
    expect(api.getOverviewAlerts).toHaveBeenCalledTimes(before + 1)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); await settle() })
    expect(api.getOverviewAlerts).toHaveBeenCalledTimes(before + 1)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  })

  it('032 new coach opens the overview invitation from a read-only sample', async () => {
    api.refreshCoachStudents.mockResolvedValue([])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(api.captureEditorProps.mock.lastCall?.[0].readOnly).toBe(true)
    expect(host.textContent).toContain('还没有学员')
    await act(async () => { clickButton(host, '邀请学员'); await settle() })
    expect(host.querySelector('.overview-invite')).not.toBeNull()
    expect(host.querySelector('.overview-requests')?.textContent).toContain('暂无新申请')
    expect(host.querySelector('.gh')).toBeNull()
    expect(host.querySelector('.requests-empty small')).toBeNull()
    expect(api.createPlan).not.toHaveBeenCalled()
  })

  it('shares the overview invitation across both previews and exits them after accepting the first request', async () => {
    api.realEditor = true
    api.refreshCoachStudents.mockResolvedValueOnce([]).mockResolvedValue([
      { id: bindRequest.student_id, display_name: bindRequest.display_name, status: 'active', evaluation: null },
    ])
    api.getBindRequests.mockResolvedValueOnce([bindRequest]).mockResolvedValue([])
    api.getStudentPlans.mockResolvedValue([])
    api.getInviteCodes.mockResolvedValue([{ code: 'ABCDEF2345', type: 'personal_permanent', revoked_at: null }])
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(host.querySelector('.plan-editor')?.closest('[inert]')).toBeTruthy()
    expect(host.querySelector('.plan-context-bar')?.textContent).toContain('示例学员')
    expect(host.querySelector('.plan-autosave-status')).toBeNull()
    expect(host.querySelector('.block-history')?.textContent).not.toContain('画像载入中')
    const qr = () => host.querySelector<HTMLImageElement>('.overview-invite img')?.src
    const sampleQr = qr()
    expect(sampleQr).toMatch(/^data:image/)
    for (const tab of ['追踪', '总览']) {
      await act(async () => { clickNav(host, tab); await settle() })
      expect(qr()).toBe(sampleQr)
      expect(host.querySelector('.overview-invitation-copy strong')?.textContent).toBe('ABCDEF2345')
    }
    expect(api.getInviteCodes).toHaveBeenCalledOnce()
    for (const write of [api.createPlan, api.batchDays, api.reconcilePlan, api.putPendingRevision, api.deletePendingRevision]) {
      expect(write).not.toHaveBeenCalled()
    }
    await act(async () => host.querySelector<HTMLButtonElement>('.request-actions .accept')!.click())
    await act(settle)
    expect(host.querySelector('.roster-preview-message')).toBeNull()
    expect(host.querySelector('.wall .card')?.textContent).toContain(bindRequest.display_name)
    await act(async () => { clickNav(host, '追踪'); await settle() })
    expect(host.querySelector('.student-select')?.textContent).toBe(bindRequest.display_name)
    expect(host.querySelector('.preview-invite')).toBeNull()
    await act(async () => { clickNav(host, '计划工作台'); await settle() })
    expect(host.querySelector('.preview-content')).toBeNull()
    expect(host.querySelector('.plan-context-bar')?.textContent).toContain(bindRequest.display_name)
  })

  it('loads the first real plan when a binding arrives on refocus', async () => {
    api.refreshCoachStudents.mockResolvedValueOnce([]).mockResolvedValue([
      { id: 'student', display_name: '学员', status: 'active', evaluation: null },
    ])
    api.getStudentPlans.mockResolvedValue([plan('新绑定计划')])
    api.getPlan.mockResolvedValue(plan('新绑定计划'))
    await act(async () => { root.render(<PlanWorkspace me={me} onLogout={() => {}} />); await settle() })
    expect(host.textContent).toContain('还没有学员')
    await act(async () => { window.dispatchEvent(new Event('focus')); await settle() })
    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('新绑定计划')
    expect(host.textContent).not.toContain('还没有学员')
    expect(api.createPlan).not.toHaveBeenCalled()
  })

  it('loads one exercise-stats overview request per student during foreground and roster hydration', async () => {
    api.getPlan.mockResolvedValue(plan('概览请求去重'))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })

    expect(api.getExerciseStatsOverview).toHaveBeenCalledTimes(1)
    expect(api.getExerciseStatsOverview).toHaveBeenCalledWith('student')
  }, 15_000)

  describe('roster preload', () => {
    const roster = [
      { id: 'a', display_name: '甲', status: 'active' },
      { id: 'b', display_name: '乙', status: 'active' },
    ]
    const planA = { ...plan('甲的训练备注'), trainee_id: 'a' }
    const planB = { ...plan('乙的训练备注'), id: 'plan-b', trainee_id: 'b', name: '乙的周期' }

    beforeEach(() => {
      api.refreshCoachStudents.mockResolvedValue(roster)
      api.getStudentPlans.mockImplementation(async id => [planA, planB].filter(plan => plan.trainee_id === id))
      api.getPlan.mockImplementation(async id => id === planA.id ? planA : planB)
    })

    const mount = () => act(async () => {
      root.render(<PlanWorkspace me={me} onLogout={vi.fn()} />)
      await settle()
    })
    const switchTo = (id: string) => act(async () => {
      host.querySelector<HTMLButtonElement>(`[data-testid="switch-${id}"]`)!.click()
      await settle()
    })
    async function pauseBeforeB() {
      let finishVideos!: () => void
      api.getStudentVideos.mockImplementationOnce(() => new Promise(resolve => { finishVideos = () => resolve([]) }))
      await mount()
      expect(api.getStudentVideos).toHaveBeenCalledWith('a')
      return () => act(async () => { finishVideos(); await settle() })
    }
    function holdNextPlanList() {
      let resolve!: (rows: PlanResponse[]) => void
      let reject!: (error: Error) => void
      api.getStudentPlans.mockImplementationOnce(() => new Promise<PlanResponse[]>((ok, fail) => {
        resolve = ok
        reject = fail
      }))
      return {
        finish: (rows: PlanResponse[]) => act(async () => { resolve(rows); await settle() }),
        fail: () => act(async () => { reject(new Error('offline')); await settle() }),
      }
    }

    it('A opens the selected athlete’s plan with one plan-list request', async () => {
      const resume = await pauseBeforeB()
      const plans = holdNextPlanList()
      await switchTo('b')
      await resume()
      await plans.finish([planB])

      expect(host.querySelector('[data-testid="plan-options"]')?.textContent).toBe('乙的周期')
      expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('乙的训练备注')
      expect(api.getStudentPlans.mock.calls.filter(([id]) => id === 'b')).toHaveLength(1)
      expect(api.getStudentPlanHandoff).toHaveBeenCalledWith('b')
    })

    it('B resolves paused deadlifts using the selected athlete’s sumo stance', async () => {
      api.listExercises.mockResolvedValue([exercise,
        { ...exercise, id: 'conv', name: '传统暂停硬拉' }, { ...exercise, id: 'sumo', name: '相扑暂停硬拉' },
      ])
      const resume = await pauseBeforeB()
      let finishProfile!: () => void
      api.getStudentOnboarding.mockImplementationOnce(() => new Promise(resolve => {
        finishProfile = () => resolve({ deadlift_style: 'sumo' })
      }))
      await switchTo('b')
      await resume()
      await act(async () => { finishProfile(); await settle() })

      expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('乙的训练备注')
      const index = api.captureEditorProps.mock.lastCall![0].exerciseIndex
      expect(index.resolve('暂停硬拉')?.name).toBe('相扑暂停硬拉')
      expect(api.getStudentOnboarding.mock.calls.filter(([id]) => id === 'b')).toHaveLength(1)
    })

    it('C keeps the draft on the overview after switching A → B → A', async () => {
      const resume = await pauseBeforeB()
      const plans = holdNextPlanList()
      await switchTo('b')
      await switchTo('a')
      expect(host.querySelector('[data-testid="current-student"]')?.textContent).toBe('a')
      // A competing list returning empty would replace B’s pending draft in the cache.
      api.getStudentPlans.mockResolvedValue([])
      await resume()
      await plans.finish([planB])
      await act(async () => { clickNav(host, '总览'); await settle() })

      const row = [...host.querySelectorAll('[data-category=schedule] .trow')]
        .find(item => item.querySelector('.tn')?.textContent === '乙')
      expect(row?.querySelector('small')?.textContent).toBe('草稿没发布')
    })

    it('D retries a failed foreground list and finishes preloading the next athlete', async () => {
      api.refreshCoachStudents.mockResolvedValue([...roster, { id: 'c', display_name: '丙', status: 'active' }])
      const resume = await pauseBeforeB()
      const plans = holdNextPlanList()
      await switchTo('b')
      await resume()
      await plans.fail()

      expect(api.getStudentPlans.mock.calls.filter(([id]) => id === 'b')).toHaveLength(2)
      expect(api.getStudentPlanHandoff).toHaveBeenCalledWith('b')
      expect(api.getStudentVideos).toHaveBeenCalledWith('c')
    })

    it('E keeps the profile read by a new preload after accepting a binding', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 11, 30, 12))
      api.getBindRequests.mockResolvedValueOnce([bindRequest]).mockResolvedValue([])
      const added = { id: bindRequest.student_id, display_name: bindRequest.display_name, status: 'active' }
      api.refreshCoachStudents.mockResolvedValueOnce(roster).mockResolvedValue([...roster, added])
      let finishOld!: () => void
      api.getStudentOnboarding.mockResolvedValueOnce(null).mockImplementationOnce(() => new Promise(resolve => {
        finishOld = () => resolve(null)
      })).mockImplementation(async id => id === 'b' ? { is_competing: true, competition_date: '2027-01-10' } : null)
      await mount()
      expect(api.getStudentOnboarding.mock.calls).toEqual([['a'], ['b']])
      await act(async () => { clickNav(host, '总览'); await settle() })
      await act(async () => { host.querySelector<HTMLButtonElement>('.request-actions .accept')!.click(); await settle() })
      await act(async () => { finishOld(); await settle() })

      expect(host.querySelector('.timeline-scroll .mt')?.getAttribute('title')).toBe('乙')
    })

    it('waits for the newer foreground list when the same athlete is opened again', async () => {
      const resume = await pauseBeforeB()
      const first = holdNextPlanList()
      await switchTo('b')
      await resume()
      await switchTo('a')
      const second = holdNextPlanList()
      await switchTo('b')
      await first.finish([])
      expect(api.getStudentPlans.mock.calls.filter(([id]) => id === 'b')).toHaveLength(2)
      expect(api.getStudentPlanHandoff).not.toHaveBeenCalledWith('b')

      await second.finish([planB])
      expect(host.querySelector('[data-testid="plan-options"]')?.textContent).toBe('乙的周期')
      expect(api.getStudentPlanHandoff).toHaveBeenCalledWith('b')
    })
  })

  it('silently boots with catalog ordering when usage stats are unavailable', async () => {
    api.getExerciseUsageStats.mockRejectedValue(new Error('404'))
    api.getPlan.mockResolvedValue(plan('频次接口降级'))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })

    expect(api.getExerciseUsageStats).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('频次接口降级')
    expect(host.textContent).not.toContain('无法连接后端')
  }, 15_000)

  it('keeps the first student workspace usable when roster badge loading fails', async () => {
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student', display_name: '首位学员', status: 'active', evaluation: null },
      { id: 'student-2', display_name: '后台失败学员', status: 'active', evaluation: null },
    ])
    api.getStudentPlans.mockImplementation((studentId: string) => (
      studentId === 'student'
        ? Promise.resolve([plan('首位学员仍可编辑')])
        : Promise.reject(new Error('rate limited'))
    ))
    api.getStudentVideos.mockImplementation((studentId: string) => (
      studentId === 'student'
        ? Promise.resolve([])
        : Promise.reject(new Error('video unavailable'))
    ))
    api.getPlan.mockResolvedValue(plan('首位学员仍可编辑'))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })

    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('首位学员仍可编辑')
    expect(host.textContent).not.toContain('无法连接后端')
    expect(host.querySelector('.coach-statusbar')?.textContent).not.toContain('待排')
    const studentTab = [...host.querySelectorAll('button')].find((item) => item.firstElementChild?.textContent === '计划工作台')
    expect(studentTab?.querySelector('.coach-nav-badge')).toBeNull()
  }, 15_000)

  it('retries a workspace boot failure without logging out or clearing draft mirrors', async () => {
    const onLogout = vi.fn()
    const mirrorKey = 'meetpr.planEditor.draftMirror.keep-me'
    window.localStorage.setItem(mirrorKey, 'local-draft')
    api.refreshCoachStudents.mockRejectedValueOnce(new Error('offline'))
    api.getPlan.mockResolvedValue(plan('重试后恢复'))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={onLogout} me={me} />)
      await settle()
    })
    expect(host.textContent).toContain('无法连接后端')

    await act(async () => {
      clickButton(host, '重试')
      await settle()
    })

    expect(host.querySelector('[data-testid="editor-note"]')?.textContent).toBe('重试后恢复')
    expect(onLogout).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(mirrorKey)).toBe('local-draft')
  }, 15_000)

  it('retries the failed student switch in place and restores that student context', async () => {
    const studentAPlan = studentPlan({ id: 'plan-a', studentId: 'student-a', name: '甲学员计划' })
    const studentBPlan = studentPlan({ id: 'plan-b', studentId: 'student-b', name: '乙学员计划' })
    let studentBRequests = 0
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student-a', display_name: '甲学员', status: 'active', evaluation: null },
      { id: 'student-b', display_name: '乙学员', status: 'active', evaluation: null },
    ])
    api.getStudentPlans.mockImplementation((id: string) => {
      if (id === 'student-a') return Promise.resolve([studentAPlan])
      studentBRequests += 1
      if (studentBRequests === 1) return Promise.resolve([])
      if (studentBRequests === 2) return Promise.reject(new Error('switch failed'))
      return Promise.resolve([studentBPlan])
    })
    api.getPlan.mockImplementation((id: string) => Promise.resolve(id === 'plan-a' ? studentAPlan : studentBPlan))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="switch-student-b"]')?.click()
      await settle()
    })
    expect(host.textContent).toContain('切换学员失败')

    await act(async () => {
      clickButton(host, '重试')
      await settle()
    })

    expect(api.getStudentPlans).toHaveBeenCalledTimes(4)
    expect(host.querySelector('[data-testid="current-student"]')?.textContent).toBe('student-b')
    expect(host.querySelector('[data-testid="plan-options"]')?.textContent).toBe('乙学员计划')
  }, 15_000)

  it('keeps create-plan unavailable while a student switch is pending, then shows it for a confirmed empty plan list', async () => {
    const studentAPlan = studentPlan({ id: 'plan-a', studentId: 'student-a', name: '甲学员计划' })
    let resolveBackgroundB!: (rows: PlanResponse[]) => void
    let resolveForegroundB!: (rows: PlanResponse[]) => void
    let studentBRequests = 0
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student-a', display_name: '甲学员', status: 'active', evaluation: null },
      { id: 'student-b', display_name: '乙学员', status: 'active', evaluation: null },
    ])
    api.getStudentPlans.mockImplementation((id: string) => {
      if (id === 'student-a') return Promise.resolve([studentAPlan])
      studentBRequests += 1
      return new Promise<PlanResponse[]>((resolve) => {
        if (studentBRequests === 1) resolveBackgroundB = resolve
        else resolveForegroundB = resolve
      })
    })
    api.getPlan.mockResolvedValue(studentAPlan)

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="switch-student-b"]')?.click()
      await settle()
    })

    expect(host.textContent).toContain('加载中…')
    expect(host.textContent).not.toContain('乙学员 暂无计划')
    expect([...host.querySelectorAll('button')].some((button) => button.textContent?.includes('新建周期'))).toBe(false)

    await act(async () => {
      resolveForegroundB([])
      await settle()
    })

    expect(host.textContent).toContain('乙学员 暂无计划')
    expect([...host.querySelectorAll('button')].some((button) => button.textContent?.includes('新建周期'))).toBe(true)

    await act(async () => {
      resolveBackgroundB([])
      await settle()
    })
  }, 15_000)

  it('切换学员时清空旧计划挂载，且较早的后台计划响应不能覆盖较新的结果', async () => {
// Keep the “next week” expectation stable: these fixtures cover Aug 3–9.
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-07-27T12:00:00Z'))
    const studentAPlan = studentPlan({
      id: 'plan-a',
      studentId: 'student-a',
      name: '甲学员计划',
      status: 'published',
      startDate: '2026-08-03',
      endDate: '2026-08-09',
    })
    const studentBPlan = studentPlan({
      id: 'plan-b',
      studentId: 'student-b',
      name: '乙学员最新计划',
      status: 'published',
      startDate: '2026-08-03',
      endDate: '2026-08-09',
    })
    let resolveBackgroundB!: (rows: PlanResponse[]) => void
    let resolveForegroundB!: (rows: PlanResponse[]) => void
    let studentBRequests = 0
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student-a', display_name: '甲学员', status: 'active', evaluation: null },
      { id: 'student-b', display_name: '乙学员', status: 'active', evaluation: null },
    ])
    api.getStudentPlans.mockImplementation((id: string) => {
      if (id === 'student-a') return Promise.resolve([studentAPlan])
      studentBRequests += 1
      return new Promise<PlanResponse[]>((resolve) => {
        if (studentBRequests === 1) resolveBackgroundB = resolve
        else resolveForegroundB = resolve
      })
    })
    api.getPlan.mockImplementation((id: string) => Promise.resolve(id === 'plan-a' ? studentAPlan : studentBPlan))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    expect(host.querySelector('[data-testid="plan-options"]')?.textContent).toBe('甲学员计划')

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="switch-student-b"]')?.click()
      await settle()
    })
    expect(host.querySelector('[data-testid="current-student"]')?.textContent).toBe('student-b')
    expect(host.querySelector('[data-testid="plan-options"]')?.textContent).toBe('')

    await act(async () => {
      resolveForegroundB([studentBPlan])
      await settle()
    })
    expect(host.querySelector('[data-testid="plan-options"]')?.textContent).toBe('乙学员最新计划')

    await act(async () => {
      resolveBackgroundB([])
      await settle()
    })
    expect(host.querySelector('[data-testid="plan-options"]')?.textContent).toBe('乙学员最新计划')
    expect(host.querySelector('.coach-statusbar')?.textContent).not.toContain('待排')
  }, 15_000)

  it('部分计划加载时 404 回退只为已知待排学员显示标签', async () => {
    api.getExerciseStatsOverview.mockResolvedValue(null)
    api.getOverviewAlerts.mockRejectedValue(new ApiException(404, 'NOT_FOUND'))
    let keepSecondPending!: (rows: PlanResponse[]) => void
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student', display_name: '已知待排', status: 'active', evaluation: null },
      { id: 'student-2', display_name: '状态未知', status: 'active', evaluation: null },
    ])
    api.getStudentPlans.mockImplementation((id: string) => (
      id === 'student'
        ? Promise.resolve([])
        : new Promise<PlanResponse[]>((resolve) => { keepSecondPending = resolve })
    ))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })

    expect(host.querySelector('.coach-queue-heading')).toBeNull()
    expect(host.querySelector('.coach-statusbar')?.textContent).not.toContain('待排')

    await act(async () => {
      clickButton(host, '总览')
      await settle()
    })
    expect(host.querySelector('[data-category=schedule]')?.textContent).toContain('已知待排')
    expect(host.querySelector('[data-category=schedule]')?.textContent).not.toContain('状态未知')

    await act(async () => {
      keepSecondPending([])
      await settle()
    })
  }, 15_000)

  it('计划更新后编辑器保留重新拉取的学员进度，忽略较早的响应', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-27T12:00:00Z'))
    const summary = studentPlan({
      id: 'current-plan',
      studentId: 'student',
      name: '当前计划',
      status: 'published',
      startDate: '2026-07-20',
      endDate: '2026-08-02',
    })
    const currentPlan = (dayId: string): PlanWithChildren => ({
      ...summary,
      plan_weeks: 2,
      days: [{ ...plan('动作').days[0], id: dayId, plan_id: summary.id, week_number: 2, completed_at: null }],
    })
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: summary.id, plans: [{ ...summary, handoff_status: 'current' }] })
    const oldPlan = currentPlan('old-day')
    const freshPlan = currentPlan('fresh-day')
    let resolveOld!: (value: PlanWithChildren) => void
    api.getStudentPlans.mockResolvedValue([summary])
    api.publishPlan.mockResolvedValue(summary)
    api.getPlan
      .mockResolvedValueOnce(oldPlan)
      .mockImplementationOnce(() => new Promise<PlanWithChildren>((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce(freshPlan)

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    const editorProps = api.captureEditorProps.mock.calls.at(-1)?.[0] as {
      initialWeeks: Week[]
      onSave?: (weeks: Week[]) => Promise<unknown>
    }
    await act(async () => {
      await editorProps.onSave?.(editorProps.initialWeeks)
      await settle()
    })
    expect(api.captureEditorProps.mock.calls.at(-1)?.[0].studentPlanCursor).toMatchObject({ kind: 'day', dayId: 'fresh-day' })
    await act(async () => {
      resolveOld(oldPlan)
      await settle()
    })
    expect(api.captureEditorProps.mock.calls.at(-1)?.[0].studentPlanCursor).toMatchObject({ kind: 'day', dayId: 'fresh-day' })
  }, 15_000)

  it('反馈刷新后的新视频不会被较早发出的后台响应覆盖', async () => {
    api.realEditor = true
    const selectedPlan = studentPlan({ id: 'plan-a', studentId: 'student-a', name: '视频测试计划' })
    const initialVideo = video('video-a', '刷新前视频')
    const refreshedVideo = video('video-a', '反馈后最新视频')
    const staleVideo = video('video-stale', '后台旧视频')
    let resolveBackgroundVideo!: (rows: StudentVideo[]) => void
    let studentAVideoRequests = 0
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student-a', display_name: '甲学员', status: 'active', evaluation: null },
      { id: 'student-b', display_name: '乙学员', status: 'active', evaluation: null },
    ])
    api.getStudentPlans.mockImplementation((id: string) => (
      Promise.resolve(id === 'student-a' ? [selectedPlan] : [])
    ))
    api.getPlan.mockResolvedValue(selectedPlan)
    api.getStudentVideos.mockImplementation((id: string) => {
      if (id === 'student-b') return Promise.resolve([])
      studentAVideoRequests += 1
      if (studentAVideoRequests === 1) {
        return new Promise<StudentVideo[]>((resolve) => { resolveBackgroundVideo = resolve })
      }
      if (studentAVideoRequests === 2) return Promise.resolve([initialVideo])
      return Promise.resolve([refreshedVideo])
    })

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    await act(async () => {
      await api.captureEditorProps.mock.calls.at(-1)![0].onRefreshVideos('student-a')
      await settle()
    })
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-feedback-video]')?.click()
      await settle()
    })
    const feedback = host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
      setter?.call(feedback, '动作反馈')
      feedback.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.communication-composer footer button')?.click()
      await settle()
    })
    expect(api.postCoachFeedback).toHaveBeenCalledTimes(1)
    await act(async () => { await api.captureEditorProps.mock.calls.at(-1)![0].onRefreshVideos('student-a'); await settle() })
    expect(host.textContent).toContain('反馈后最新视频')

    await act(async () => {
      resolveBackgroundVideo([staleVideo])
      await settle()
    })
    expect(host.textContent).toContain('反馈后最新视频')
    expect(host.textContent).not.toContain('后台旧视频')
  }, 15_000)

  it('切换编辑器学员会同时切换聊天会话', async () => {
    const studentAPlan = studentPlan({ id: 'plan-a', studentId: 'student-a', name: '甲计划' })
    const conversationA: ChatConversation = {
      ...chatConversation(0),
      id: 'conversation-a',
      other_party: { id: 'student-a', display_name: '甲学员' },
    }
    const conversationB: ChatConversation = {
      ...chatConversation(0),
      id: 'conversation-b',
      other_party: { id: 'student-b', display_name: '乙学员' },
    }
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student-a', display_name: '甲学员', status: 'active', evaluation: null },
      { id: 'student-b', display_name: '乙学员', status: 'active', evaluation: null },
    ])
    api.getStudentPlans.mockImplementation((id: string) => Promise.resolve(id === 'student-a' ? [studentAPlan] : []))
    api.getPlan.mockResolvedValue(studentAPlan)
    api.listConversations.mockResolvedValue([conversationA, conversationB])
    api.getStudentVideos.mockImplementation((id: string) => Promise.resolve([
      video(`video-${id}`, id === 'student-a' ? '甲视频' : '乙视频'),
    ]))
    api.getMessages.mockImplementation((conversationId: string) => Promise.resolve({
      messages: [{
        ...chatMessage,
        id: `message-${conversationId}`,
        conversation_id: conversationId,
        sender_id: conversationId === 'conversation-a' ? 'student-a' : 'student-b',
        body: conversationId === 'conversation-a' ? '甲消息' : '乙消息',
      }],
      meta: { other_last_read: null, has_more: false },
    }))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"]')?.click()
      await settle()
    })
    expect(host.querySelector('.editor-communication')?.textContent).toContain('甲消息')

    api.getMessages.mockClear()
    api.getStudentVideos.mockClear()
    const studentBRow = host.querySelector<HTMLButtonElement>('[data-testid="switch-student-b"]')!
    await act(async () => {
      studentBRow.click()
      await settle()
    })

    expect(host.querySelector('.chat-thread')?.textContent).toContain('乙消息')
    expect(host.querySelector('.chat-thread')?.textContent).toContain('乙消息')
    expect(api.getMessages).toHaveBeenCalledWith('conversation-b', { mode: 'latest', limit: 50 })
  }, 15_000)

  it('025 the latest current-plan click cancels an older pending cross-plan lookup', async () => {
    api.realEditor = true
    const current = plan('当前计划')
    const other = { ...plan('旧目标'), id: 'other', name: '旧目标', days: [{ ...plan('').days[0], id: 'other-day', exercises: [] }] }
    api.getStudentPlans.mockResolvedValue([current, other])
    api.getPlan.mockResolvedValue(current)
    api.listConversations.mockResolvedValue([chatConversation(0)])
    api.getMessages.mockResolvedValue({ messages: [
      { ...chatMessage, ...exerciseFixture, exercise_ref: { ...exerciseFixture.exercise_ref, plan_day_id: 'other-day', plan_exercise_id: null } },
      { ...chatMessage, ...exerciseFixture, id: 'second', seq: 2 },
    ], meta: { other_last_read: null, has_more: false } })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"]')?.click(); await settle() })
    let resolve!: (value: PlanWithChildren) => void
    api.getPlan.mockImplementation(() => new Promise<PlanWithChildren>(done => { resolve = done }))
    const cards = host.querySelectorAll<HTMLButtonElement>('.exercise-ref-card')
    await act(async () => { cards[0].click(); await settle() })
    expect(cards[1].closest('[inert]')).toBeNull()
    await act(async () => { cards[1].click(); await settle() })
    api.getPlan.mockResolvedValue(other)
    await act(async () => { resolve(other); await settle() })
    expect(host.querySelector('[data-block-day-id="day"]')).not.toBeNull()
    expect(host.querySelector('.exrow.row-sel')).not.toBeNull()
    expect(host.querySelector('[data-block-day-id="other-day"]')).toBeNull()
  })

  it.each(['present', 'deleted', 'missing'] as const)('025 exercise note hover and navigation: %s', async state => {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('动作留言'))
    api.listConversations.mockResolvedValue([chatConversation(0)])
    api.getMessages.mockResolvedValue({ messages: [{ ...chatMessage, ...exerciseFixture,
      exercise_ref: { ...exerciseFixture.exercise_ref,
        plan_exercise_id: state === 'present' ? 'plan-exercise' : null,
        plan_day_id: state === 'missing' ? null : 'day' } }], meta: { other_last_read: null, has_more: false } })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"]')?.click(); await settle() })
    const card = host.querySelector<HTMLButtonElement>('.exercise-ref-card')!
    act(() => card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    expect(!!host.querySelector('.exercise-note-highlight')).toBe(state === 'present')
    act(() => card.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })))
    expect(host.querySelector('.exercise-note-highlight')).toBeNull()
    if (state === 'present') {
      act(() => host.querySelector<HTMLElement>('[data-block-day-id="day"]')!.click())
      act(() => host.querySelector<HTMLInputElement>('[data-plan-cell="weight"]')!.focus())
      expect(host.querySelector('.plan-cell-selected')).not.toBeNull()
    }
    await act(async () => { card.click(); await settle() })
    if (state === 'present') {
      expect(host.querySelector('.exrow.row-sel')).not.toBeNull()
      expect(host.querySelector('.plan-cell-selected')).toBeNull()
      expect(host.querySelectorAll('.block-cell.is-selected')).toHaveLength(1)
    }
    else if (state === 'deleted') expect(host.querySelector('.block-cell.is-editing')).not.toBeNull()
    else expect(card.textContent).toContain('原动作已不在计划中')
  })

  async function renderChatVideos() {
    api.realEditor = true
    api.getPlan.mockResolvedValue(plan('独立视频'))
    api.listConversations.mockResolvedValue([chatConversation(0)])
    api.getMessages.mockResolvedValue({
      messages: [{ ...chatMessage, body: '[视频]', video_id: 'clip', video_url: 'https://example.test/clip' }],
      meta: { other_last_read: null, has_more: false },
    })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"]')?.click(); await settle() })
    return host.querySelector<HTMLButtonElement>('.editor-communication [aria-label="播放视频"]')!
  }

  function expectNoTrainingRequests() {
    expect(api.getUploadUrl).not.toHaveBeenCalled()
    expect(api.getVideoMarkers).not.toHaveBeenCalled()
    expect(api.createVideoMarker).not.toHaveBeenCalled()
    expect(api.deleteVideoMarker).not.toHaveBeenCalled()
    expect(api.markVideoViewed).not.toHaveBeenCalled()
    expect(api.postCoachFeedback).not.toHaveBeenCalled()
    expect(api.patchCoachRpe).not.toHaveBeenCalled()
    expect(api.getStudentVideos).not.toHaveBeenCalled()
    expect(measurement.mock.calls.filter(([action]) => action === 'video' || action === 'feedback')).toEqual([])
  }

  it('独立视频使用同一竖窗和快捷键，播放过半也不进训练组队列或上报', async () => {
    const cover = await renderChatVideos()
    const style = document.createElement('style')
    style.textContent = readFileSync('src/features/plan-editor/components/block-history.css', 'utf8')
      + readFileSync('src/index.css', 'utf8')
    host.append(style)
    const css = getComputedStyle(cover)
    expect([css.width, css.height, css.borderRadius, css.backgroundColor, css.color])
      .toEqual(['132px', '176px', '8px', 'rgb(17, 24, 39)', 'rgb(255, 255, 255)'])
    api.getStudentVideos.mockClear()
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    await act(async () => cover.click())
    const player = document.querySelector<HTMLElement>('.history-player')!
    const media = player.querySelector('video')!
    expect(media.src).toBe('https://example.test/clip')
    expect(getComputedStyle(media).objectFit).toBe('contain')
    act(() => player.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })))
    expect(play).toHaveBeenCalledOnce()
    act(() => media.dispatchEvent(new Event('playing')))
    await playback(player, 15)
    expect(host.querySelector('[data-feedback-video], .communication-reply, .communication-video-tools')).toBeNull()
    expect(player.querySelector('.video-add-marker, .video-markers-card, .video-rpe-calibration')).toBeNull()
    expectNoTrainingRequests()
    act(() => player.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.querySelector('.history-player')).toBeNull()
    expect(document.activeElement).toBe(cover)
  })

  it('独立视频与队列、计划格双向互斥，退出训练回复且保留原草稿和训练工具', async () => {
    api.getStudentVideos.mockResolvedValue([video('v1', '深蹲')])
    const cover = await renderChatVideos()
    const openTraining = async (selector: string) => {
      await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click())
      expect(document.querySelectorAll('.history-player')).toHaveLength(1)
      expect(host.querySelector('.history-player video')?.getAttribute('src')).toBe('https://example.test/video')
      expect(host.querySelector('.communication-reply')?.textContent).toContain('深蹲')
      for (const tool of ['.video-add-marker', '.video-annotate', '.video-markers-card', '.video-rpe-calibration select']) {
        expect(host.querySelector(tool), tool).toBeTruthy()
      }
    }
    await openTraining('[data-feedback-video="v1"]')
    const input = host.querySelector<HTMLTextAreaElement>('.communication-composer textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '这组回复')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    for (const selector of ['[data-video-marker]', '[data-feedback-video="v1"]']) {
      const training = host.querySelector('video')!
      await act(async () => cover.click())
      expect(document.querySelectorAll('.history-player')).toHaveLength(1)
      expect(host.querySelector('.history-player header')?.textContent).toContain('聊天视频')
      expect(training.hasAttribute('src')).toBe(false)
      expect(host.querySelector('.communication-reply, .communication-video-tools, .video-add-marker')).toBeNull()
      expect(input.value).toBe('')
      const chat = host.querySelector('video')!
      await openTraining(selector)
      expect(chat.hasAttribute('src')).toBe(false)
      expect(input.value).toBe('这组回复')
    }
  })

  it.each(['video-left', 'video-below'])('独立视频支持 %s 停靠，收栏仍可见，关窗回到封面', async dock => {
    localStorage.setItem('mpw.reply-box-layout', JSON.stringify({ dock }))
    const measure = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('.history-player')) return new DOMRect(350, 80, 290, 460)
      if (this.matches('.unified-rail')) return new DOMRect(650, 72, 370, 680)
      return measure.call(this)
    })
    const cover = await renderChatVideos()
    await act(async () => cover.click())
    const frame = host.querySelector<HTMLElement>(`[data-dock="${dock}"]`)!
    if (dock === 'video-left') expect(parseFloat(frame.style.left) + parseFloat(frame.style.width)).toBe(342)
    else expect(frame.style.top).toBe('548px')
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="收起侧栏"]')!.click())
    const media = host.querySelector('video')!
    expect(media.closest('[hidden]')).toBeNull()
    await act(async () => host.querySelector<HTMLButtonElement>('.history-player header button')!.click())
    expect(media.hasAttribute('src')).toBe(false)
    expect(cover.closest('[hidden]')).toBeNull()
    expect(document.activeElement).toBe(cover)
    expect(host.querySelector('[data-dock="rail-bottom"] textarea')).toBeTruthy()
  })

  it('独立视频切到历史再打开训练视频时释放原片', async () => {
    const session = { date: '2025-12-20', prescribed: { sets: 1, reps: 5 }, sets: [{ set_index: 0, weight_kg: '100', reps: 5, completed: true, has_video: true, video_id: 'old' }] }
    api.getExerciseStats.mockResolvedValue({ recent_sessions: [session], filtered_sessions: [session], rep_prs: [], by_set_count: {} })
    const cover = await renderChatVideos()
    await act(async () => cover.click())
    const chat = host.querySelector('video')!
    await act(async () => host.querySelector<HTMLElement>('[data-block-week]')!.click())
    await act(async () => host.querySelector<HTMLInputElement>('[data-c="reps"] input')!.focus())
    await act(async () => clickButton(host, '历史'))
    await act(async () => host.querySelector<HTMLButtonElement>('.history-session .history-video button')!.click())
    expect(chat.hasAttribute('src')).toBe(false)
    expect(host.querySelectorAll('.history-player')).toHaveLength(1)
    expect(api.getUploadUrl).toHaveBeenCalledWith('old')
    expect(host.querySelector('.communication-reply')).toBeTruthy()
  })

  it('独立视频画线时拦住切换，画完放进普通聊天草稿，发送聊天图片不打点', async () => {
    api.getStudentVideos.mockResolvedValue([video('v1', '深蹲')])
    const cover = await renderChatVideos()
    api.getStudentVideos.mockClear()
    const image = new Blob(['jpeg'], { type: 'image/jpeg' })
    const send = vi.spyOn(uploads, 'sendChatImage').mockResolvedValue({
      ...chatMessage, id: 'photo', seq: 2, kind: 'image', body: null, sender_id: me.id, image_url: 'https://example.test/frame.jpg',
    })
    const draw = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(),
      stroke: draw, moveTo: vi.fn(), lineTo: vi.fn(), arcTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(),
      fillText: vi.fn(), measureText: () => ({ width: 40 }),
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(image))
    vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:frame' } static revokeObjectURL() {} })
    onTestFinished(() => { vi.unstubAllGlobals() })
    await act(async () => cover.click())
    const media = host.querySelector('video')!
    Object.defineProperties(media, { videoWidth: { value: 320 }, videoHeight: { value: 640 }, duration: { value: 40 } })
    act(() => media.dispatchEvent(new Event('loadedmetadata')))
    act(() => host.querySelector<HTMLButtonElement>('.video-annotate')!.click())
    expect(host.querySelector('.video-annotation-note')).toBeNull()
    const canvas = host.querySelector('canvas')!
    canvas.setPointerCapture = vi.fn()
    canvas.hasPointerCapture = () => false
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 320, 640)
    for (const [i, type] of ['pointerdown', 'pointermove', 'pointerup'].entries()) {
      act(() => canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 20 + i * 10, clientY: 32 })))
    }
    expect(draw).toHaveBeenCalled()
    const toast = vi.fn()
    window.addEventListener('meetpr:toast', toast)
    try {
      for (const selector of ['[data-video-marker]', '[data-feedback-video="v1"]', '.history-player header button']) {
        toast.mockClear()
        await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click())
        expect(toast).toHaveBeenCalledWith(expect.objectContaining({ detail: '请先将标注放入输入区，或取消标注' }))
        expect(host.querySelector('canvas')).toBe(canvas)
      }
    } finally { window.removeEventListener('meetpr:toast', toast) }
    await act(async () => host.querySelector<HTMLButtonElement>('.video-annotation-send')!.click())
    expect(send).not.toHaveBeenCalled()
    expect(host.querySelector('.communication-images img')).toBeTruthy()
    expect(host.querySelector('.communication-reply')).toBeNull()
    act(() => host.querySelector<HTMLButtonElement>('.history-player header button')!.click())
    await act(async () => host.querySelector<HTMLButtonElement>('.communication-composer button[type="submit"]')!.click())
    expect(send).toHaveBeenCalledWith('conversation', image, expect.objectContaining({ clientId: expect.any(String) }))
    expect(host.querySelector('.communication-images')).toBeNull()
    expectNoTrainingRequests()
  })

  it.each([true, false])('013 chat capsule plays its video only when owned by the current athlete: %s', async (owned) => {
    api.realEditor = true
    const setLogId = '70000000-0000-4000-8000-000000000001'
    const setRef = {
      v: 1 as const,
      source: 'logged' as const,
      exercise_name: '目标卧推',
      set_number: 2,
      set_total: 3,
      weight_kg: '100',
      reps: 5,
      reps_max: null,
      rpe: '8.5',
      day_date: '2026-07-27',
      set_log_id: setLogId,
      plan_set_id: null,
    }
    const targetVideo = {
      ...video('target-video', '目标卧推', '2026-07-27T10:00:00Z'),
      set_log_id: setLogId,
      set_index: 1,
    }
    api.getPlan.mockResolvedValue(plan('组卡定位'))
    api.listConversations.mockResolvedValue([chatConversation(0)])
    api.getStudentVideos.mockResolvedValue([
      video('other-video', '另一条待审视频'),
      ...(owned ? [targetVideo] : []),
    ])
    api.getMessages.mockResolvedValue({
      messages: [{
        ...chatMessage,
        id: 'set-card-message',
        set_ref: setRef,
        body: setRefFirstLine(setRef),
        video_url: 'https://example.test/chat-video',
        video_expires_in: 900,
      }],
      meta: { other_last_read: null, has_more: false },
    })

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"]')?.click()
      await settle()
    })
    expect(host.querySelector('.history-player')).toBeNull()
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.chat-video-capsule')!.click()
      await settle()
    })

    if (owned) {
      expect(host.querySelector('[data-feedback-mode]')).not.toBeNull()
      expect(host.querySelector('.history-player header')?.textContent).toContain('目标卧推')
      expect(host.querySelector('.editor-communication')).not.toBeNull()
    } else {
      expect(host.querySelector('[data-feedback-mode]')).toBeNull()
      expect(host.querySelector('.history-player')).toBeNull()
    }
    expect(api.markVideoViewed).not.toHaveBeenCalled()
  }, 15_000)

  it('零学员预览保留四项导航且无聊天浮窗、不发聊天请求', async () => {
    api.refreshCoachStudents.mockResolvedValue([])

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    expect(host.querySelectorAll('.coach-nav-item')).toHaveLength(4)
    expect([...host.querySelectorAll('.coach-nav-item')].map((item) => item.firstElementChild?.textContent)).toEqual([
      '总览', '计划工作台', '动作库', '追踪',
    ])
    expect(api.listConversations).not.toHaveBeenCalled()

    expect(host.querySelector('.editor-chat')).toBeNull()
    expect(host.querySelector('.coach-shell-body')?.children).toHaveLength(2)
    expect(host.querySelector('.coach-main')).not.toBeNull()
    expect(api.listConversations).not.toHaveBeenCalled()
  }, 15_000)

  it('零学员时仍每 60 秒轮询学员申请', async () => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    api.refreshCoachStudents.mockResolvedValue([])

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    expect(api.getBindRequests).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
      await settle()
    })

    expect(api.getBindRequests).toHaveBeenCalledTimes(2)
    expect(api.listConversations).not.toHaveBeenCalled()
  }, 15_000)

  it('接受申请后立即刷新学员列表和申请计数', async () => {
    api.getExerciseStatsOverview.mockResolvedValue(null)
    api.getBindRequests
      .mockResolvedValueOnce([bindRequest])
      .mockResolvedValue([])
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student', display_name: '学员', status: 'active', evaluation: null },
      { id: 'student-2', display_name: '新学员', status: 'active', evaluation: null },
    ])
    api.getStudentPlans.mockImplementation((studentId: string) => (
      studentId === 'student' ? Promise.resolve([plan('接受申请')]) : Promise.resolve([])
    ))
    api.getPlan.mockResolvedValue(plan('接受申请'))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    const requestsTab = [...host.querySelectorAll('button')].find((item) => item.textContent?.startsWith('总览'))
    expect(requestsTab?.querySelector('.coach-nav-badge')).toBeNull()

    await act(async () => {
      clickButton(host, '总览')
      await settle()
    })
    expect(host.querySelector('.requests-count')?.textContent).toBe('1 条')
    expect(host.querySelector('.request-list')?.textContent).toContain('新学员')
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.request-actions button.accept')!.click()
    })
    await act(async () => {
      await settle()
    })

    expect(host.querySelector('.wall .card')?.textContent).toContain('新学员')
    expect(host.querySelector('[data-category=schedule]')?.textContent).toContain('没有计划')
    expect(host.querySelector('.pop h4')?.textContent).toContain('新学员')
    expect(api.acceptBindRequest).toHaveBeenCalledWith('request', undefined, '新学员')
    expect(api.refreshCoachStudents).toHaveBeenCalledTimes(2)
    expect(api.getBindRequests).toHaveBeenCalledTimes(2)
    expect(host.querySelector('.requests-count')).toBeNull()
    expect(host.querySelector('.request-list')?.textContent).not.toContain('新学员')
    expect(requestsTab?.querySelector('.coach-nav-badge')).toBeNull()
    await act(async () => { clickButton([...host.querySelectorAll<HTMLElement>('[data-category=schedule] .trow')].find(row => row.querySelector('.tn')?.textContent === '新学员')!, '去排'); await settle() })
    expect(host.querySelector('[data-testid="current-student"]')?.textContent).toBe('student-2')
  }, 15_000)

  it('接受申请后丢弃更早发出的轮询响应，申请卡片和角标不复活', async () => {
    api.getExerciseStatsOverview.mockResolvedValue(null)
    vi.useFakeTimers()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    let resolveStale!: (value: CoachBindRequest[]) => void
    const stale = new Promise<CoachBindRequest[]>((resolve) => { resolveStale = resolve })
    api.getBindRequests
      .mockResolvedValueOnce([bindRequest])
      .mockReturnValueOnce(stale)
      .mockResolvedValue([])
    api.refreshCoachStudents.mockResolvedValue([
      { id: 'student', display_name: '学员', status: 'active', evaluation: null },
      { id: 'student-2', display_name: '新学员', status: 'active', evaluation: null },
    ])
    api.getPlan.mockResolvedValue(plan('申请乱序测试'))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    const requestsTab = [...host.querySelectorAll('button')].find((item) => item.textContent?.startsWith('总览'))
    await act(async () => {
      clickButton(host, '总览')
      await settle()
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
      await settle()
    })
    expect(api.getBindRequests).toHaveBeenCalledTimes(2)

    await act(async () => {
      host.querySelector<HTMLButtonElement>('.request-actions button.accept')!.click()
    })
    await act(async () => {
      await settle()
    })
    expect(api.getBindRequests).toHaveBeenCalledTimes(3)
    expect(host.querySelector('.requests-count')).toBeNull()
    expect(requestsTab?.querySelector('.coach-nav-badge')).toBeNull()

    await act(async () => {
      resolveStale([bindRequest])
      await settle()
    })
    expect(host.querySelector('.requests-count')).toBeNull()
    expect(host.querySelector('.request-list')?.textContent).not.toContain('新学员')
    expect(requestsTab?.querySelector('.coach-nav-badge')).toBeNull()
  }, 15_000)

  it('markRead 清零后丢弃更早采样的 inbox 响应，红点不复活', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    let resolveStale!: (value: ChatConversation[]) => void
    const stale = new Promise<ChatConversation[]>((resolve) => { resolveStale = resolve })
    api.listConversations
      .mockResolvedValueOnce([chatConversation(1)])
      .mockReturnValueOnce(stale)
      .mockResolvedValue([])
    api.getPlan.mockResolvedValue(plan('聊天红点测试'))

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"]')?.click()
      await settle()
    })
    await act(async () => {
      await settle()
    })
    expect(api.markConversationRead).toHaveBeenCalledWith('conversation', 'chat-message')

    await act(async () => {
      resolveStale([chatConversation(1)])
      await settle()
    })
    const messagesTab = [...host.querySelectorAll('button')].find((item) => item.firstElementChild?.textContent === '计划工作台')
    expect(messagesTab?.querySelector('.coach-nav-badge')).toBeNull()
  }, 15_000)

  it('does not pass any write callbacks to a completed historical plan', async () => {
    const completed = plan('历史快照', 'completed')
    api.getStudentPlans.mockResolvedValue([completed])
    api.getPlan.mockResolvedValue(completed)

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })

    const props = api.captureEditorProps.mock.calls.at(-1)?.[0]
    expect(props).toMatchObject({ readOnly: true })
    expect(props.onSave).toBeUndefined()
    expect(props.onRename).toBeUndefined()
    expect(props.onPublish).toBeUndefined()
  })

  it('appends the pending-revision tag to plans with unpushed changes', async () => {
    const pending = {
      ...studentPlan({ id: 'pending-plan', studentId: 'student', name: '待更新计划', status: 'published' }),
      pending_revision_saved_at: '2026-08-22T10:00:00Z',
    }
    api.getStudentPlans.mockResolvedValue([pending])
    api.getPlan.mockResolvedValue(pending)

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })

    const props = api.captureEditorProps.mock.calls.at(-1)?.[0] as {
      plans?: Array<{ id: string; tag?: string }>
    }
    expect(props.plans?.find((item) => item.id === 'pending-plan')?.tag)
      .toBe('已发布 · 有未推送修改')
  })

  it('keeps the calendar anchor consistent when changing the start date', async () => {
    let stored = {
      ...plan('加载时快照'),
      start_date: '2026-11-04',
      end_date: '2026-11-10',
      anchor_weekday: 3,
    }
    api.patchPlan.mockImplementation(async (_id, patch) => {
      stored = { ...stored, ...patch }
      return stored
    })
    api.getPlan.mockImplementation(async () => stored)

    await act(async () => {
      root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />)
      await settle()
    })
    const editorProps = api.captureEditorProps.mock.calls.at(-1)?.[0] as {
      onChangeStartDate: (startDate: string) => Promise<void>
    }
    await act(async () => { await editorProps.onChangeStartDate('2026-11-03') })

    expect(stored).toMatchObject({
      start_date: '2026-11-03', end_date: '2026-11-09', anchor_weekday: 2,
    })
    const latestProps = api.captureEditorProps.mock.calls.at(-1)?.[0] as {
      planStartDate: string
      weeksCount: number
    }
    expect(latestProps.planStartDate).toBe('2026-11-03')
    expect(latestProps.weeksCount).toBe(1)
  })
  it('renames another plan in place and opens settings only after switching to that plan', async () => {
    const current = plan('current')
    const other = { ...current, id: 'other-plan', name: 'Other plan' }
    api.getStudentPlans.mockResolvedValue([current, other])
    api.getPlan.mockImplementation(async (id: string) => id === 'other-plan' ? other : current)
    api.patchPlan.mockResolvedValue({ ...other, name: 'Renamed' })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    vi.spyOn(window, 'prompt').mockReturnValue('Renamed')
    const props = api.captureEditorProps.mock.calls.at(-1)![0]
    await act(async () => props.onPlanAction('other-plan', 'rename'))
    expect(api.patchPlan).toHaveBeenCalledWith('other-plan', { name: 'Renamed' })
    expect(api.captureEditorProps.mock.calls.at(-1)![0].currentPlanId).toBe('plan')
    await act(async () => props.onPlanAction('other-plan', 'settings'))
    expect(api.captureEditorProps.mock.calls.at(-1)![0]).toMatchObject({ currentPlanId: 'other-plan', openSettingsRequest: true })
  })

  it('deletes another draft with its actual day count without switching the editor', async () => {
    const current = plan('current')
    const other = { ...current, id: 'other-plan', name: 'Synthetic other draft' }
    api.getStudentPlans.mockResolvedValue([current, other])
    api.getPlan.mockImplementation(async (id: string) => id === other.id ? other : current)
    api.deletePlan.mockResolvedValue(undefined)
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => api.captureEditorProps.mock.calls.at(-1)![0].onPlanAction(other.id, 'delete'))
    expect(host.querySelector('[role=dialog]')?.textContent).toContain('1 个训练日')
    const button = [...host.querySelectorAll('button')].find(b => b.textContent === '删除计划')!
    await act(async () => { button.click(); await settle() })
    expect(api.deletePlan).toHaveBeenCalledWith(other.id)
    expect(api.captureEditorProps.mock.calls.at(-1)![0].currentPlanId).toBe(current.id)
  })
  it('refreshes remaining group positions from the list after deleting a block', async () => {
    const group = {id:'g', name:'备赛', size:3}
    const drafts = ['current','remove','last'].map((id,i) => ({...plan(id),id,group:{...group,position:i+1}}))
    api.getStudentPlans.mockResolvedValue(drafts)
    api.getPlan.mockImplementation(async id => drafts.find(d => d.id === id))
    await act(async () => {root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle()})
    await act(async () => api.captureEditorProps.mock.lastCall![0].onPlanAction('remove','delete'))
    api.getStudentPlans.mockResolvedValue([drafts[0],drafts[2]].map((d,i) => ({...d,group:{...group,size:2,position:i+1}})))
    await act(async () => {clickButton(host,'删除计划'); await settle()})
    expect(api.captureEditorProps.mock.lastCall![0].plans.map((p: PlanResponse) => [p.id,p.group?.position,p.group?.size])).toEqual([['current',1,2],['last',2,2]])
  })

  it('completes another published plan without switching the editor', async () => {
    const current = plan('current')
    const other = { ...plan('Synthetic published', 'published'), id: 'other-plan' }
    api.getStudentPlans.mockResolvedValue([current, other])
    api.getPlan.mockImplementation(async (id: string) => id === other.id ? other : current)
    api.patchPlan.mockResolvedValue({ ...other, status: 'completed' })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => api.captureEditorProps.mock.calls.at(-1)![0].onPlanAction(other.id, 'complete'))
    const button = [...host.querySelectorAll('button')].find(b => b.textContent === '标记完成')!
    await act(async () => { button.click(); await settle() })
    expect(api.patchPlan).toHaveBeenCalledWith(other.id, { status: 'completed' })
    expect(api.captureEditorProps.mock.calls.at(-1)![0].currentPlanId).toBe(current.id)
  })

  it('discards a delayed delete dialog after switching athletes', async () => {
    const current = plan('current'), other = { ...plan('Synthetic other'), id: 'other-plan' }
    const next = { ...plan('Synthetic next athlete'), id: 'next-plan', trainee_id: 'student-2' }
    api.refreshCoachStudents.mockResolvedValue([{ id: 'student', display_name: 'Synthetic A', status: 'active', evaluation: null }, { id: 'student-2', display_name: 'Synthetic B', status: 'active', evaluation: null }])
    api.getStudentPlans.mockImplementation(async (id: string) => id === 'student' ? [current, other] : [next])
    let resolveOther!: (value: PlanWithChildren) => void
    api.getPlan.mockImplementation(async (id: string) => id === 'other-plan' ? new Promise<PlanWithChildren>(resolve => { resolveOther = resolve }) : id === 'next-plan' ? next : current)
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    let request!: Promise<void>
    await act(async () => { request = api.captureEditorProps.mock.calls.at(-1)![0].onPlanAction(other.id, 'delete'); await settle() })
    await act(async () => { await api.captureEditorProps.mock.calls.at(-1)![0].onSwitchStudent('student-2'); await settle() })
    await act(async () => { resolveOther(other); await request })
    expect(host.querySelector('[aria-labelledby=delete-plan-title]')).toBeNull()
    expect(host.textContent).not.toContain('Synthetic other')
    expect(api.captureEditorProps.mock.calls.at(-1)![0].currentPlanId).toBe('next-plan')
  })

  it('110 follows the server current plan even while the coach views the newer published plan', async () => {
    const [oldSummary, nextSummary] = handoffFixture.plans
    const old = { ...plan('old', 'published'), ...oldSummary, trainee_id: 'student', status: 'published' as const, days: plan('old').days.map(day => ({ ...day, id: 'old-cursor', completed_at: null })) }
    const next = { ...plan('next', 'published'), ...nextSummary, trainee_id: 'student', status: 'published' as const, days: [] }
    api.getStudentPlanHandoff.mockResolvedValue(handoffFixture)
    api.getStudentPlans.mockResolvedValue([next, old])
    api.getPlan.mockImplementation(async (id: string) => id === old.id ? old : next)
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    const props = api.captureEditorProps.mock.calls.at(-1)![0]
    expect(props.currentPlanId).toBe(next.id)
    expect(props.studentPlanCursor?.dayId).toBe('old-cursor')
    expect(props.plans.find((p: { id: string }) => p.id === old.id).tag).toContain('学员正在练')
    expect(props.plans.find((p: { id: string }) => p.id === next.id).tag).toContain('待接续')
    expect(api.publishPlan).not.toHaveBeenCalled()
    expect(api.patchPlan).not.toHaveBeenCalled()
  })

  it('110 shows unknown on handoff failure and retries without changing the editor selection', async () => {
    api.realEditor = true
    const old = { ...plan('old', 'published'), id: 'old', days: plan('old').days.map(day => ({ ...day, completed_at: null })) }
    const next = { ...plan('next', 'published'), id: 'next', name: 'Future plan' }
    api.getStudentPlans.mockResolvedValue([next, old])
    api.getPlan.mockImplementation(async (id: string) => id === 'old' ? old : next)
    api.getStudentPlanHandoff.mockRejectedValue(new Error('offline'))
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    expect(host.textContent).toContain('学员接续状态未知')
    expect(api.captureEditorProps.mock.calls.at(-1)![0].studentPlanCursor).toBeNull()
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: 'old', plans: [{ ...old, handoff_status: 'current' }, { ...next, handoff_status: 'upcoming' }] })
    await act(async () => { clickButton(host, '重试接续状态'); await settle() })
    expect(api.captureEditorProps.mock.lastCall![0].plans.find((p: { id: string }) => p.id === 'next').tag).toContain('待接续')
    expect(host.textContent).not.toContain('学员接续状态未知')
    expect(api.captureEditorProps.mock.calls.at(-1)![0].currentPlanId).toBe('next')
  })

  it.each(['upcoming', 'current'] as const)('110 publication reports the server handoff outcome: %s', async status => {
    api.realEditor = true
    measurement.mockClear()
    const draft = { ...plan('publish'), start_date: '2027-01-04', end_date: '2027-01-10' }
    api.getStudentPlans.mockResolvedValue([draft])
    api.getPlan.mockResolvedValue(draft)
    api.publishPlan.mockResolvedValue({ ...draft, status: 'published' })
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: status === 'current' ? draft.id : 'old', plans: [{ ...draft, status: 'published', handoff_status: status }] })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { clickButton(host, '发布给学员'); await settle() })
    expect(api.publishPlan).toHaveBeenCalledWith(draft.id)
    const message = host.querySelector('[data-testid="plan-save-status"]')?.textContent
    expect(message).toBe(status === 'upcoming' ? '已发布，学员练完当前计划后自动接续' : '已发布给 学员')
  })

  it('049 measures visible progress and omitted sets once for an opened training day', async () => {
    measurement.mockClear()
    api.realEditor = true
    const loaded = plan('prescribed', 'published')
    const row = loaded.days[0].exercises[0]
    row.has_logs = true
    row.sets.push({ ...row.sets[0], id: 'missing', set_number: 2 })
    api.getPlan.mockResolvedValue(loaded)
    api.getStudentSetLogs.mockResolvedValue([
      { id: 'set-log', student_id: 'student', plan_exercise_id: row.id, plan_day_id: 'day', exercise_id: 'exercise', set_index: 0, weight_kg: '123', reps: 3, completed: true, failed: false, assumed: false, adhoc: false, logged_at: '2026-01-05', logged_date: '2026-01-05' },
    ])
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    expect(measurement.mock.calls.filter(([k]) => k === 'progress')).toHaveLength(0)
    openBlockDay(host)
    await act(settle)
    expect(measurement.mock.calls.filter(([k]) => k === 'progress')).toHaveLength(1)
    expect(measurement).toHaveBeenCalledWith('incomplete', 'shown', expect.objectContaining({ student_id: 'student', plan_id: loaded.id, incomplete: 1 }))
  })

  it('049 tracks one active publish attempt through failure, retry and asynchronous success', async () => {
    measurement.mockClear()
    api.realEditor = true
    let clock = 100
    let hidden = false
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    const draft = { ...plan('SENSITIVE'), start_date: '2027-01-04', end_date: '2027-01-10' }
    api.getStudentPlans.mockResolvedValue([draft])
    api.getPlan.mockResolvedValue(draft)
    let finish!: (value: PlanResponse) => void
    api.publishPlan.mockRejectedValueOnce(new Error('SENSITIVE')).mockImplementationOnce(() =>
      new Promise<PlanResponse>(resolve => { finish = resolve }))
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { clickButton(host, '发布给学员'); await settle() })
    await acknowledge()
    clock += 100
    hidden = true; await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    clock += 5000
    hidden = false; await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    await act(async () => { clickButton(host, '发布给学员'); await settle() })
    const stages = () => measurement.mock.calls.filter(([k]) => k === 'publish').map(([,s]) => s)
    expect(stages()).toEqual(['click','failed','retry'])
    clock += 50
    await act(async () => { finish({ ...draft,status:'published' }); await settle() })
    expect(stages()).toEqual(['click','failed','retry','success'])
    const observed = measurement.mock.calls.filter(([k]) => k === 'plan_start' || k === 'publish')
    expect(observed[0][0]).toBe('plan_start')
    expect(observed.at(-1)?.[2]).toMatchObject({operation_id:'operation',plan_id:draft.id,active_ms:150})
    expect(JSON.stringify(measurement.mock.calls)).not.toContain('SENSITIVE')
  })

  it('110 keeps the upcoming publication result alongside edits made while publishing', async () => {
    api.realEditor = true
    measurement.mockClear()
    const draft = { ...plan('publish'), start_date: '2027-01-04', end_date: '2027-01-10' }
    api.getStudentPlans.mockResolvedValue([draft]); api.getPlan.mockResolvedValue(draft)
    let resolvePublish!: (value: PlanResponse) => void
    api.publishPlan.mockImplementation(() => new Promise<PlanResponse>(resolve => { resolvePublish = resolve }))
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: 'old', plans: [{ ...draft, status: 'published', handoff_status: 'upcoming' }] })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { clickButton(host, '发布给学员'); await settle() })
    expect(api.publishPlan).toHaveBeenCalledWith(draft.id)
    openBlockDay(host)
    const input = host.querySelector<HTMLInputElement>('[data-c="weight"] input')!
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '125'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(measurement).toHaveBeenCalledWith('modify','success',expect.objectContaining({changes:1,plan_id:draft.id,repeated:0,unmatched:0,incomplete:0}))
    act(() => { input.blur(); input.focus() })
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '120'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '125'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(measurement.mock.calls.filter(([k]) => k === 'modify').map(([, ,fields]) => fields.repeated)).toEqual([0, 1])
    await act(async () => { resolvePublish({ ...draft, status: 'published' }); await settle() })
    const message = host.querySelector('[data-testid="plan-save-status"]')?.textContent
    expect(message).toContain('已发布，学员练完当前计划后自动接续')
    expect(message).toContain('有未推送修改')
    expect(host.querySelector<HTMLInputElement>('[data-c="weight"] input')?.value).toBe('125')
  })

  it('110 publish overlap names every conflicting plan and its dates', async () => {
    api.realEditor = true
    const draft = { ...plan('overlap'), start_date: '2027-01-04', end_date: '2027-01-10' }
    api.getStudentPlans.mockResolvedValue([draft]); api.getPlan.mockResolvedValue(draft)
    api.publishPlan.mockRejectedValue(new ApiException(409, 'PLAN_DATES_OVERLAP', { conflicts: [
      { id: 'old', name: '旧周期', start_date: '2026-12-21', end_date: '2027-01-06' },
      { id: 'next', name: '下一周期', start_date: '2027-01-07', end_date: '2027-02-03' },
    ] }))
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { clickButton(host, '发布给学员'); await settle() })
    expect(measurement).toHaveBeenCalledWith('publish', 'blocked', expect.objectContaining({ plan_id: draft.id }))
    expect(promptText()).toContain('旧周期（2026-12-21 — 2027-01-06）')
    expect(promptText()).toContain('下一周期（2027-01-07 — 2027-02-03）')
    await acknowledge()
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toContain('日期重叠')
  })

  it.each(['date', 'weeks'] as const)('110 settings show date overlap details: %s', async path => {
    api.realEditor = true
    const draft = { ...plan('settings'), start_date: '2027-01-04', end_date: '2027-01-10' }
    api.getStudentPlans.mockResolvedValue([draft]); api.getPlan.mockResolvedValue(draft)
    const conflict = new ApiException(409, 'PLAN_DATES_OVERLAP', { conflicts: [{ id: 'old', name: '冲突周期', start_date: '2027-01-11', end_date: '2027-02-07' }] })
    api.patchPlan.mockRejectedValue(conflict); api.resizeServerPlanWeeks.mockRejectedValue(conflict)
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { await api.captureEditorProps.mock.calls.at(-1)![0].onPlanAction('plan', 'settings'); await settle() })
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    act(() => {
      if (path === 'date') {
        const input = dialog.querySelector<HTMLInputElement>('input[type="date"]')!
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '2027-01-11')
        input.dispatchEvent(new Event('change', { bubbles: true }))
      } else clickButton(dialog, '3')
    })
    await act(async () => { dialog.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await settle() })
    expect(path === 'date' ? api.patchPlan : api.resizeServerPlanWeeks).toHaveBeenCalled()
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('冲突周期（2027-01-11 — 2027-02-07）')
  })

  it('110 shift overlap explains the next plan dates and required shift without writing that plan', async () => {
    api.realEditor = true
    const current = { ...plan('shift', 'published'), days: plan('shift').days.map(day => ({ ...day, completed_at: null })) }
    api.getStudentPlans.mockResolvedValue([current]); api.getPlan.mockResolvedValue(current)
    api.shiftPlan.mockRejectedValue(new ApiException(409, 'PLAN_DATES_OVERLAP', { conflicts: [{ id: 'next', name: '下一周期', start_date: '2026-01-12', end_date: '2026-02-08' }], required_shift_days: 3 }))
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    act(() => host.querySelector<HTMLButtonElement>('[data-block-week="1"][data-dow="0"] [aria-label="后移…"]')!.click())
    const panel = document.body.querySelector<HTMLElement>('[data-plan-shift-panel]')!
    await act(async () => { clickButton(panel, '后移 1 天'); await settle() })
    expect(panel.querySelector('[role="alert"]')?.textContent).toContain('下一周期（2026-01-12 — 2026-02-08）')
    expect(panel.textContent).toContain('下一份计划需顺延 3 天')
    expect(api.shiftPlan.mock.calls).toEqual([['plan', { anchor_date: '2026-01-05', offset_days: 1 }]])
    expect(api.patchPlan).not.toHaveBeenCalled()
  })

  it('110 new plan from the top bar starts the day after the latest plan ends', async () => {
    const current = plan('old')
    const last = { ...plan('last', 'published'), id: 'last', end_date: '2026-12-31', updated_at: '2025-01-01T00:00:00Z' }
    api.getStudentPlans.mockResolvedValue([current, last]); api.getPlan.mockResolvedValue(current)
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    await act(async () => { await api.captureEditorProps.mock.calls.at(-1)![0].onNewPlan(); await settle() })
    expect(host.querySelector<HTMLInputElement>('[role="dialog"] input[type="date"]')?.value).toBe('2027-01-04')
    await act(async () => { host.querySelector('form[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape', bubbles:true})); await settle() })
    expect(measurement).toHaveBeenCalledWith('abandon', 'exit', expect.objectContaining({ source:'blank',student_id:'student' }))
  })

  it.each(['by-week','by-day'])('046 switches from draft to today’s rest cell in %s layout', async layout => {
    const scroll = vi.fn<Element['scrollIntoView']>()
    const previous = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scroll })
    onTestFinished(() => {
      if (previous) Object.defineProperty(Element.prototype, 'scrollIntoView', previous)
      else Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    })
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => window.setTimeout(() => callback(performance.now()), 0))
    localStorage.setItem('meetpr.plan-editor.block-layout',layout)
    api.realEditor = true
    const [oldSummary, nextSummary] = handoffFixture.plans
    const old = { ...plan('old', 'published'), ...oldSummary, trainee_id: 'student', status: 'published' as const, days: [
      { ...plan('old').days[0], id: 'rest', is_rest: true, week_number: 4, completed_at: null, exercises: [] },
      { ...plan('old').days[0], id: 'old-cursor', week_number: 5, completed_at: null },
    ] }
    const next = { ...plan('next'), ...nextSummary, trainee_id: 'student', status: 'draft' as const }
    const date = '2026-10-20'
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(date + 'T12:00:00'))
    api.getStudentPlans.mockResolvedValue([next, old]); api.getStudentPlanHandoff.mockResolvedValue(handoffFixture)
    api.getPlan.mockImplementation(async (id: string) => id === old.id ? old : next)
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    expect(host.querySelector('[data-student-progress]')).toBeNull()
    expect(host.querySelector('[data-plan-handoff]')).toBeNull()
    expect(api.captureEditorProps.mock.calls.at(-1)![0].currentPlanId).toBe(next.id)
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-return-today]')!.click(); await settle() })
    expect(api.captureEditorProps.mock.calls.at(-1)![0].currentPlanId).toBe(old.id)
    expect(api.captureEditorProps.mock.calls.at(-1)![0].todayIntent.date).toBe(date)
    await act(async () => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
    const target = host.querySelector(`.block-grid[data-layout="${layout}"] .today-flash`)
    expect(target?.getAttribute('data-calendar-date')).toBe(date)
    expect(target?.classList.contains('is-rest')).toBe(true)
    const targetCall = scroll.mock.contexts.lastIndexOf(target)
    expect(scroll.mock.calls[targetCall]).toEqual([{ block: 'center', inline: 'nearest', behavior: 'smooth' }])
    expect(api.patchPlan).not.toHaveBeenCalled(); expect(api.publishPlan).not.toHaveBeenCalled()
  })

  it('110 training-day update retains overlap details through reconciliation and preserves edits', async () => {
    api.realEditor = true
    const current = plan('update', 'published')
    api.getStudentPlans.mockResolvedValue([current]); api.getPlan.mockResolvedValue(current)
    const realReconcile = await vi.importActual<typeof import('../plan-editor/reconcile')>('../plan-editor/reconcile')
    api.reconcilePlan.mockImplementation(realReconcile.reconcilePlan)
    api.batchDays.mockRejectedValue(new ApiException(409, 'PLAN_DATES_OVERLAP', { conflicts: [{ id: 'next', name: '后续周期', start_date: '2026-01-12', end_date: '2026-02-08' }] }))
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    openBlockDay(host)
    const input = host.querySelector<HTMLInputElement>('[data-c="weight"] input')!
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '125'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { clickButton(host, '更新计划'); await settle() })
    expect(api.batchDays).toHaveBeenCalledTimes(1)
    expect(promptText()).toContain('后续周期（2026-01-12 — 2026-02-08）')
    expect(host.querySelector<HTMLInputElement>('[data-c="weight"] input')?.value).toBe('125')
  })

  it('110 refreshes student progression without replacing unsaved future-plan edits', async () => {
    api.realEditor = true
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    const old = { ...plan('old', 'published'), id: 'old', name: 'Old cycle' }
    const next = { ...plan('next', 'published'), id: 'next', name: 'Future cycle' }
    api.getStudentPlans.mockResolvedValue([next, old]); api.getPlan.mockImplementation(async (id: string) => id === 'old' ? old : next)
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: 'old', plans: [{ ...old, handoff_status: 'current', completed_training_days: 1, total_training_days: 2 }, { ...next, handoff_status: 'upcoming', completed_training_days: 0, total_training_days: 1 }] })
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    openBlockDay(host)
    const input = host.querySelector<HTMLInputElement>('[data-c="weight"] input')!
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '125'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    api.getStudentPlanHandoff.mockResolvedValue({ current_plan_id: 'next', plans: [{ ...old, handoff_status: 'past', completed_training_days: 2, total_training_days: 2 }, { ...next, handoff_status: 'current', completed_training_days: 0, total_training_days: 1 }] })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await settle() })
    expect(host.querySelector('[data-plan-handoff]')).toBeNull()
    expect(host.querySelector<HTMLInputElement>('[data-c="weight"] input')).toBe(input)
    expect(input.value).toBe('125')
    expect(api.captureEditorProps.mock.calls.at(-1)![0].currentPlanId).toBe('next')
    expect(api.patchPlan).not.toHaveBeenCalled(); expect(api.publishPlan).not.toHaveBeenCalled(); expect(api.reconcilePlan).not.toHaveBeenCalled()
  })

  it.each([
    ['feedback', handoffFixture, 'Cycle 1', 1],
    ['abandoned tail', abandonedFixture, 'Cycle 2', 1],
    ['all completed', completedFixture, 'Cycle 2', 0],
    ['three consecutive', threeFixture, 'Cycle 1', 2],
    ['no plans', emptyFixture, undefined, 0],
  ] as const)('110 consumes the shared backend fixture: %s', async (_name, fixture, currentName, upcomingCount) => {
    api.getStudentPlanHandoff.mockResolvedValue(fixture)
    const plans = fixture.plans.map(summary => ({ ...plan('fixture', 'published'), ...summary, trainee_id: 'student', status: 'published' as const }))
    api.getStudentPlans.mockResolvedValue(plans)
    api.getPlan.mockImplementation(async (id: string) => plans.find(plan => plan.id === id))
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    const options = api.captureEditorProps.mock.calls.at(-1)![0].plans as { label: string; tag: string }[]
    expect(options.find(option => option.tag.includes('学员正在练'))?.label).toBe(currentName)
    expect(options.filter(option => option.tag.includes('待接续'))).toHaveLength(upcomingCount)
  })

  it('110 editor progress uses the old current plan even with a newer published plan', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-19T12:00:00Z'))
    const [oldSummary, nextSummary] = handoffFixture.plans
    const old = { ...plan('old', 'published'), ...oldSummary, trainee_id: 'student', status: 'published' as const }
    const next = { ...plan('next'), ...nextSummary, trainee_id: 'student', status: 'draft' as const }
    old.days[0] = { ...old.days[0], id: 'old-current-day', completed_at: null }
    api.getStudentPlanHandoff.mockResolvedValue(handoffFixture)
    api.getStudentPlans.mockResolvedValue([next, old]); api.getPlan.mockImplementation(async (id: string) => id === old.id ? old : next)
    await act(async () => { root.render(<PlanWorkspace onLogout={vi.fn()} me={me} />); await settle() })
    expect(api.captureEditorProps.mock.calls.at(-1)?.[0].studentPlanCursor).toMatchObject({ kind: 'day', dayId: 'old-current-day' })
  })

})
