import { acknowledge, answerPrompt, promptText } from '../../test/prompt'
import { installLocalStorageMock } from '../../test/localStorageMock'
import { openBlockDay } from './blockGridTestUtils'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlanWithChildren, StudentSetLog } from '../../api/types'
import * as coach from '../../api/coach'
import { ApiException } from '../../api/client'
import { setLocale } from '../../i18n/locale'
import { PlanEditor } from './PlanEditor'
import { reconcilePlan, type SaveResult } from './reconcile'
import { syncPlanScheduleToWeeks } from './mapping'
import type { DayCol, ExerciseRow, Week } from './types'

const planApi = vi.hoisted(() => ({
  shiftPlan: vi.fn(),
  undoPlanShift: vi.fn(),
  getPlan: vi.fn(),
  batchDays: vi.fn(),
}))
const pendingApi = vi.hoisted(() => ({
  getPendingRevision: vi.fn(),
  putPendingRevision: vi.fn(),
  deletePendingRevision: vi.fn(),
}))

vi.mock('../../api/plans', () => planApi)
vi.mock('../../api/pendingRevision', () => pendingApi)

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function row(id: string, name: string): ExerciseRow {
  return {
    id, serverRowId: id, serverSortOrder: 0, hasLogs: false, conflictMessage: null,
    exerciseId: id, name, ku: true, custom: false, isMain: true,
    aux: false, reps: '5', mode: 'kg', boxes: [{ val: '100', empty: false }], note: '',
  }
}

function week(status: Array<'pending' | 'completed' | 'empty'> = [
  'pending', 'empty', 'completed', 'empty', 'pending', 'empty', 'empty',
]): Week {
  return {
    num: 1, num2: '01', range: '7/20 – 7/26', isCurrent: false, vol: '',
    days: status.map((state, dow): DayCol => ({
      dow,
      dowLabel: `周${['一', '二', '三', '四', '五', '六', '日'][dow]}`,
      dateLabel: `7/${20 + dow}`,
      serverDayId: state === 'empty' ? null : `day-${dow}`,
      completedAt: state === 'completed' ? '2026-07-22T08:00:00Z' : null,
      rest: state === 'empty',
      rows: state === 'empty' ? [] : [row(`row-${dow}`, dow === 0 ? '深蹲' : '训练')],
    })),
  }
}

function plan(shifted = false): PlanWithChildren {
  return {
    id: 'plan', coach_id: 'coach', trainee_id: 'student', name: '计划',
    start_date: '2026-07-20', end_date: '2026-07-26', plan_weeks: 1,
    source: 'coach', source_template_id: null, status: 'published', kind: 'regular',
    created_at: '', updated_at: '', total_shift_days: shifted ? 2 : 0,
    latest_shift_created_at: shifted ? '2026-07-19T10:00:00Z' : null,
    latest_shift: shifted ? {
      batch_id: 'batch', actor_role: 'coach', anchor_date: '2026-07-20',
      offset_days: 2, created_at: '2026-07-19T10:00:00Z',
    } : null,
    days: [
      { id: 'day-0', plan_id: 'plan', day_of_week: 1, week_number: 1, sort_order: 0,
        shifted_to_date: shifted ? '2026-07-22' : null, completed_at: null, exercises: [] },
      { id: 'day-2', plan_id: 'plan', day_of_week: 3, week_number: 1, sort_order: 1,
        shifted_to_date: null, completed_at: '2026-07-22T08:00:00Z', exercises: [] },
      { id: 'day-4', plan_id: 'plan', day_of_week: 5, week_number: 1, sort_order: 2,
        shifted_to_date: shifted ? '2026-07-26' : null, completed_at: null, exercises: [] },
    ],
  }
}

function athletePlan() {
  const p = plan()
  p.start_date = '2026-12-21'
  p.end_date = '2026-12-27'
  p.days[1] = { ...p.days[1], completed_at: null, coach_date: '2026-12-23', shifted_to_date: '2026-12-24' }
  p.days[2] = { ...p.days[2], coach_date: '2026-12-26', shifted_to_date: '2026-12-27' }
  return p
}

function shiftedWeek(): Week {
  const shifted = week()
  shifted.range = '7/22 – 7/26'
  shifted.days[0] = {
    ...shifted.days[0], dowLabel: '周三', dateLabel: '7/22', shiftedToDate: '2026-07-22',
    shiftBadge: { originalDate: '2026-07-20', days: 2 },
  }
  shifted.days[4] = {
    ...shifted.days[4], dowLabel: '周日', dateLabel: '7/26', shiftedToDate: '2026-07-26',
    shiftBadge: { originalDate: '2026-07-24', days: 2 },
  }
  return shifted
}

function click(button: Element): void {
  button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

function setInput(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function historyKey(redo = false): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey: redo, bubbles: true }))
}

function button(host: ParentNode, label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)
  if (!found) throw new Error(`button not found: ${label}`)
  return found
}

function shiftMonday(host: HTMLElement) {
  const entry = host.querySelector<HTMLButtonElement>('[data-block-day-id="day-0"] button[aria-label="后移…"]')
  expect(entry).not.toBeNull()
  act(() => click(entry!))
  expect(host.querySelector('.block-edit-head')).toBeNull()
}

function collapseDay(host: HTMLElement) {
  act(() => click(button(host, 'Esc 收起')))
}

describe('coach plan shift UI', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    planApi.shiftPlan.mockReset()
    planApi.undoPlanShift.mockReset()
    planApi.getPlan.mockReset()
    planApi.batchDays.mockReset()
    pendingApi.getPendingRevision.mockReset().mockResolvedValue(null)
    pendingApi.putPendingRevision.mockReset().mockResolvedValue({})
    pendingApi.deletePendingRevision.mockReset().mockResolvedValue(undefined)
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true })
  })

  afterEach(() => {
    act(() => root.unmount())
    setLocale('zh')
    host.remove()
    document.querySelectorAll('[data-plan-shift-panel]').forEach((element) => element.remove())
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each([
    ['by-week', 'zh', 'published', '学员调整', '教练原排 周三 12/23'],
    ['by-day', 'zh-Hant', 'completed', '學員調整', '教練原排 週三 12/23'],
    ['by-day', 'en', 'published', 'Athlete moved', 'Your date: Wed 12/23'],
  ] as const)('shows both athlete moves and coach dates in %s (%s, %s)', async (layout, locale, status, label, title) => {
    installLocalStorageMock()
    localStorage.setItem('meetpr.plan-editor.block-layout', layout)
    setLocale(locale)
    await act(async () => root.render(<PlanEditor initialWeeks={syncPlanScheduleToWeeks([week()], athletePlan())} weeksCount={1} studentName="学员"
      planName="计划" planStartDate="2026-12-21" planStatus={status} restDaysEnabled initialPublished />))
    const wed = host.querySelector<HTMLElement>('[data-dx="2"][data-block-day-id="day-2"]')!
    expect(wed.querySelector('.block-date')?.textContent).toContain(locale === 'en' ? 'D2 · Dec 24' : 'D2 · 12/24')
    expect(host.querySelector('.block-cell[data-dx="3"]')?.classList.contains('is-rest')).toBe(true)
    expect(wed.querySelector('.block-date [title]')?.getAttribute('title')).toBe(title)
    expect([...host.querySelectorAll('.block-date [title]')].map(el => el.textContent)).toEqual([label, label])
    expect(host.querySelector('[data-shift-badge], [data-plan-shift-notice]')).toBeNull()
    openBlockDay(host, 1, 2)
    expect(host.querySelector(`.block-edit-head [title="${title}"]`)?.textContent).toBe(label)
  })

  it.each(['by-week', 'by-day'])('019 opens a day and its shift panel from a deep link in %s layout', async layout => {
    installLocalStorageMock()
    localStorage.setItem('meetpr.plan-editor.block-layout', layout)
    await act(async () => root.render(<PlanEditor initialWeeks={[week()]} weeksCount={1} studentName="学员" planName="计划"
      currentPlanId="plan" planStartDate="2026-07-20" planStatus="published" initialPublished
      dayIntent={{ token: 1, planDayId: 'day-4', openShift: true }} />))
    expect(host.querySelector('.block-edit-head .day-shift-action')).toBeNull()
    expect(host.querySelector('.block-edit-footer .day-shift-action')).toBeNull()
    expect(host.querySelector('.block-edit-head')?.textContent).toContain('7/24')
    const panel = document.querySelector<HTMLElement>('[data-plan-shift-panel]')!
    const increment = button(panel, '+')
    act(() => { increment.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); click(increment) })
    expect(panel.textContent).toContain('后移 2 天')
    expect(host.querySelector('.block-edit-head')).not.toBeNull()
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.querySelector('[data-plan-shift-panel]')).toBeNull()
  })

  it.each(['contextmenu', 'more'])('opens the shift preview for the menu target via %s', async gesture => {
    await act(async () => root.render(<PlanEditor initialWeeks={[week()]} weeksCount={1} studentName="学员" planName="计划"
      currentPlanId="plan" planStartDate="2026-07-20" planStatus="published" restDaysEnabled initialPublished />))
    const cell = host.querySelector<HTMLElement>('[data-block-day-id="day-4"]')!
    if (gesture === 'more') act(() => click(cell.querySelector('[data-day-menu]')!))
    else act(() => cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
    act(() => click(button(host.querySelector('[role="menu"]')!, '后移…')))
    expect(host.querySelector('[role="menu"]')).toBeNull()
    expect(host.querySelector('.block-edit-head')).toBeNull()
    expect(document.querySelector('[data-plan-shift-panel]')?.textContent).toContain('从 7/24（W1D3）起后移')
  })

  it('offers shifting for a newly saved day after the plan is published', async () => {
    const draftWeek = week(['pending', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty'])
    draftWeek.days[0].serverDayId = null
    draftWeek.days[0].rows[0].serverRowId = null
    planApi.getPlan.mockResolvedValue({ ...plan(), status: 'draft', days: [] })
    planApi.batchDays.mockResolvedValue({ ...plan(), status: 'draft', days: [plan().days[0]] })
    const saved = await reconcilePlan('plan', [draftWeek])

    await act(async () => root.render(
      <PlanEditor initialWeeks={saved.weeks} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished />,
    ))
    const entry = host.querySelector<HTMLButtonElement>('[data-block-day-id="day-0"] button[aria-label="后移…"]')
    expect(entry).not.toBeNull()
    act(() => click(entry!))
    expect(host.querySelector('.block-edit-head')).toBeNull()
    expect(document.querySelector('[data-plan-shift-panel]')?.textContent).toContain('从 7/20（W1D1）起后移')
  })

  it('retains saved day identity when undoing draft edits after publication', async () => {
    const draftWeek = week(['pending', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty'])
    draftWeek.days[0].serverDayId = null
    draftWeek.days[0].rows[0].serverRowId = null
    planApi.getPlan.mockResolvedValue({ ...plan(), status: 'draft', days: [] })
    planApi.batchDays.mockResolvedValue({ ...plan(), status: 'draft', days: [plan().days[0]] })
    const onSave = vi.fn((saved: Week[]) => reconcilePlan('plan', saved))
    function EditorSession() {
      const [status, setStatus] = useState<'draft' | 'published'>('draft')
      return <PlanEditor initialWeeks={[draftWeek]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus={status}
        onSave={onSave} onPublish={async () => setStatus('published')} />
    }
    await act(async () => root.render(<EditorSession />))
    openBlockDay(host)
    const monday = host.querySelector<HTMLElement>('.day[data-dow="0"]')!
    const note = monday.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!
    act(() => setInput(note, 'draft edit'))
    await act(async () => click(button(host, '发布给学员')))
    act(() => historyKey())
    expect(note.value).toBe('')
    collapseDay(host)
    expect(host.querySelector('[data-block-day-id="day-0"] button[aria-label="后移…"]')).not.toBeNull()
    openBlockDay(host)
    act(() => historyKey(true))
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('draft edit')
    await act(async () => click(button(host, '更新计划')))
    expect(onSave.mock.calls[1][0][0].days[0].serverDayId).toBe('day-0')
  })

  it.each(['date', 'weekday', 'settings'])('asks before moving an athlete-adjusted day by %s and leaves it untouched on cancel', async mode => {
    installLocalStorageMock()
    const p = athletePlan()
    await act(async () => root.render(<PlanEditor initialWeeks={syncPlanScheduleToWeeks([week()], p)}
      weeksCount={1} planStartDate={p.start_date} studentName="学员" planName="计划"
      planStatus="published" initialPublished restDaysEnabled openSettingsRequest={mode === 'settings'} />))
    if (mode === 'settings') {
      act(() => click(host.querySelector('[data-training-weekday="2"]')!))
      act(() => click(host.querySelector('[data-training-weekday="3"]')!))
      await act(async () => click(host.querySelector('form [type="submit"]')!))
    } else if (mode === 'date') {
      openBlockDay(host, 1, 2)
      act(() => click(host.querySelector('.block-edit-date button')!))
      const input = host.querySelector<HTMLInputElement>('.block-edit-date input')!
      expect(input.value).toBe('2026-12-23')
      act(() => setInput(input, '2026-12-24'))
    } else {
      act(() => click(host.querySelector('.block-column [title="周三"]')!))
      const select = host.querySelector<HTMLSelectElement>('.block-column select')!
      act(() => { select.value = '3'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    }
    expect(promptText()).toContain('保存后该天的后移日期会丢失')
    await answerPrompt(false)
    expect(host.querySelector('[data-block-day-id="day-2"][data-dx="2"]')?.textContent).toContain('学员调整')
  })

  it('previews and submits a shift from coach dates, then reads the cleared schedule', async () => {
    const p = athletePlan()
    p.days.push({ ...p.days[0], id: 'rest', day_of_week: 7, is_rest: true })
    const initial = week()
    initial.days[6].dayType = 'rest'
    p.days[0] = { ...p.days[0], completed_at: '2026-12-22T08:00:00Z', coach_date: '2026-12-23', shifted_to_date: '2026-12-22' }
    const shifted = [
      { day_id: 'day-2', shifted_to_date: '2026-12-24' },
      { day_id: 'day-4', shifted_to_date: '2026-12-27' },
    ]
    planApi.shiftPlan.mockResolvedValue({ batch_id: 'shift', anchor_date: '2026-12-23', offset_days: 1,
      shifted_days: shifted, skipped_completed_day_ids: ['day-0'], total_shift_days: 1 })
    planApi.getPlan.mockResolvedValue({ ...p, days: [p.days[0], p.days[3], ...shifted.map((day, i) =>
      ({ ...p.days[i + 1], coach_date: null, shifted_to_date: day.shifted_to_date }))] })
    await act(async () => root.render(<PlanEditor initialWeeks={syncPlanScheduleToWeeks([initial], p)}
      weeksCount={1} planStartDate={p.start_date} studentName="学员" planName="计划" currentPlanId="plan"
      planStatus="published" initialPublished restDaysEnabled />))
    act(() => click(host.querySelector('[data-block-day-id="day-2"] .block-shift-action')!))
    const panel = document.querySelector<HTMLElement>('[data-plan-shift-panel]')!
    expect(panel.textContent).toContain('从 12/23（W1D2）起后移')
    expect(panel.textContent).toContain('→ 12/24 周四')
    expect(panel.textContent).toContain('影响 2 个训练日 · 已完成的 1 天不动')
    expect(panel.textContent).toContain('周期结束日 12/26 → 12/27')
    await act(async () => click(button(panel, '后移 1 天')))
    expect(planApi.shiftPlan).toHaveBeenCalledWith('plan', { anchor_date: '2026-12-23', offset_days: 1 })
    expect(planApi.getPlan).toHaveBeenCalledWith('plan')
    expect(host.querySelector('[data-block-day-id="day-2"][data-dx="3"] .block-date')?.textContent).toContain('12/24已后移')
    expect(host.querySelector('[data-block-day-id="day-0"] .block-date')?.textContent).toContain('12/22学员调整')
  })

  it('clears pending moves even before the anchor on POST success if the refresh fails', async () => {
    const p = athletePlan()
    p.days[0] = { ...p.days[0], completed_at: '2026-12-22T08:00:00Z', coach_date: '2026-12-21', shifted_to_date: '2026-12-22' }
    planApi.shiftPlan.mockResolvedValue({ batch_id: 'shift', anchor_date: '2026-12-26', offset_days: 2,
      shifted_days: [{ day_id: 'day-4', shifted_to_date: '2026-12-28' }],
      skipped_completed_day_ids: [], total_shift_days: 3 })
    planApi.getPlan.mockRejectedValue(new Error('offline'))
    await act(async () => root.render(<PlanEditor initialWeeks={syncPlanScheduleToWeeks([week()], p)}
      weeksCount={1} planStartDate={p.start_date} studentName="学员" planName="计划" currentPlanId="plan"
      planStatus="published" initialPublished restDaysEnabled />))
    act(() => click(host.querySelector('[data-block-day-id="day-4"] .block-shift-action')!))
    const panel = document.querySelector<HTMLElement>('[data-plan-shift-panel]')!
    act(() => click(button(panel, '+')))
    expect(panel.textContent).toContain('影响 1 个训练日')
    await act(async () => click(button(panel, '后移 2 天')))
    expect(planApi.shiftPlan).toHaveBeenCalledWith('plan', { anchor_date: '2026-12-26', offset_days: 2 })
    expect(host.querySelector('[data-block-day-id="day-2"] .block-date')?.textContent).toBe('D2 · 12/23')
    expect(host.querySelector('[data-block-day-id="day-4"] .block-date')?.textContent).toContain('12/28已后移')
    expect(host.querySelector('[data-block-day-id="day-0"] .block-date')?.textContent).toContain('12/22学员调整')
  })

  it('previews affected days and refreshes the mapped grid and chip after shifting', async () => {
    vi.useFakeTimers()
    planApi.shiftPlan.mockResolvedValue({
      batch_id: 'batch', anchor_date: '2026-07-20', offset_days: 2,
      shifted_days: [
        { day_id: 'day-0', shifted_to_date: '2026-07-22' },
        { day_id: 'day-4', shifted_to_date: '2026-07-26' },
      ],
      skipped_completed_day_ids: ['day-2'], total_shift_days: 2,
    })

    planApi.getPlan.mockResolvedValue(plan(true))

    const onSave = vi.fn(async (saved: Week[]) => ({
      changedDays: 0, degradedRows: 0, skippedRows: 0, weeks: saved,
    }))
    act(() => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished totalShiftDays={0} latestShift={null}
        onSave={onSave} />,
    ))
    shiftMonday(host)

    const panel = document.body.querySelector<HTMLElement>('[data-plan-shift-panel]')!
    expect(panel.textContent).toContain('从 7/20（W1D1）起后移')
    expect(panel.textContent).toContain('W1D1 深蹲日 → 7/21 周二')
    expect(panel.textContent).toContain('影响 2 个训练日 · 已完成的 1 天不动')
    expect(panel.textContent).toContain('周期结束日 7/24 → 7/25')

    act(() => click(button(panel, '+')))
    expect(panel.textContent).toContain('W1D1 深蹲日 → 7/22 周三')
    expect(panel.textContent).toContain('周期结束日 7/24 → 7/26')

    await act(async () => { click(button(panel, '后移 2 天')); await Promise.resolve() })

    expect(planApi.shiftPlan).toHaveBeenCalledWith('plan', { anchor_date: '2026-07-20', offset_days: 2 })
    expect(planApi.getPlan).toHaveBeenCalledWith('plan')
    openBlockDay(host)
    expect(host.querySelector('.day[data-dow="0"] [data-day-calendar-label]')?.textContent).toContain('7/22')
    expect(host.querySelector('.day[data-dow="0"] [data-shift-badge]')?.getAttribute('title'))
      .toBe('原定 7/20 · 已后移 2 天')
    expect(host.querySelector('[data-plan-shift-notice]')?.textContent).toContain('已后移 2 天 · 7/20 起')
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toBe('已发布给 学员')
    expect(host.querySelector('.coach-toast')?.textContent).toBe('已后移 2 天 · 学员端将自动更新')
    await act(async () => { await vi.advanceTimersByTimeAsync(3499) })
    expect(host.querySelector('.coach-toast')).not.toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(host.querySelector('.coach-toast')).toBeNull()
    expect(host.querySelector('[data-testid="plan-save-status"]')?.classList.contains('published-dirty')).toBe(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(3_001) })
    expect(pendingApi.putPendingRevision).not.toHaveBeenCalled()
    expect(onSave).not.toHaveBeenCalled()
  })

  it.each(['refresh succeeds', 'refresh fails'] as const)('keeps the shifted schedule while undoing and redoing prescription edits when %s', async (refresh) => {
    planApi.shiftPlan.mockResolvedValue({
      batch_id: 'batch', anchor_date: '2026-07-20', offset_days: 2,
      shifted_days: [
        { day_id: 'day-0', shifted_to_date: '2026-07-22' },
        { day_id: 'day-4', shifted_to_date: '2026-07-26' },
      ],
      skipped_completed_day_ids: ['day-2'], total_shift_days: 2,
    })
    if (refresh === 'refresh fails') planApi.getPlan.mockRejectedValue(new Error('offline'))
    else planApi.getPlan.mockResolvedValue(plan(true))
    act(() => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished totalShiftDays={0} latestShift={null} />,
    ))
    openBlockDay(host)

    const monday = host.querySelector<HTMLElement>('.day[data-dow="0"]')!
    const note = monday.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!
    act(() => setInput(note, 'first edit'))
    act(() => setInput(note, 'second edit'))
    act(() => historyKey())
    expect(note.value).toBe('first edit')
    collapseDay(host)
    shiftMonday(host)
    const panel = document.body.querySelector<HTMLElement>('[data-plan-shift-panel]')!
    act(() => click(button(panel, '+')))
    await act(async () => { click(button(panel, '后移 2 天')); await Promise.resolve() })

    openBlockDay(host)
    const reopened = host.querySelector<HTMLElement>('.day[data-dow="0"]')!
    const reopenedNote = reopened.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!
    act(() => historyKey())
    expect(reopenedNote.value).toBe('')
    expect(reopened.querySelector('[data-day-calendar-label]')?.textContent).toContain('7/22')
    expect(reopened.querySelector('[data-shift-badge]')?.getAttribute('title')).toBe('原定 7/20 · 已后移 2 天')
    act(() => historyKey(true))
    expect(reopenedNote.value).toBe('first edit')
    act(() => historyKey(true))
    expect(reopenedNote.value).toBe('second edit')
    expect(reopened.querySelector('[data-day-calendar-label]')?.textContent).toContain('7/22')
    collapseDay(host)
    shiftMonday(host)
    expect(document.body.querySelector('[data-plan-shift-panel]')?.textContent).toContain('从 7/22（W1D1）起后移')
  })

  it('keeps the restored schedule while undoing and redoing edits after undoing a shift', async () => {
    planApi.undoPlanShift.mockResolvedValue(undefined)
    planApi.getPlan.mockResolvedValue(plan(false))
    act(() => root.render(
      <PlanEditor initialWeeks={[shiftedWeek()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished totalShiftDays={2} latestShift={plan(true).latest_shift} />,
    ))
    openBlockDay(host)

    const monday = host.querySelector<HTMLElement>('.day[data-dow="0"]')!
    const note = monday.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!
    act(() => setInput(note, 'first edit'))
    act(() => setInput(note, 'second edit'))
    act(() => historyKey())
    expect(note.value).toBe('first edit')
    await act(async () => { click(button(host, '撤销')); await Promise.resolve() })
    await answerPrompt(true)

    act(() => historyKey())
    expect(note.value).toBe('')
    expect(monday.querySelector('[data-day-calendar-label]')?.textContent).toContain('7/20')
    expect(monday.querySelector('[data-shift-badge]')).toBeNull()
    act(() => historyKey(true))
    expect(note.value).toBe('first edit')
    act(() => historyKey(true))
    expect(note.value).toBe('second edit')
    expect(monday.querySelector('[data-day-calendar-label]')?.textContent).toContain('7/20')
    expect(monday.querySelector('[data-shift-badge]')).toBeNull()
    expect(host.querySelector('[data-plan-shift-notice]')).toBeNull()
  })

  it.each([false, true])('keeps recreated day schedule through prescription undo/redo when save has concurrent edits: %s', async (editDuringSave) => {
    let finishSave!: (result: SaveResult) => void
    const onSave = vi.fn((_: Week[]) => new Promise<SaveResult>(resolve => { finishSave = resolve }))
    await act(async () => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished onSave={onSave} />,
    ))
    openBlockDay(host)

    const monday = host.querySelector<HTMLElement>('.day[data-dow="0"]')!
    const note = monday.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!
    act(() => setInput(note, 'first edit'))
    act(() => setInput(note, 'second edit'))
    act(() => historyKey())
    act(() => click(button(host, '更新计划')))
    if (editDuringSave) act(() => setInput(note, 'during save'))
    const backend = plan(true)
    backend.days[0].id = 'recreated-day'
    await act(async () => finishSave({
      changedDays: 1, skippedRows: 0, degradedRows: 0,
      weeks: syncPlanScheduleToWeeks(onSave.mock.calls[0][0], backend),
    }))
    expect(note.value).toBe(editDuringSave ? 'during save' : 'first edit')
    expect(monday.querySelector('[data-day-calendar-label]')?.textContent).toContain('7/22')

    act(() => historyKey())
    expect(note.value).toBe(editDuringSave ? 'first edit' : '')
    expect(monday.querySelector('[data-day-calendar-label]')?.textContent).toContain('7/22')
    act(() => historyKey(true))
    expect(note.value).toBe(editDuringSave ? 'during save' : 'first edit')
    if (!editDuringSave) {
      act(() => historyKey(true))
      expect(note.value).toBe('second edit')
    }
    expect(monday.querySelector('[data-shift-badge]')?.getAttribute('title'))
      .toBe('原定 7/20 · 已后移 2 天')

    act(() => click(button(host, '更新计划')))
    expect(onSave.mock.calls[1][0][0].days[0].serverDayId).toBe('recreated-day')
    await act(async () => finishSave({
      changedDays: 0, skippedRows: 0, degradedRows: 0, weeks: onSave.mock.calls[1][0],
    }))
  })

  it('keeps the refreshed schedule through undo/redo after a save conflict', async () => {
    const fresh = plan(true)
    fresh.days[0].id = 'live-day'
    planApi.getPlan.mockResolvedValueOnce(plan()).mockResolvedValueOnce(fresh)
    planApi.batchDays.mockRejectedValueOnce(new ApiException(409, 'PLAN_HISTORY_IMMUTABLE'))
    const onSave = vi.fn((saved: Week[]) => reconcilePlan('plan', saved))
    await act(async () => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished onSave={onSave} />,
    ))
    openBlockDay(host)

    const monday = host.querySelector<HTMLElement>('.day[data-dow="0"]')!
    const note = monday.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!
    act(() => setInput(note, 'first edit'))
    act(() => setInput(note, 'second edit'))
    act(() => historyKey())
    await act(async () => click(button(host, '更新计划')))
    await acknowledge()
    expect(monday.querySelector('[data-day-calendar-label]')?.textContent).toContain('7/22')
    act(() => historyKey())
    expect(note.value).toBe('')
    expect(monday.querySelector('[data-day-calendar-label]')?.textContent).toContain('7/22')
    act(() => historyKey(true))
    expect(note.value).toBe('first edit')
    act(() => historyKey(true))
    expect(note.value).toBe('second edit')
    expect(monday.querySelector('[data-shift-badge]')?.getAttribute('title'))
      .toBe('原定 7/20 · 已后移 2 天')
    planApi.getPlan.mockResolvedValue(fresh)
    planApi.batchDays.mockResolvedValue(fresh)
    await act(async () => click(button(host, '更新计划')))
    expect(onSave.mock.calls[1][0][0].days[0].serverDayId).toBe('live-day')
  })

  it('keeps the cycle end unchanged when the final training day is completed', async () => {
    const finalCompleted = week([
      'pending', 'empty', 'empty', 'empty', 'empty', 'empty', 'completed',
    ])
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={[finalCompleted]} weeksCount={1} planStartDate="2026-07-20"
          studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
          initialPublished totalShiftDays={0} latestShift={null} />,
      )
      await Promise.resolve()
    })
    shiftMonday(host)

    const panel = document.body.querySelector<HTMLElement>('[data-plan-shift-panel]')!
    expect(panel.textContent).toContain('周期结束日 7/26 → 7/26')
  })

  it('uses refreshed day completion to show missed sets and hide cancellations after undoing a shift', async () => {
    const refreshed = plan()
    refreshed.days[0].completed_at = '2026-07-20T11:00:00Z'
    refreshed.days[1].completed_at = null
    planApi.undoPlanShift.mockResolvedValue(undefined)
    planApi.getPlan.mockResolvedValue(refreshed)
    vi.spyOn(coach, 'getStudentFeedback').mockResolvedValue([])
    const logs = vi.spyOn(coach, 'getStudentSetLogs').mockResolvedValue([0, 2].map(dow => ({
      plan_exercise_id: `row-${dow}`, set_index: 0, weight_kg: '170', reps: 8, completed: false, failed: false,
    } as StudentSetLog)))
    await act(async () => root.render(<PlanEditor initialWeeks={[shiftedWeek()]} weeksCount={1}
      planStartDate="2026-07-20" studentId="student" studentName="学员" planName="计划" currentPlanId="plan"
      planStatus="published" initialPublished totalShiftDays={2} latestShift={plan(true).latest_shift} />))
    const actualRows = () => [...host.querySelectorAll('.actual-display')].map(el => el.getAttribute('data-rowid'))
    expect(actualRows()).toEqual(['row-2'])
    await act(async () => click(button(host, '撤销')))
    await answerPrompt(true)
    expect(actualRows()).toEqual(['row-0'])
    expect(openBlockDay(host, 1, 0).querySelector('.tone-missed')?.textContent).toBe('170×8')
    expect(logs).toHaveBeenCalledOnce()
  })

  it('undoes the latest batch and restores the refreshed schedule', async () => {
    planApi.undoPlanShift.mockResolvedValue(undefined)
    planApi.getPlan.mockResolvedValue(plan(false))
    const latestShift = plan(true).latest_shift

    act(() => root.render(
      <PlanEditor initialWeeks={[shiftedWeek()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished totalShiftDays={2} latestShift={latestShift} />,
    ))
    openBlockDay(host)


    await act(async () => { click(button(host, '撤销')); await Promise.resolve() })

    expect(promptText()).toBe('撤销最近一次后移（7/20 起 2 天）？学员端会同步恢复。')
    await answerPrompt(false)
    expect(planApi.undoPlanShift).not.toHaveBeenCalled()
    await act(async () => click(button(host, '撤销')))
    await answerPrompt(true)
    expect(planApi.undoPlanShift).toHaveBeenCalledWith('plan')
    expect(planApi.getPlan).toHaveBeenCalledWith('plan')
    expect(host.querySelector('.day[data-dow="0"] [data-day-calendar-label]')?.textContent).toContain('7/20')
    expect(host.querySelector('[data-plan-shift-notice]')).toBeNull()
  })

  it('undoes only one batch when undo is activated twice before the refresh finishes', async () => {
    let finishUndo!: () => void
    planApi.undoPlanShift.mockImplementation(() => new Promise<void>((resolve) => { finishUndo = resolve }))
    planApi.getPlan.mockResolvedValue(plan(false))
    act(() => root.render(
      <PlanEditor initialWeeks={[shiftedWeek()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished totalShiftDays={2} latestShift={plan(true).latest_shift} />,
    ))
    openBlockDay(host)


    const undo = button(host, '撤销')
    act(() => { click(undo); click(undo) })
    expect(planApi.undoPlanShift).not.toHaveBeenCalled()
    await answerPrompt(true)
    expect(planApi.undoPlanShift).toHaveBeenCalledTimes(1)
    expect(undo.disabled).toBe(true)
    await act(async () => { finishUndo(); await Promise.resolve() })
    expect(host.querySelector('[data-plan-shift-notice]')).toBeNull()
  })

  it('retries only the refresh after undo succeeds but loading the remaining schedule fails', async () => {
    planApi.undoPlanShift.mockResolvedValue(undefined)
    planApi.getPlan.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(plan(false))
    act(() => root.render(
      <PlanEditor initialWeeks={[shiftedWeek()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished totalShiftDays={2} latestShift={plan(true).latest_shift} />,
    ))
    openBlockDay(host)


    await act(async () => { click(button(host, '撤销')); await Promise.resolve() })
    await answerPrompt(true)
    expect(host.querySelector('[data-plan-shift-notice]')).not.toBeNull()
    expect(host.querySelector('.coach-toast')?.textContent).toContain('后移已撤销 · 日期刷新失败')
    await act(async () => { click(button(host, '重试刷新')); await Promise.resolve() })
    expect(planApi.undoPlanShift).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-plan-shift-notice]')).toBeNull()
  })

  it('keeps historical plan schedules read-only, including undoing shifts', () => {
    act(() => root.render(
      <PlanEditor initialWeeks={[shiftedWeek()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="已完成计划" currentPlanId="plan" planStatus="completed"
        readOnly totalShiftDays={2} latestShift={plan(true).latest_shift} />,
    ))
    openBlockDay(host)


    expect(host.querySelector('[data-plan-shift-notice]')?.textContent).toContain('已后移 2 天')
    expect(host.querySelector('[data-plan-shift-undo]')).toBeNull()
  })

  it.each(['draft', 'read-only', 'rest'] as const)('hides both shift entries for a %s day', async mode => {
    const source = week()
    if (mode === 'rest') source.days[0].dayType = 'rest'
    await act(async () => root.render(
      <PlanEditor initialWeeks={[source]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus={mode === 'draft' ? 'draft' : 'published'}
        readOnly={mode === 'read-only'} restDaysEnabled
        totalShiftDays={0} latestShift={null} />,
    ))
    const cell = host.querySelector<HTMLElement>('[data-block-day-id="day-0"]')!
    expect(cell.querySelector('button[aria-label="后移…"]')).toBeNull()
    act(() => cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
    expect(host.querySelector('[role="menu"]')!.textContent).not.toContain('后移…')
  })

  it('disables shifting when no incomplete training day remains at the anchor', async () => {
    const completed = week(['completed', 'empty', 'completed', 'empty', 'completed', 'empty', 'empty'])
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={[completed]} weeksCount={1} planStartDate="2026-07-20"
          studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
          initialPublished totalShiftDays={0} latestShift={null} />,
      )
      await Promise.resolve()
    })
    shiftMonday(host)

    const panel = document.body.querySelector<HTMLElement>('[data-plan-shift-panel]')!
    expect(panel.textContent).toContain('影响 0 个训练日')
    expect(panel.textContent).toContain('该日期之后没有可后移的训练日')
    expect(button(panel, '后移 1 天').disabled).toBe(true)
    expect(planApi.shiftPlan).not.toHaveBeenCalled()
  })

  it('maps shift and undo 409 races to refreshed plan state', async () => {
    planApi.shiftPlan.mockRejectedValue(new ApiException(409, 'SHIFT_NO_TARGET_DAYS'))
    planApi.getPlan.mockResolvedValueOnce(plan(false))
    act(() => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
        initialPublished totalShiftDays={0} latestShift={null} />,
    ))
    shiftMonday(host)
    const panel = document.body.querySelector<HTMLElement>('[data-plan-shift-panel]')!

    await act(async () => { click(button(panel, '后移 1 天')); await Promise.resolve() })
    expect(panel.querySelector('[role="alert"]')?.textContent).toBe('该日期之后没有可后移的训练日')
    expect(host.querySelector('.coach-toast')?.textContent).toBe('该日期之后没有可后移的训练日')
    expect(planApi.getPlan).toHaveBeenCalledWith('plan')

    planApi.undoPlanShift.mockRejectedValue(new ApiException(409, 'NO_ACTIVE_SHIFT'))
    planApi.getPlan.mockResolvedValueOnce(plan(false))
    act(() => root.render(
      <PlanEditor initialWeeks={[shiftedWeek()]} weeksCount={1} planStartDate="2026-07-20"
        studentName="学员" planName="计划" currentPlanId="plan-undo" planStatus="published"
        initialPublished totalShiftDays={2} latestShift={plan(true).latest_shift} />,
    ))
    openBlockDay(host)


    await act(async () => { click(button(host, '撤销')); await Promise.resolve() })
    await answerPrompt(true)
    expect(host.querySelector('[data-plan-shift-notice]')).toBeNull()
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).not.toContain('失败')
  })
})
