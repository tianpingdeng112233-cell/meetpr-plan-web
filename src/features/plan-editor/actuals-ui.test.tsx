import { openBlockDay } from './blockGridTestUtils'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StudentSetLog } from '../../api/types'
import { PlanEditor } from './PlanEditor'
import { ExerciseIndex } from './exerciseIndex'
import type { DayCol, ExerciseRow, Week } from './types'

const api = vi.hoisted(() => ({
  getExerciseStats: vi.fn(),
  getStudentSetLogs: vi.fn(),
}))

vi.mock('../../api/coach', () => ({
  getExerciseStats: api.getExerciseStats,
  getStudentSetLogs: api.getStudentSetLogs,
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function log(overrides: Partial<StudentSetLog>): StudentSetLog {
  return {
    id: `log-${overrides.set_index ?? 0}`, student_id: 'student-1', plan_exercise_id: 'pe-1',
    exercise_id: 'squat', set_index: 0, weight_kg: '90.00', reps: 5, rpe: '8.0', coach_rpe: null,
    completed: true, failed: false, assumed: false, adhoc: false,
    logged_date: '2026-08-10', logged_at: '2026-08-10T10:00:00Z',
    ...overrides,
  } as StudentSetLog
}

function row(): ExerciseRow {
  return {
    id: 'squat-row', serverRowId: 'pe-1', serverSortOrder: null, hasLogs: true, conflictMessage: null,
    exerciseId: 'squat', name: '低杠深蹲', ku: true, custom: false, isMain: true, aux: false,
    reps: '5', mode: 'kg', weightMode: 'per_set',
    intensity: { mode: 'rpe', value: '8', high: '' },
    intensityMode: 'uniform',
    intensityBoxes: [{ val: '8', empty: false }, { val: '8', empty: false }, { val: '8', empty: false }],
    boxes: [{ val: '90', empty: false }, { val: '95', empty: false }, { val: '100', empty: false }],
    note: '',
  }
}

function week(): Week {
  const days: DayCol[] = [{ dow: 0, dowLabel: '周一', dateLabel: '7/27', rest: false, rows: [row()] }]
  return { num: 1, num2: '01', range: '7/27–8/2', isCurrent: false, vol: '', days }
}

describe('plan editor actual-set chips (SPEC-038)', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    api.getExerciseStats.mockReset()
    api.getExerciseStats.mockResolvedValue({ one_rm_reference: null, e1rm: null, rep_prs: [], by_set_count: {}, recent_sessions: [] })
    api.getStudentSetLogs.mockReset()
    api.getStudentSetLogs.mockResolvedValue([
      log({ set_index: 0, weight_kg: '92.50', rpe: '9.0' }),
      log({ set_index: 1, weight_kg: '101.00', rpe: '9.5' }),
      log({ set_index: 2, weight_kg: '100.00', rpe: null, completed: false, failed: true }),
    ])
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true })
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('renders per-set actuals under the target cells with 红/黄 tones and thresholds', async () => {
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={[week()]} weeksCount={1} studentId="student-1" studentName="吕子豪"
          planName="Monster" planStartDate="2026-07-27" />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)

    await act(async () => { await Promise.resolve() })

    expect(api.getStudentSetLogs).toHaveBeenCalledTimes(1)
    expect(api.getStudentSetLogs.mock.calls[0]?.[0]).toBe('student-1')
    expect(api.getStudentSetLogs.mock.calls[0]?.[1]).toBe('2026-07-27')

    const weightChips = [...host.querySelectorAll('[data-actuals="combined"] .actual-chip')]
    expect(weightChips.map((chip) => chip.textContent)).toEqual(['92.5×5@9', '101×5@9.5', '100×5 力竭'])
    // 任意重量偏差均红：92.5 对 90、101 对 95；力竭强制红。
    expect(weightChips.map((chip) => chip.className)).toEqual([
      'actual-chip tone-off', 'actual-chip tone-off', 'actual-chip tone-off',
    ])

  })

  it.each(['kg', 'bodyweight'] as const)('072 shows each %s attempt in the read-only grid, including extras', async mode => {
    const source = week()
    const weight_kg = mode === 'kg' ? '45' : null
    const load = weight_kg ?? '自重'
    source.days[0].rows[0] = { ...row(), reps: '力竭', mode, intensity: null,
      boxes: [0, 1, 2].map(() => ({ val: weight_kg ?? '', empty: !weight_kg })) }
    api.getStudentSetLogs.mockResolvedValue([0, 1, 12, 1].map((reps, set_index) =>
      log({ set_index, reps, weight_kg, rpe: null, failed: set_index === 3, completed: set_index !== 3 })))
    await act(async () => root.render(<PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1"
      studentName="学员" planName="计划" readOnly planStartDate="2026-07-27" />))
    expect(host.querySelector('.block-brick-summary code')?.textContent).toContain('4×力竭/力竭/12/力竭')
    const card = openBlockDay(host)
    const chips = [...card.querySelectorAll('[data-actuals="combined"] .actual-chip')]
    expect(chips.map(chip => chip.textContent)).toEqual(['力竭', '力竭', '12', '力竭 失败'].map(reps => `${load}×${reps}`))
    expect(chips.map(chip => chip.classList.contains('tone-off'))).toEqual([false, false, false, true])
  })

  it('072 only applies system fills inside the ordered plan, even when an extra matches a set number', async () => {
    const source = week()
    const target = { target_reps_max: null, rest_seconds: null, coach_note: null, load_mode: 'fixed_weight' } as const
    source.days[0].rows[0] = { ...row(), boxes: row().boxes.slice(0, 2), reps: '力竭', opaqueSets: [
      { ...target, set_number: 2, set_type: 'failed', target_reps: 1, target_weight: '45' },
      { ...target, set_number: 4, set_type: 'amrap', target_reps: 8, target_weight: '50' },
    ] }
    api.getStudentSetLogs.mockResolvedValue([
      log({ set_index: 1, filled_by: 'hold', weight_kg: null, rpe: null }),
      log({ set_index: 3, filled_by: 'hold', weight_kg: '55', reps: 3, rpe: null }),
    ])
    await act(async () => root.render(<PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1"
      studentName="学员" planName="计划" planStartDate="2026-07-27" />))
    const summary = host.querySelector('.block-brick-summary code')!
    expect(summary.textContent).toBe('2×8+/3 · 50/55')
    expect(summary.querySelectorAll('.system-filled')).toHaveLength(1)
    const chips = openBlockDay(host).querySelectorAll('[data-actuals="combined"] .actual-chip')
    expect([...chips].map(chip => chip.textContent)).toEqual(['50×8+', '55×3'])
    expect(chips[1].classList.contains('tone-added')).toBe(true)
  })

  async function renderBodyweight(logs: StudentSetLog[]) {
    const source = week()
    source.days[0].rows[0] = { ...row(), name: '引体向上', mode: 'bodyweight', weightMode: 'uniform',
      boxes: [0, 1, 2].map(() => ({ val: '', empty: true })) }
    api.getStudentSetLogs.mockResolvedValue(logs)
    await act(async () => root.render(
      <PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1" studentName="吕子豪"
        planName="Monster" planStartDate="2026-07-27" />,
    ))
    return host.querySelector('.block-brick-summary code')!
  }

  it.each([
    { loads: [null, null, null], text: '3×5 @8 · 自重', cells: ['自重×5@8', '自重×5@8', '自重×5@8'] },
    { loads: ['5', '10'], text: '2×5 @8 · 自重+5/10', cells: ['自重+5×5@8', '自重+10×5@8'] },
    { loads: [null, '0.00', '5', '10.00'], text: '4×5 @8 · 自重+0/0/5/10',
      cells: ['自重×5@8', '自重×5@8', '自重+5×5@8', '自重+10×5@8'] },
  ])('137 shows $text in BlockGrid and the recorded loads in individual cells', async ({ loads, text, cells }) => {
    const summary = await renderBodyweight(loads.map((weight_kg, set_index) => log({ set_index, weight_kg })))
    expect(summary.textContent).toBe(text)
    expect(summary.querySelector('.actual-weight-off')).toBeNull()
    expect(summary.querySelectorAll('wbr')).toHaveLength(text.split('/').length - 1)
    openBlockDay(host)
    const chips = [...host.querySelectorAll('[data-actuals="combined"] .actual-chip')]
    expect(chips.map(chip => chip.textContent)).toEqual(cells)
    if (loads.length > 3) expect(chips[3].classList.contains('tone-added')).toBe(true)
  })

  it('137 preserves per-set actual loads next to a system-filled prescription', async () => {
    const summary = await renderBodyweight([
      log({ weight_kg: null }), log({ set_index: 1, weight_kg: '10' }),
      log({ set_index: 2, weight_kg: null, filled_by: 'hold' }),
    ])
    expect(summary.textContent).toContain(' · 自重/自重+10/自重')
    expect(summary.querySelector('.system-filled')?.textContent).toBe('自重')
  })

  it('hides the completion check for cancelled sets while respecting a server lock', async () => {
    api.getStudentSetLogs.mockResolvedValue([0, 1, 2].map(set_index => log({ set_index, completed: false })))
    await act(async () => root.render(<PlanEditor initialWeeks={[week()]} weeksCount={1} studentId="student-1"
      studentName="学员" planName="计划" planStartDate="2026-07-27" />))
    expect(api.getStudentSetLogs).toHaveBeenCalledOnce()
    expect(host.querySelector('.block-brick-status')?.textContent).toBe('')
    const card = openBlockDay(host)
    expect(card.querySelector('.exrow [data-c="name"] input:disabled')).not.toBeNull()
    expect(card.querySelector('[data-actuals]')).toBeNull()
  })

  it('keeps the second set in column two after cancelling the first without requesting earlier logs', async () => {
    const source = week()
    source.days[0].serverDayId = 'day-1'
    source.days[0].rows[0].boxes.pop()
    api.getStudentSetLogs.mockResolvedValue([
      log({ weight_kg: '170', reps: 8 }),
      log({ completed: false, weight_kg: '170', reps: 8, logged_at: '2026-08-10T11:00:00Z' }),
      log({ set_index: 1, weight_kg: '95' }),
    ])
    await act(async () => root.render(<PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1"
      studentName="学员" planName="计划" planStartDate="2026-07-27" />))
    expect(api.getStudentSetLogs).toHaveBeenCalledTimes(1)
    expect(host.querySelector('.block-brick-summary code')?.textContent).toBe('1×5 @8 · 95')
    expect(host.querySelector('.day-progress')?.textContent).toBe('部分完成 1/2')
    const card = openBlockDay(host)
    expect([...card.querySelector('[data-actuals]')!.children].map(slot => slot.textContent)).toEqual(['实际', '', '95×5@8'])
    expect(card.querySelector('.tone-ok')?.textContent).toBe('95×5@8')
  })

  it('compares sparse logs with their own set target, not their recorded-list position', async () => {
    api.getStudentSetLogs.mockResolvedValue([
      log({ set_index: 1, weight_kg: '95.00' }),
      log({ set_index: 2, weight_kg: '97.50' }),
    ])
    await act(async () => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} studentId="student-1" studentName="吕子豪"
        planName="Monster" planStartDate="2026-07-27" />,
    ))
    openBlockDay(host)
    const chips = [...host.querySelectorAll('[data-actuals="combined"] .actual-chip')]
    expect(chips.map(chip => chip.textContent)).toEqual(['95×5@8', '97.5×5@8'])
    expect(chips.map(chip => chip.className)).toEqual(['actual-chip tone-ok', 'actual-chip tone-off'])
  })

  it('highlights only the weight portion of the actual overview when a prescribed set deviates', async () => {
    api.getStudentSetLogs.mockResolvedValue([
      log({ set_index: 0, weight_kg: '92.50' }),
      log({ set_index: 1, weight_kg: '95.00' }),
    ])
    await act(async () => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} studentId="student-1" studentName="吕子豪"
        planName="Monster" planStartDate="2026-07-27" />,
    ))
    const summary = host.querySelector('[data-rowid="squat-row"] .block-brick-summary code')!
    expect(summary.textContent).toBe('2×5 @8 · 92.5/95')
    expect(summary.querySelector('.actual-weight-off')?.textContent).toBe('92.5/95')
    expect(host.querySelector('[data-rowid="squat-row"]')?.getAttribute('data-hint')).toContain('90/95/100')
  })

  it('keeps missed sets crossed out on a completed day without fetching earlier logs', async () => {
    const source = week()
    Object.assign(source.days[0], { serverDayId: 'day-1', completedAt: '2026-08-10T11:00:00Z' })
    api.getStudentSetLogs.mockResolvedValue([
      log({}), log({ set_index: 1, weight_kg: '120', completed: false }), log({ set_index: 2, weight_kg: '100' }),
      log({ set_index: 3, completed: false }),
      log({ adhoc: true, plan_exercise_id: null, plan_day_id: 'day-1', exercise_id: 'curl', completed: false }),
    ])
    await act(async () => root.render(<PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1"
      studentName="学员" planName="计划" planStartDate="2026-07-27" />))
    expect(api.getStudentSetLogs).toHaveBeenCalledOnce()
    expect(host.querySelector('[data-rowid="squat-row"].actual-display')).not.toBeNull()
    expect(host.querySelector('.actual-weight-off')).toBeNull()
    const card = openBlockDay(host)
    expect([...card.querySelectorAll('.exrow .tone-missed')].map(chip => chip.textContent))
      .toEqual(['120×5@8', '90×5@8'])
    expect(card.querySelector('[data-student-added="curl"] .tone-missed')?.textContent).toBe('90×5@8')
  })

  it.each(['matching', 'extra', 'missing', 'free'] as const)(
    'does not warn about %s weights in the actual overview', async (scenario) => {
      const source = week()
      if (scenario === 'free') source.days[0].rows[0].weightMode = 'free_weight'
      api.getStudentSetLogs.mockResolvedValue([
        log({
          set_index: scenario === 'extra' ? 3 : 1,
          weight_kg: scenario === 'missing' ? null : scenario === 'matching' ? '95.00' : '120',
        }),
      ])
      await act(async () => root.render(
        <PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1" studentName="吕子豪"
          planName="Monster" planStartDate="2026-07-27" />,
      ))
      expect(host.querySelector('[data-rowid="squat-row"].actual-display')).not.toBeNull()
      expect(host.querySelector('.actual-weight-off')).toBeNull()
    },
  )

  it('025 shows actual weight, reps and RPE even when they match the prescription', async () => {
    api.getStudentSetLogs.mockResolvedValue([
      log({ set_index: 0, weight_kg: '90' }),
      log({ set_index: 1, weight_kg: '95' }),
      log({ set_index: 2, weight_kg: '100' }),
    ])
    await act(async () => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} studentId="student-1" studentName="吕子豪"
        planName="Monster" planStartDate="2026-07-27" />,
    ))
    openBlockDay(host)
    expect([...host.querySelectorAll('[data-actuals="combined"] .actual-chip')].map(chip => chip.textContent))
      .toEqual(['90×5@8', '95×5@8', '100×5@8'])
    expect(host.textContent).not.toContain('按计划')
  })

  it('renders no actual lines for a draft plan without logs', async () => {
    api.getStudentSetLogs.mockResolvedValue([])
    const draftWeek = week()
    draftWeek.days[0]!.rows[0] = { ...row(), hasLogs: false, serverRowId: null }
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={[draftWeek]} weeksCount={1} studentId="student-1" studentName="吕子豪"
          planName="Monster" planStartDate="2026-07-27" />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    expect(api.getStudentSetLogs).not.toHaveBeenCalled()
    expect(host.querySelector('[data-actuals]')).toBeNull()
  })

  it('uses the browser-local calendar date as the actuals upper bound', async () => {
    vi.useFakeTimers()
    const localNow = new Date(2026, 7, 22, 0, 30)
    vi.setSystemTime(localNow)
    const nativeToISOString = Date.prototype.toISOString
    vi.spyOn(Date.prototype, 'toISOString').mockImplementation(function (this: Date) {
      return this.getTime() === localNow.getTime()
        ? '2026-08-21T23:30:00.000Z'
        : nativeToISOString.call(this)
    })
    api.getStudentSetLogs.mockResolvedValue([])

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={[week()]} weeksCount={1} studentId="student-1" studentName="吕子豪"
          planName="Monster" planStartDate="2026-08-22" />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    expect(api.getStudentSetLogs).toHaveBeenCalledWith('student-1', '2026-08-22', '2026-08-23')
  })

  it('hides cancelled extra sets and student-added exercises without marking earlier days as skipped', async () => {
    const source = week()
    source.days[0].serverDayId = 'day-1'
    source.days[0].rows[0].hasLogs = false
    source.days.push({ ...source.days[0], dow: 1, serverDayId: 'day-2',
      rows: [{ ...row(), id: 'row-2', serverRowId: 'pe-2', hasLogs: false }] })
    api.getStudentSetLogs.mockResolvedValue([
      ...[0, 1, 2, 3].map(set_index => log({ plan_exercise_id: 'pe-2', set_index, completed: false })),
      log({ adhoc: true, plan_exercise_id: null, plan_day_id: 'day-2', exercise_id: 'curl', completed: false }),
    ])
    await act(async () => root.render(<PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1"
      studentName="学员" planName="计划" planStartDate="2026-07-27" />))
    expect(host.querySelector('[data-rowid="row-2"] code')?.textContent).toContain('90/95/100')
    expect(host.querySelector('.actual-display, [data-student-added], .day-progress')).toBeNull()
    const card = openBlockDay(host, 1, 1)
    expect(card.querySelector('[data-student-added], [data-actuals], .has-actuals')).toBeNull()
    expect(card.querySelector('.block-edit-date button:disabled')).not.toBeNull()
    expect(card.querySelector('.exrow [data-c="name"] input:enabled')).not.toBeNull()
  })

  it('keeps extra and student-added results in their original columns after cancellation', async () => {
    const source = week()
    source.days[0].serverDayId = 'day-1'
    const curl = { adhoc: true, plan_exercise_id: null, plan_day_id: 'day-1', exercise_id: 'curl' }
    api.getStudentSetLogs.mockResolvedValue([
      log({ set_index: 0, completed: false }),
      log({ set_index: 3, completed: false }),
      log({ set_index: 4, weight_kg: '110' }),
      log({ ...curl, completed: false }),
      log({ ...curl, set_index: 1, weight_kg: '20' }),
    ])
    await act(async () => root.render(<PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1"
      studentName="学员" planName="计划" planStartDate="2026-07-27" />))
    expect([...host.querySelectorAll('.block-brick-summary code')].map(el => el.textContent))
      .toEqual(['1×5 @8 · 110', '1×5 @8 · 20'])
    const card = openBlockDay(host)
    expect([...card.querySelectorAll('[data-actuals]')].map(line => [...line.children].map(slot => slot.textContent)))
      .toEqual([['实际', '', '', '', '', '110×5@8'], ['实际', '', '20×5@8']])
  })

  it('loads student-added-only days, isolates same-date days by id, and keeps save/publish plan rows unchanged', async () => {
    const source = week()
    source.days[0] = { ...source.days[0], serverDayId: 'day-1', rows: [{ ...row(), hasLogs: false }] }
    source.days.push({ ...source.days[0], dow: 1, serverDayId: 'day-2', rows: [{ ...row(), id: 'row-2', serverRowId: 'pe-2', hasLogs: false }] })
    api.getStudentSetLogs.mockResolvedValue([
      log({ adhoc: true, plan_exercise_id: null, plan_day_id: 'day-1', exercise_id: 'curl', set_index: 0 }),
      log({ adhoc: true, plan_exercise_id: null, plan_day_id: 'day-1', exercise_id: 'curl', set_index: 1 }),
      log({ adhoc: true, plan_exercise_id: null, plan_day_id: 'day-2', exercise_id: 'press' }),
      log({ adhoc: true, plan_exercise_id: null, exercise_id: 'unlinked' }),
    ])
    const onSave = vi.fn(async (weeks: Week[]) => ({ weeks, skippedRows: 0, degradedRows: 0, changedDays: 0 }))
    const onPublish = vi.fn(async () => {})
    await act(async () => root.render(<PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1" studentName="学员"
      planName="计划" planStartDate="2026-07-27" onSave={onSave} onPublish={onPublish} />))
    openBlockDay(host)
    expect(api.getStudentSetLogs).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-dow="0"] [data-student-added="curl"]')).not.toBeNull()
    openBlockDay(host, 1, 1)
    expect(host.querySelector('[data-dow="1"] [data-student-added="press"]')).not.toBeNull()
    expect(host.querySelector('[data-dow="1"] [data-student-added="curl"]')).toBeNull()
    expect(host.querySelector('[data-student-added="unlinked"]')).toBeNull()
    const publish = [...host.querySelectorAll('button')].find((button) => button.textContent === '发布给学员')!
    await act(async () => publish.click())
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onPublish).toHaveBeenCalledTimes(1)
    const savedWeeks = onSave.mock.calls[0][0]
    expect(savedWeeks.flatMap((w) => w.days.flatMap((d) => d.rows.map((r) => r.exerciseId)))).toEqual(['squat', 'squat'])
    expect(JSON.stringify(savedWeeks)).not.toContain('curl')
    expect(JSON.stringify(savedWeeks)).not.toContain('press')
  })


  it('keeps old-backend rendering unchanged and shows catalog names in completed read-only plans', async () => {
    const source = week()
    source.days[0].serverDayId = 'day-1'
    const index = new ExerciseIndex([{
      id: 'curl', name: '哑铃弯举', name_en: 'Dumbbell curl', exercise_type: 'accessory', main_lift_family: null,
      is_competition_lift: false, muscle_groups: ['biceps'], equipment: ['dumbbell'], movement_pattern: ['other'],
      competition_stance: null, created_by_coach_id: null, created_at: '',
    }])
    const render = () => root.render(<PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1" studentName="学员"
      planName="历史" planStartDate="2026-07-27" planStatus="completed" exerciseIndex={index} />)
    api.getStudentSetLogs.mockResolvedValue([log({}), log({ adhoc: true, plan_exercise_id: null, exercise_id: 'curl' })])
    await act(async () => render())
    openBlockDay(host)
    expect(host.querySelector('[data-student-added]')).toBeNull()
    expect(host.textContent).not.toContain('学员自加')
    expect(host.querySelectorAll('[data-actuals="combined"] .actual-chip')).toHaveLength(1)
    await act(async () => root.unmount())
    root = createRoot(host)
    api.getStudentSetLogs.mockResolvedValue([log({ adhoc: true, plan_exercise_id: null, plan_day_id: 'day-1', exercise_id: 'curl' })])
    await act(async () => render())
    openBlockDay(host)
    expect(host.querySelector('[data-student-added="curl"] [data-c="name"]')?.textContent).toBe('哑铃弯举学员自加')
    expect(host.querySelector('[data-student-added="curl"] input')).toBeNull()
  })


  it("includes today's logs by requesting tomorrow as the exclusive upper bound", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 7, 22, 12))
    const source = week()
    source.days[0].serverDayId = 'day-1'
    const todaysLogs = [
      log({ logged_date: '2026-08-22' }),
      log({ set_index: 3, logged_date: '2026-08-22' }),
      log({ adhoc: true, plan_exercise_id: null, plan_day_id: 'day-1', exercise_id: 'curl', logged_date: '2026-08-22' }),
    ]
    api.getStudentSetLogs.mockImplementation(async (_studentId: string, from: string, to: string) => (
      todaysLogs.filter((entry) => entry.logged_date >= from && entry.logged_date < to)
    ))

    await act(async () => root.render(<PlanEditor initialWeeks={[source]} weeksCount={1} studentId="student-1" studentName="学员"
      planName="计划" planStartDate="2026-07-27" />))
    openBlockDay(host)
    expect(api.getStudentSetLogs).toHaveBeenCalledWith('student-1', '2026-07-27', '2026-08-23')
    expect(host.querySelectorAll('[data-rowid="squat-row"] [data-actuals="combined"] .actual-chip')).toHaveLength(2)
    expect(host.querySelector('[data-rowid="squat-row"] .set-numbers')?.textContent).toContain('+1')
    expect(host.querySelector('[data-student-added="curl"]')).not.toBeNull()
  })

})
