import { installLocalStorageMock } from '../../test/localStorageMock'
import { act, useState, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { it, expect, vi, afterEach, beforeEach } from 'vitest'
import { OverviewWall } from './OverviewWall'
import { OverviewInvite } from './OverviewInvite'
import { BatchContext, type BatchSession } from '../plan-editor/import/batch/session'
import * as coach from '../../api/coach'
import type { CoachStudent, CoachBindRequest, PlanResponse, StudentOnboardingProfile } from '../../api/types'
import { addServiceMonths, localDate } from './serviceTerm'
import { w } from '../../i18n/strings-wall'
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let host: HTMLElement, root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})
const today = localDate()
const makeStudent = (id: string): CoachStudent => ({ id, display_name: id, status: 'active', evaluation: null })
const request = {
  id: 'r',
  student_id: 'D',
  display_name: 'D',
  submitted_at: new Date().toISOString(),
  onboarding: {},
} as CoachBindRequest
const invitation = vi.fn(async () => ({ code: null, email: null, name: 'Coach' })) as ComponentProps<
  typeof OverviewWall
>['invitation']
const guard = vi.fn(async () => true)
const newPlan = vi.fn(), openPlan = vi.fn()
function Harness({ count = 3, incoming = [request], plans = {}, data, retry }: { data?: ComponentProps<typeof OverviewWall>['data']; retry?: (id: string) => void; count?: number; incoming?: CoachBindRequest[]; plans?: Record<string, PlanResponse[]> }) {
  const [students, setStudents] = useState<CoachStudent[]>([
    ...['A', 'B', 'C','E','F'].slice(0, count).map(makeStudent),
    { ...makeStudent('Z'), bond_status: 'ended', ended_at: today },
  ])
  const [requests, setRequests] = useState(incoming),
    [accepted, setAccepted] = useState('')
  const profile = { is_competing: true, competition_date: addServiceMonths(today, 1) } as StudentOnboardingProfile
  return (
    <OverviewWall
      students={students.map((s) =>
        s.id === 'A' && s.service_until === undefined ? { ...s, service_until: today } : s,
      )}
      onReadProfile={retry}
      data={data ?? { A: { profile: { ...profile, competition_date: today } }, B: { profile }, C: { profile } }}
      plans={{ ...Object.fromEntries(students.map((s) => [s.id, []])), ...plans }}
      acceptedId={accepted}
      invitation={invitation}
      requests={{
        requests,
        onRequestsChanged: setRequests,
        onAccepted: (r) => {
          setStudents((v) => [...v, makeStudent(r.student_id)])
          setAccepted(r.student_id)
        },
      }}
      beforeUnbind={guard}
      onChanged={(patch) => setStudents((v) => v.map((s) => (s.id === patch.id ? { ...s, ...patch } : s)))}
      open={vi.fn()}
      newPlan={newPlan}
      openPlan={openPlan}
      exerciseName={(v) => v}
    />
  )
}
const click = async (el: Element | null) => {
  expect(el).toBeTruthy()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}
const btn = (label: string, parent: Element = host) =>
  [...parent.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const ids = () => [...host.querySelectorAll<HTMLElement>('.card[data-wall-id]')].map((n) => n.dataset.wallId)
it.each([2, 3])(
  'accepts from the correct stage, promotes the new card and opens its service form (%i)',
  async (count) => {
    vi.spyOn(coach, 'getRosterStats').mockRejectedValue(Error('404'))
    vi.spyOn(coach, 'acceptBindRequest').mockResolvedValue({})
    await act(async () => root.render(<Harness count={count} />))
    expect(!!host.querySelector('.overview-top')).toBe(count === 2)
    expect(!!host.querySelector('.fbar')).toBe(count === 3)
    await click(btn('接受'))
    expect(coach.acceptBindRequest).toHaveBeenCalledWith('r', undefined, 'D')
    expect(ids()[0]).toBe('D')
    expect(host.querySelector('[data-wall-id="D"] input[type=date]')).not.toBeNull()
    expect(host.querySelector('.big')?.textContent).toContain(String(count + 1))
    expect(host.querySelector('.bars')).toBeNull()
  },
)
it('filters by expiry and shared meet, locates ended students, saves alias and term, and guards unbinding', async () => {
  vi.spyOn(coach, 'getRosterStats').mockResolvedValue({ months: [] })
  const alias = vi.spyOn(coach, 'setCoachStudentAlias').mockResolvedValue({} as never)
  const term = vi.spyOn(coach, 'setStudentServiceTerm').mockResolvedValue({ service_until: today })
  const unbind = vi.spyOn(coach, 'unbindCoachStudent').mockResolvedValue({} as never)
  await act(async () => root.render(<Harness />))
  await click(host.querySelector('.facts button:last-child'))
  expect(ids()).toEqual(['A'])
  expect(host.querySelector('.reqcard')).toBeNull()
  const badge = host.querySelector('button[title="B、C"] .dot')
  expect(badge?.textContent).toBe('2')
  expect(badge?.getAttribute('aria-hidden')).toBe('true')
  expect(host.querySelector('button[title="A"] .dot')?.textContent).toBe('')
  await click(host.querySelector('.mt.multi'))
  expect(ids()).toEqual(['B', 'C'])
  await click(host.querySelector('.fchip button'))
  const input = host.querySelector<HTMLInputElement>('.fbox input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Z')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  expect(host.querySelector('[data-wall-id=Z]')).not.toBeNull()
  const card = host.querySelector('[data-wall-id=A]')!
  await click(card.querySelector('.more'))
  await click(btn('修改学员备注', card))
  await click(btn('保存', card))
  expect(alias).toHaveBeenCalledWith('A', null)
  await click(card.querySelector('.more'))
  await click(btn(w('editTerm'), card))
  await click(btn('保存', card))
  expect(term).toHaveBeenCalledWith('A', today)
  await click(card.querySelector('.more'))
  await click(btn('解绑', card))
  guard.mockResolvedValueOnce(false)
  await click(btn('确认解绑', card))
  expect(unbind).not.toHaveBeenCalled()
  await click(btn('确认解绑', card))
  expect(unbind).toHaveBeenCalledWith('A')
  expect(host.querySelector('.overview-top')).not.toBeNull()
  expect(host.querySelector('.erow[data-wall-id=A]')).not.toBeNull()
})

it('renders six server values and closes the invitation by button, Escape and backdrop', async () => {
  const history = Array.from({ length: 6 }, (_, i) => ({
    month: '2026-' + String(i + 7).padStart(2, '0'),
    active_at_end: i + 11,
    added: i,
    ended: 0,
  }))
  vi.spyOn(coach, 'getRosterStats').mockResolvedValue({ months: history })
  await act(async () => root.render(<Harness />))
  expect(coach.getRosterStats).toHaveBeenCalledWith(6)
  expect([...host.querySelectorAll('svg text')].map((n) => n.textContent)).toEqual(
    history.map((m) => String(m.active_at_end)),
  )
  await act(async () =>
    host.querySelector('.hz div:last-child')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })),
  )
  expect(host.querySelector('.tip')?.textContent).toContain('本月')
  for (const way of ['button', 'Escape', 'backdrop']) {
    await click(host.querySelector('.fbar > button'))
    expect(host.querySelector('[role=dialog]')?.textContent).toContain(w('step'))
    if (way === 'button') await click(host.querySelector('.wall-invite .x'))
    else
      await act(async () =>
        way === 'Escape'
          ? document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
          : host.querySelector('.dim')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })),
      )
    expect(host.querySelector('.wall-invite')).toBeNull()
  }
})

import { WallCard } from './WallCard'
import { priority } from './overviewWallModel'
import type { PlanWithChildren, StudentSetLog } from '../../api/types'
it('opens a shifted day, retries its logs and marks effort at the threshold', async () => {
  const date = '2026-12-11'
  const plan = {
    id: 'p',
    name: 'Block',
    published_at: new Date('2026-12-04T00:30:00').toISOString(),
    start_date: '2026-12-07',
    end_date: date,
    plan_weeks: 1,
    status: 'published',
    days: [
      {
        id: 'day',
        week_number: 1,
        day_of_week: 1,
        completed_at: date,
        shifted_to_date: date,
        exercises: [
          {
            id: 'ex',
            exercise_id: 'squat',
            is_main_lift: true,
            sets: [
              { set_number: 1, intensity_mode: 'rpe', target_value: '8', target_reps: 3, set_type: 'normal' },
            ],
          },
        ],
      },
    ],
  } as unknown as PlanWithChildren
  const get = vi
    .spyOn(coach, 'getStudentSetLogs')
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce([
      { plan_exercise_id: 'ex', set_index: 0, rpe: '9', completed: true },
    ] as StudentSetLog[])
  const open = vi.fn()
  await act(async () =>
    root.render(
      <WallCard
        student={makeStudent('A')}
        status={priority([plan], null, date)}
        today={date}
        accepted={false}
        plan={plan}
        onChanged={vi.fn()}
        beforeUnbind={guard}
        open={open}
        newPlan={vi.fn()}
        exerciseName={() => 'Squat'}
      />,
    ),
  )
  expect(get).not.toHaveBeenCalled()
  expect(host.querySelector('.day.done')).toBeNull()
  await click(host.querySelector('.more'))
  expect(host.querySelector('.detail')).toBeNull()
  await click(host.querySelector('.more'))
  await click(host.querySelector('.name'))
  await click(host.querySelector('.day.done'))
  expect(get).toHaveBeenCalledWith('A', '2026-12-03', '2026-12-12')
  await click(btn('重试'))
  const pop = host.querySelector('.nc')!
  expect(pop.textContent).toContain('第 1 周第 1 练')
  expect(pop.textContent).toContain('Squat')
  expect(pop.textContent).toContain('1×3 @8')
  expect(pop.querySelector('.l2 span')?.getAttribute('style')).toContain('var(--bad)')
  await click(btn(w('open'), pop))
  expect(open).toHaveBeenCalledWith('A', 'day')
})

const squatDay = (day_of_week: number, completed_at: string | null, id: string) => ({
  id: `day-${day_of_week}`, week_number: 1, day_of_week, completed_at,
  exercises: [{
    id, exercise_id: 'squat', is_main_lift: true,
    sets: [1, 2, 3].map(set_number => ({
      set_number, intensity_mode: 'rpe', target_value: '8', target_reps: 3, set_type: 'normal',
    })),
  }],
})
const squatLog = (plan_exercise_id: string, logged_date: string, set_index: number, rpe: string) => ({
  plan_exercise_id, logged_date, set_index, rpe, exercise_id: 'squat', completed: true,
  logged_at: logged_date + 'T12:00:00Z',
} as StudentSetLog)

it('070 leaves approved skips out of both WallCard counts without renumbering later days', async () => {
  const date = '2026-12-10'
  const plan = {
    name: 'Block', start_date: '2026-12-07', end_date: '2026-12-13', plan_weeks: 1, status: 'published',
    days: [
      { ...squatDay(1, null, 'mon'), skip: { status: 'approved' } },
      squatDay(3, '2026-12-09', 'wed'),
    ],
  } as PlanWithChildren
  vi.spyOn(coach, 'getStudentSetLogs').mockResolvedValue([])
  await act(async () => root.render(
    <WallCard student={makeStudent('A')} today={date} plan={plan} status={priority([plan], null, date)}
      accepted={false} onChanged={vi.fn()} beforeUnbind={guard} open={vi.fn()} newPlan={vi.fn()} exerciseName={id => id} />,
  ))
  expect(host.querySelector('.mini-body .ch small')?.textContent).toBe('1/1')
  expect([...host.querySelectorAll('.dots i')].map(dot => dot.className)).toEqual(['done'])
  await click(host.querySelector('.name'))
  expect(host.querySelector('.week-symbols')?.textContent).toContain(w('trained', 1, 1))
  expect(host.querySelector('.week-symbols .day')?.matches('.rest:disabled')).toBe(true)
  await click(host.querySelector('.day.done'))
  expect(host.querySelector('.nc')?.textContent).toContain('第 1 周第 2 练')
})

async function openWednesday(plan: PlanWithChildren, today: string, logs: StudentSetLog[]) {
  vi.spyOn(coach, 'getStudentSetLogs').mockImplementation(async (_, from, to) =>
    logs.filter(row => row.logged_date >= from && row.logged_date < to),
  )
  await act(async () => root.render(
    <WallCard student={makeStudent('A')} today={today} plan={plan} status={priority([plan], null, today)}
      accepted={false} onChanged={vi.fn()} beforeUnbind={guard} open={vi.fn()} newPlan={vi.fn()} exerciseName={id => id} />,
  ))
  await click(host.querySelector('.name'))
  await click(host.querySelectorAll('.week-symbols .day')[2])
  return [...host.querySelectorAll('.nc .l2')].map(row => row.textContent?.replace(/\s+/g, ' '))
}

it.each([false, true])('excludes cancelled sets from unfinished wall details (another set completed: %s)', async completed => {
  const wednesday = '2026-12-09'
  const plan = {
    name: 'Block', start_date: '2026-12-07', end_date: '2026-12-13', plan_weeks: 1, status: 'published',
    days: [squatDay(3, null, 'wed-squat')],
  } as PlanWithChildren
  const actuals = await openWednesday(plan, '2026-12-10', [
    { ...squatLog('wed-squat', wednesday, 0, '10'), completed: false, failed: false },
    ...(completed ? [squatLog('wed-squat', wednesday, 1, '7')] : []),
  ])
  expect(actuals).toEqual(completed ? ['✓ 1/3 组 · RPE 7'] : [])
  expect(host.querySelector('.nc small')?.textContent).toBe(completed ? undefined : w('miss'))
})

it('shows Wednesday’s sets already completed on Tuesday when opening the future day', async () => {
  const tuesday = '2026-12-08'
  const plan = {
    name: 'Block', start_date: '2026-12-10', end_date: '2026-12-16', plan_weeks: 1, status: 'published',
    published_at: null,
    days: [{ ...squatDay(1, tuesday, 'wed-squat'), shifted_to_date: '2026-12-09' }],
  } as PlanWithChildren
  const actuals = await openWednesday(plan, tuesday, [
    squatLog('wed-squat', tuesday, 0, '6'),
    squatLog('wed-squat', tuesday, 1, '7'),
    squatLog('wed-squat', tuesday, 2, '7'),
  ])
  expect(actuals).toEqual(['✓ 3/3 组 · RPE 6–7'])
  expect(coach.getStudentSetLogs).toHaveBeenCalledWith('A', tuesday, '2026-12-10')
})

it('shows Wednesday’s three sets including the one finished on Saturday, without Saturday’s own squat', async () => {
  const wednesday = '2026-12-09', saturday = '2026-12-12'
  const plan = {
    name: 'Block', start_date: '2026-12-07', end_date: '2026-12-13', plan_weeks: 1, status: 'published',
    days: [squatDay(3, wednesday, 'wed-squat'), squatDay(6, saturday, 'sat-squat')],
  } as PlanWithChildren
  const actuals = await openWednesday(plan, saturday, [
    squatLog('wed-squat', wednesday, 0, '7'),
    squatLog('wed-squat', wednesday, 1, '7'),
    squatLog('wed-squat', saturday, 2, '8'),
    squatLog('sat-squat', saturday, 0, '10'),
  ])
  expect(actuals).toEqual(['✓ 3/3 组 · RPE 7–8'])
  expect(coach.getStudentSetLogs).toHaveBeenCalledWith('A', '2026-12-06', '2026-12-13')
})

it('persists category order across remounts', async () => {
  installLocalStorageMock()
  await act(async () => root.render(<Harness />))
  const categories = () => [...host.querySelectorAll<HTMLElement>('[data-category]')]
  const [first, second] = categories()
  await act(async () => {
    second.dispatchEvent(new Event('dragstart', { bubbles: true }))
    first.dispatchEvent(new Event('drop', { bubbles: true }))
  })
  expect(categories()[0].dataset.category).toBe(second.dataset.category)
  expect(JSON.parse(localStorage.getItem('meetpr:overview-todo-order')!)[0]).toBe(second.dataset.category)
  await act(async () => root.render(null))
  await act(async () => root.render(<Harness />))
  expect(categories()[0].dataset.category).toBe(second.dataset.category)
  localStorage.removeItem('meetpr:overview-todo-order')
})

it('opens one detail at the card position and closes it on a repeat click, Escape or outside click', async () => {
  await act(async () => root.render(<Harness />))
  const [first, second] = host.querySelectorAll('.card.mini')
  await click(first)
  expect(first.querySelector('.detail')).toBeTruthy()
  await click(second)
  expect(host.querySelectorAll('.detail')).toHaveLength(1)
  await click(second.querySelector('.detail .av'))
  expect(host.querySelector('.detail')).toBeNull()
  await click(second)
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(host.querySelector('.detail')).toBeNull()
  await click(first)
  await act(async () => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
  expect(host.querySelector('.detail')).toBeNull()
})

it('keeps the athlete, cycle position and controls separate from the ellipsized plan name in both headers', async () => {
  const plan = {
    name: '全国赛备赛 · 12 周周期', group: { id: 'g', name: '备赛', position: 2, size: 3 },
    start_date: today, plan_weeks: 12, days: [],
  } as unknown as PlanWithChildren
  await act(async () => root.render(
    <WallCard student={makeStudent('唐晓明')} today={today} plan={plan} status={priority([], null, today)}
      accepted={false} onChanged={vi.fn()} beforeUnbind={guard} open={vi.fn()} newPlan={vi.fn()} exerciseName={id => id} />,
  ))
  for (const mode of ['.mini-body', '.detail']) {
    const header = host.querySelector(mode + ' .ch')!
    expect(header.querySelector('.who .name')?.textContent).toBe('唐晓明')
    if (mode === '.mini-body') {
      expect(header.querySelector('.btag')).toBeNull()
      expect(header.querySelector('small')?.textContent).toBe('0/0')
      expect(header.querySelector('.more')).toBeTruthy()
      await click(header.querySelector('.name'))
      continue
    }
    expect(header.querySelector('.btag')?.getAttribute('title')).toBe(plan.name)
    expect(header.querySelector('.btag > .cycle-name')?.textContent).toBe(plan.name)
    expect(header.querySelector('.btag > em')?.textContent).toBe('2/3')
    expect(header.querySelector('.x')).toBeTruthy()
  }
})

it('limits category previews and searches the full drawer, restoring focus on Escape', async () => {
  await act(async () => root.render(<Harness count={5} />))
  const card = host.querySelector('[data-category=schedule]')!
  expect(card.querySelectorAll('.trow')).toHaveLength(3)
  const trigger = btn('查看全部 5 →', card)!
  expect(btn('查看全部 1 →')).toBeNull()
  await click(trigger)
  const drawer = host.querySelector('[role=dialog]')!
  expect(drawer.querySelectorAll('.trow')).toHaveLength(5)
  const input = drawer.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'E')
    input.dispatchEvent(new Event('input',{bubbles:true}))
  })
  expect([...drawer.querySelectorAll('.tn')].map(n => n.textContent)).toEqual(['E'])
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})))
  expect(host.querySelector('[role=dialog]')).toBeNull()
  expect(document.activeElement).toBe(trigger)
  expect([...host.querySelectorAll('.weekly-group h4 b')].reduce((n,b)=>n+Number(b.textContent),0)).toBe(5)
  await click(host.querySelector('.more'))
  expect(host.querySelector('.menu')).toBeTruthy()
  expect(host.querySelector('.detail')).toBeNull()
})

it('opens an unpublished draft instead of offering another block', async () => {
  newPlan.mockClear(); openPlan.mockClear()
  const draft = { id: 'draft', status: 'draft', start_date: today, end_date: addServiceMonths(today, 1) } as PlanResponse
  await act(async () => root.render(<Harness plans={{ A: [draft] }} />))
  const rows = [...host.querySelectorAll('[data-category=schedule] .trow')]
  const row = (name: string) => rows.find(r => r.querySelector('.tn')?.textContent?.trim() === name)!
  expect(row('A').querySelector('small')?.textContent).toBe('草稿没发布')
  await click(row('A').querySelector('.btn'))
  expect(openPlan.mock.calls).toEqual([['A', 'draft']])
  expect(newPlan).not.toHaveBeenCalled()
  await click(row('B').querySelector('.btn'))
  expect(newPlan.mock.calls).toEqual([['B', undefined]])
  expect(openPlan).toHaveBeenCalledOnce()
})

it('updates the missing-term drawer and preview after saving a term', async () => {
  const until = addServiceMonths(today, 1)
  vi.spyOn(coach, 'setStudentServiceTerm').mockResolvedValue({ service_until: until })
  await act(async () => root.render(<Harness count={5} />))
  const card = host.querySelector('[data-category=missing]')!
  await click(btn('查看全部 4 →', card))
  const drawer = host.querySelector('.todo-drawer')!
  const first = drawer.querySelector('.tn')!.textContent
  await click(drawer.querySelector('.primary'))
  await click(host.querySelector('.pop .service-term-shortcuts button'))
  await click(btn('保存', host.querySelector('.pop')!))
  expect(drawer.querySelector('header small')?.textContent).toBe('3 条')
  for (const list of [card, drawer]) {
    expect(list.querySelectorAll('.trow')).toHaveLength(3)
    expect([...list.querySelectorAll('.tn')].map(n => n.textContent)).not.toContain(first)
  }
  expect(card.querySelector('footer')).toBeNull()
})

it('preserves other pending requests when rejecting a filtered drawer row', async () => {
  const incoming = ['王一','王二','王三','王四','王五'].map(name => ({
    ...request, id: name, student_id: name, display_name: name,
  }))
  vi.spyOn(coach,'rejectBindRequest').mockResolvedValue({} as never)
  await act(async () => root.render(<Harness incoming={incoming} />))
  const card = host.querySelector('[data-category=request]')!
  expect(card.querySelectorAll('.reqcard')).toHaveLength(3)
  await click(btn('查看全部 5 →',card))
  const drawer = host.querySelector('.todo-drawer')!
  const input = drawer.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'王四')
    input.dispatchEvent(new Event('input',{bubbles:true}))
  })
  await click(btn('拒绝',drawer))
  await click(drawer.querySelector('dialog button[type=submit]'))
  expect(coach.rejectBindRequest).toHaveBeenCalledWith('王四')
  expect(drawer.textContent).toContain('没有匹配的学员')
  expect(card.textContent).toContain('查看全部 4 →')
})

it('uses the measured chart width for the viewBox and month centers after resizing', async () => {
  let resizeChart: ((width: number) => void) | undefined
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: (entries: unknown[]) => void) {}
    observe(target: Element) {
      if (target.matches('.bars')) resizeChart = width => this.callback([{target, contentRect: {width}}])
    }
    disconnect() {}
  })
  try {
    vi.spyOn(coach, 'getRosterStats').mockResolvedValue({ months: [
      {month:'2026-11',active_at_end:3,added:1,ended:0},
      {month:'2026-12',active_at_end:4,added:1,ended:0},
    ] })
    await act(async () => root.render(<Harness />))
    for (const width of [320, 520]) {
      await act(async () => resizeChart?.(width))
      const svg = host.querySelector('.bars svg')!
      expect(svg.getAttribute('viewBox')).toBe(`0 0 ${width} 112`)
      expect(svg.querySelector('circle')?.getAttribute('cx')).toBe(String(width / 4))
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

const imports = {
  launch: vi.fn(), go: vi.fn(), unfinished: [], unbound: [],
  groups: [{ rows: [{ item: { id: 'item' } }] }],
} as unknown as BatchSession

it.each([0, 1, 2, 3])('places the import strip below onboarding until the full overview appears (%i)', async count => {
  await act(async () => root.render(<BatchContext.Provider value={imports}><Harness count={count} /></BatchContext.Provider>))
  const button = btn('↑ 导入计划')!
  expect(button).toBeTruthy()
  expect(host.querySelector('h2 .bi-btn')).toBeNull()
  if (count < 3) {
    const strip = host.querySelector('.overview-top + .batch-strip')!
    expect(strip.contains(button)).toBe(true)
    expect(strip.textContent).toContain('已导入 1 个学员的计划')
    expect(btn('看计划', strip)).toBeTruthy()
  } else {
    expect(host.querySelector('.batch-strip')).toBeNull()
    expect(button.previousElementSibling?.textContent).toContain('邀请学员')
  }
})

it.each([null, 'TESTCODE'])('keeps preview import in the action row with invitation code %s', async code => {
  await act(async () => root.render(<BatchContext.Provider value={imports}>
    <OverviewInvite preview loadInvitation={async () => ({ code, name: null, email: null })} />
  </BatchContext.Provider>))
  const button = btn('↑ 导入计划')!
  expect(button.closest('.overview-invitation-actions')).toBeTruthy()
  if (code) expect(button.previousElementSibling?.textContent).toContain('复制邀请消息')
  else expect(button.parentElement?.previousElementSibling?.tagName).toBe('P')
})

it('071 keeps legacy category order and displays only the expanded card’s cached, noninteractive weights', async () => {
  installLocalStorageMock()
  localStorage.setItem('meetpr:overview-todo-order', JSON.stringify(['missing','result','term','request','schedule']))
  const profile = { squat_1rm_kg: '262.25', bench_1rm_kg: null, deadlift_1rm_kg: '302.50' } as StudentOnboardingProfile
  await act(async () => root.render(<Harness data={{ A: { profile }, B: { profile: null } }} />))
  expect([...host.querySelectorAll<HTMLElement>('[data-category]')].map(c => c.dataset.category)).toEqual(['missing','term','request','schedule'])
  expect(host.textContent).not.toContain('训练 1RM')
  await click(host.querySelector('[data-wall-id=A]'))
  const row = host.querySelector('.detail .rmrow')!
  expect(row.textContent).toBe('训练 1RM262.25深蹲—卧推302.5硬拉')
  expect(row.nextElementSibling?.matches('footer.cf')).toBe(true)
  expect(row.querySelector('button,input,a,[tabindex],[role=button]')).toBeNull()
  await click(row.querySelector('b'))
  expect(row.isConnected).toBe(true)
  await click(host.querySelector('[data-wall-id=B]'))
  expect(host.querySelector('.rmrow')?.textContent).toBe('训练 1RM—深蹲—卧推—硬拉')
})

it('071 separates loading from failure and retries only this profile', async () => {
  const retry = vi.fn()
  await act(async () => root.render(<Harness data={{}} retry={retry} />))
  await click(host.querySelector('[data-wall-id=A]'))
  expect(host.querySelectorAll('.rmrow .sk')).toHaveLength(3)
  await act(async () => root.render(<Harness data={{ A: { profileError: true } }} retry={retry} />))
  expect(host.querySelector('.rmrow')?.textContent).toContain('没读到')
  await click(btn('重试', host.querySelector('.rmrow')!))
  expect(retry).toHaveBeenCalledWith('A')
  await act(async () => root.render(<Harness data={{ A: { profile: null } }} retry={retry} />))
  expect(host.querySelector('.rmrow')?.textContent).toContain('—深蹲')
})

// The remaining three design states (adoption, loading, failure) need transitions.
it.each([
  ['陈屿', '2027-01-31', '全国赛备赛', '185', '120', '220', '全国赛备赛'],
  ['许诺', '2027-01-03', '力量积累', '160', '105', '190', '计划还剩 4 天'],
  ['林可', '2026-12-28', '力量积累', '125', '75', '150', '计划已结束 2 天'],
  ['苏晴', '', '', '95', '52.5', '115', '还没排计划'],
  ['顾晨', '2027-01-31', '基础期', null, null, null, '基础期'],
  ['唐蔚', '2027-01-31', '基础期', '82.5', null, '105', '基础期'],
  ['沈一舟', '2027-01-31', '减量周', '210', '140', '250', '距比赛 10 天'],
  ['周正', '2027-01-31', '力量积累', '172.5', '112.5', '205', '服务已过期 24 天'],
  ['欧阳慕容', '2027-01-31', '全国锦标赛冲刺专项强化期', '262.25', '182.75', '302.25', '全国锦标赛冲刺专项强化期'],
] as const)('071 keeps the read-only row alongside the existing details for %s', async (name, end, title, squat, bench, deadlift, detail) => {
  const date = '2026-12-30'
  const term = name === '周正' ? '2026-12-06' : title ? '2027-01-31' : null
  const plan = title ? { name: title, status: 'published', start_date: '2026-11-23', end_date: end,
    plan_weeks: 8, days: [] } as unknown as PlanWithChildren : null
  const profile = { squat_1rm_kg: squat, bench_1rm_kg: bench, deadlift_1rm_kg: deadlift } as StudentOnboardingProfile
  await act(async () => root.render(
    <WallCard student={{ ...makeStudent(name), service_until: term }} today={date} plan={plan}
      status={priority(plan ? [plan] : [], term, date)} profile={profile} meet={name === '沈一舟' ? '2027-01-09' : null}
      accepted={false} onChanged={vi.fn()} beforeUnbind={guard} open={vi.fn()} newPlan={vi.fn()} exerciseName={id => id} />,
  ))
  await click(host.querySelector('.mini-body'))
  expect(host.querySelector('.detail')?.textContent).toContain(detail)
  expect([...host.querySelectorAll('.rmrow b')].map(b => b.textContent)).toEqual([squat ?? '—', bench ?? '—', deadlift ?? '—'])
  expect(host.querySelectorAll('.rmrow + footer .term')).toHaveLength(1)
})
