import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { Entitlement } from '../../api/vip'
import { installLocalStorageMock } from '../../test/localStorageMock'
import { VipContext } from '../vip/context'
import type { TrainingAlertCard } from './trainingAlertsModel'
import { TrainingAlertToasts } from './TrainingAlertToasts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const row = { type: 'rpe_over', date: '2026-12-08', plan_day_id: 'd', plan_exercise_id: 'r', exercise_id: 'ex', set_index: 2, actual_rpe: '9.5', target_rpe: '8' } as const
const red: TrainingAlertCard = { alertKey: 'a', studentId: 'a', title: 'RPE 超了 3 组', at: row.date, kind: 'rpe_over', items: [row, row, row] }
const orange: TrainingAlertCard = { alertKey: 'ending:p:0', studentId: 'b', kind: 'plan_ending', title: '计划今天结束', at: row.date, endDate: row.date, dismissKey: 'p:0' }
const batch = [red, orange, { ...red, alertKey: 'c', studentId: 'c' }]
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

function show(cards: TrainingAlertCard[]) {
  vi.useFakeTimers()
  const host = document.createElement('div')
  const root = createRoot(host)
  onTestFinished(() => { act(() => root.unmount()); vi.useRealTimers() })
  const actions = { onView: vi.fn(), onPlanNext: vi.fn(), onDismiss: vi.fn(), onCollapse: vi.fn(), onClear: vi.fn() }
  const render = (next: TrainingAlertCard[]) => act(() => root.render(<TrainingAlertToasts coachId="coach" cards={next} batch={next.map(card => card.alertKey)}
    studentName={id => id} exerciseName={() => '深蹲'} {...actions} />))
  render(cards)
  const stack = document.querySelector<HTMLElement>('.training-alert-stack')!
  return { stack, bell: host.querySelector('button')!, render, ...actions }
}

const expiry: Entitlement = {
  billingEnforced: true, status: 'vip', tier: 'growth', until: '2026-12-26', daysLeft: 3,
  boundStudents: 11, studentLimit: 25, graceUntil: null, trialImports: null, lastTier: 'growth',
  lastDates: { vipUntil: '2026-12-26', trialUntil: null, legacyFreeUntil: null },
}

function reminderBell(storage = installLocalStorageMock()) {
  vi.useFakeTimers()
  const host = document.createElement('div')
  const root = createRoot(host)
  onTestFinished(() => { act(() => root.unmount()); vi.useRealTimers() })
  const open = vi.fn()
  const actions = { onView: vi.fn(), onPlanNext: vi.fn(), onDismiss: vi.fn(), onCollapse: vi.fn(), onClear: vi.fn() }
  const render = (patch: Partial<Entitlement> = {}, cards: TrainingAlertCard[] = [], coachId = 'coach') => {
    const state = { ...expiry, ...patch }
    act(() => root.render(
      <StrictMode><VipContext.Provider value={{ state, enforced: state.billingEnforced, open, refresh: vi.fn(), paidVersion: 0, overviewVersion: 0 }}>
        <TrainingAlertToasts coachId={coachId} cards={cards} batch={cards.map(card => card.alertKey)}
          studentName={() => '林可'} exerciseName={() => '深蹲'} {...actions} />
      </VipContext.Provider></StrictMode>,
    ))
  }
  const bell = () => host.querySelector('button')!
  const stack = () => document.querySelector<HTMLElement>('.training-alert-stack')
  const click = (label: string) => act(() => [...stack()!.querySelectorAll('button')].find(b => b.textContent === label)!.click())
  const unmount = () => act(() => root.render(null))
  return { render, unmount, bell, stack, click, open, storage, ...actions }
}

it.each([
  ['vip', 3, 'VIP 还剩 3 天', '续费'],
  ['vip', 1, 'VIP 还剩 1 天', '续费'],
  ['vip', 0, 'VIP 今天到期', '续费'],
  ['trial', 2, '试用还剩 2 天', '开通 VIP'],
  ['trial', 0, '试用今天到期', '开通 VIP'],
  ['legacy_free', 1, '免费期还剩 1 天', '开通 VIP'],
  ['legacy_free', 0, '免费期今天到期', '开通 VIP'],
] as const)('shows %s at %i days without student metadata and opens the tier picker', (status, daysLeft, title, action) => {
  const { render, stack, click, open } = reminderBell()
  render({ status, daysLeft })
  expect(stack()?.querySelector('strong')?.textContent).toBe(title)
  expect(stack()?.querySelector('.training-alert-avatar, time')).toBeNull()
  expect(stack()?.textContent).toContain((daysLeft ? '12 月 27 日' : '明天') + '起暂停新建、发布计划和看视频')
  click(action)
  expect(open).toHaveBeenCalledWith('pick')
})

it('puts VIP first without collapsing student arrivals when opening checkout', () => {
  const { render, stack, bell, click, onCollapse, onDismiss } = reminderBell()
  render({ daysLeft: 2, until: '2026-12-31' }, [orange])
  expect(bell().textContent).toBe('2')
  expect(bell().getAttribute('aria-label')).toBe('训练提醒 (2)')
  expect([...stack()!.querySelectorAll('strong')].map(el => el.textContent)).toEqual(['VIP 还剩 2 天', '林可'])
  expect(stack()?.textContent).toContain('1 月 1 日起暂停')
  click('续费')
  expect(onCollapse).not.toHaveBeenCalled()
  expect(onDismiss).not.toHaveBeenCalled()
  expect(stack()?.querySelector('strong')?.textContent).toBe('林可')
  expect(bell().textContent).toBe('2')
})

it('keeps a collapsed reminder in the bell across remounts without replaying it with new student alerts', () => {
  const { render, unmount, bell, stack } = reminderBell()
  render()
  advance(4000)
  act(() => stack()!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
  advance(6000)
  expect(stack()?.textContent).toContain('VIP 还剩 3 天')
  act(() => stack()!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })))
  advance(4999)
  render()
  expect(stack()).not.toBeNull()
  advance(1)
  expect(stack()).toBeNull()
  expect(bell().textContent).toBe('1')
  unmount()
  render()
  expect(stack()).toBeNull()
  expect(bell().textContent).toBe('1')
  render({}, [orange])
  expect(stack()?.textContent).not.toContain('VIP')
  expect(bell().textContent).toBe('2')
  act(() => bell().click())
  expect(stack()?.querySelector('strong')?.textContent).toBe('VIP 还剩 3 天')
})

it('dismisses only for this coach and server day, then pops again as 3 becomes 2', () => {
  const { render, unmount, bell, stack, click, onDismiss } = reminderBell()
  render()
  click('×')
  expect(onDismiss).not.toHaveBeenCalled()
  expect(stack()).toBeNull()
  unmount()
  render({}, [], 'another')
  expect(stack()?.textContent).toContain('VIP 还剩 3 天')
  unmount()
  render()
  expect(stack()).toBeNull()
  expect(bell().textContent).toBe('')
  render({ daysLeft: 2 })
  expect(stack()?.textContent).toContain('VIP 还剩 2 天')
  advance(5000)
  render({ daysLeft: 2, until: '2027-01-26' })
  expect(stack()?.textContent).toContain('1 月 27 日起暂停')
})

it('clears both types from the pinned list and remembers the VIP dismissal', () => {
  const { render, unmount, bell, click, onClear, stack } = reminderBell()
  render({}, [orange])
  act(() => bell().click())
  click('全部清除')
  expect(onClear).toHaveBeenCalledOnce()
  unmount()
  render()
  expect(stack()).toBeNull()
  expect(bell().textContent).toBe('')
})

it('honors a dismissal in another tab when returning to a previously collapsed reminder', () => {
  const first = reminderBell()
  first.render()
  advance(5000)
  const second = reminderBell(first.storage)
  second.render()
  expect(second.stack()).toBeNull()
  act(() => second.bell().click())
  second.click('×')
  second.unmount()
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(first.bell().textContent).toBe('')
})

it('does not replay a shown day when billing is switched off and back on', () => {
  const { render, stack, bell } = reminderBell()
  render()
  expect(stack()).not.toBeNull()
  render({ billingEnforced: false })
  expect(stack()).toBeNull()
  expect(bell().textContent).toBe('')
  render()
  expect(stack()).toBeNull()
  expect(bell().textContent).toBe('1')
})

it('keeps dismissal usable in memory when browser storage is blocked', () => {
  const { render, bell, stack, click, storage } = reminderBell()
  storage.getItem = storage.setItem = () => { throw new Error('blocked') }
  render()
  expect(stack()?.textContent).toContain('VIP 还剩 3 天')
  click('×')
  render()
  expect(bell().textContent).toBe('')
  expect(stack()).toBeNull()
})

it.each([
  { daysLeft: 4 }, { daysLeft: 7 }, { billingEnforced: false }, { billingEnforced: undefined }, { until: 'invalid' },
  { daysLeft: 0, status: 'expired' }, { daysLeft: 2, lastDates: { ...expiry.lastDates, legacyFreeUntil: '2027-06-26' } },
] as const)('leaves the bell empty for %j', patch => {
  const { render, stack, bell } = reminderBell()
  render(patch)
  expect(bell().textContent).toBe('')
  expect(stack()).toBeNull()
})

it('waits five seconds, restarting on new arrivals but not ordinary renders', () => {
  const { render, onCollapse } = show([red])
  advance(4000)
  render(batch)
  advance(4000)
  render([...batch])
  advance(999)
  expect(onCollapse).not.toHaveBeenCalled()
  advance(1)
  expect(onCollapse).toHaveBeenCalledOnce()
})

it('lets the editor handle Escape during automatic alerts and only collapses a pinned list', () => {
  const { bell, onCollapse } = show([red])
  const editor = vi.fn()
  document.addEventListener('keydown', editor)
  onTestFinished(() => document.removeEventListener('keydown', editor))
  const escape = () => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => document.body.dispatchEvent(event))
    return event.defaultPrevented
  }
  expect(escape()).toBe(false)
  expect(editor).toHaveBeenCalledOnce()
  expect(onCollapse).not.toHaveBeenCalled()
  act(() => bell.click())
  expect(escape()).toBe(true)
  expect(editor).toHaveBeenCalledOnce()
  expect(onCollapse).toHaveBeenCalledOnce()
})

it('pauses while hovered, then gives a full five seconds', () => {
  const { stack, onCollapse } = show([red])
  advance(4500)
  const hover = (type: string) => act(() => { stack.querySelector('article')!.dispatchEvent(new MouseEvent(type, { bubbles: true })) })
  hover('mouseover')
  advance(10000)
  hover('mouseout')
  advance(4999)
  expect(onCollapse).not.toHaveBeenCalled()
  advance(1)
  expect(onCollapse).toHaveBeenCalledOnce()
})

it('lists every arrival immediately, with individual actions and no clear-all', () => {
  const { stack, onView, onPlanNext, onDismiss } = show(batch)
  expect(stack.querySelectorAll('article')).toHaveLength(3)
  expect(stack.textContent).not.toContain('全部清除')
  expect(stack.textContent).toContain('周二 深蹲 第 3 组 RPE 9.5（计划 8）')
  expect(stack.textContent).toContain('等 3 组')
  const click = (label: string) => act(() => [...stack.querySelectorAll('button')].find(b => b.textContent === label)!.click())
  click('查看')
  click('×')
  click('去排下周')
  expect(onView).toHaveBeenCalledWith(red)
  expect(onDismiss).toHaveBeenCalledWith(red)
  expect(onPlanNext).toHaveBeenCalledWith(orange)
})

it('pins one list through arrivals, individual dismissals, clear-all and the empty state', () => {
  const { bell, render, onClear, onDismiss } = show([orange])
  const list = () => document.querySelector<HTMLElement>('.training-alert-stack')!
  act(() => bell.click())
  render(batch)
  advance(12000)
  expect(document.querySelectorAll('.training-alert-stack')).toHaveLength(1)
  expect(list().querySelectorAll('article')).toHaveLength(3)
  expect(list().querySelector('strong')?.textContent).toBe('a')
  act(() => list().querySelector<HTMLButtonElement>('.training-alert-close')!.click())
  expect(onDismiss).toHaveBeenCalledOnce()
  expect(onDismiss).toHaveBeenCalledWith(red)
  render(batch.slice(1))
  expect(bell.textContent).toBe('2')
  act(() => [...list().querySelectorAll('button')].find(b => b.textContent === '全部清除')!.click())
  expect(onClear).toHaveBeenCalledOnce()
  render([orange])
  expect(list().textContent).not.toContain('全部清除')
  act(() => list().querySelector<HTMLButtonElement>('.training-alert-close')!.click())
  render([])
  expect(list().textContent).toBe('暂无提醒')
  expect(bell.textContent).toBe('')
  act(() => bell.click())
  expect(list()).toBeNull()
  act(() => bell.click())
  expect(list().textContent).toBe('暂无提醒')
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(list()).toBeNull()
})

it.each([
  ['training', '2026-12-29', '今天训练'],
  ['training', '2026-12-27', '12/27 训练'],
  ['meet', '2026-12-27', '12/27 比赛'],
] as const)('shows a green %s card for %s with independent View and close actions', (source, source_date, label) => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 29, 19))
  const card: TrainingAlertCard = {
    kind: 'one_rm', studentId: 'a', title: '训练 1RM 更新', at: '2026-12-29T18:42:00Z', alertKey: 'onerm:pr',
    update: { id: 'pr', student_id: 'a', lift: 'squat', from_kg: '152.50', to_kg: '155.00',
      source, source_date, created_at: '2026-12-29T18:42:00Z' },
  }
  const { stack, bell, onView, onCollapse, onDismiss } = show([card, red, orange])
  expect(bell.textContent).toBe('3')
  const green = stack.querySelector('article[data-kind=one_rm]')!
  expect(green.textContent).toContain('训练 1RM 更新')
  expect(green.textContent).toContain('深蹲152.5→155' + label)
  expect(green.querySelector('b')?.textContent).toBe('155')
  const click = (text: string) => act(() => [...green.querySelectorAll('button')].find(b => b.textContent === text)!.click())
  click('查看')
  expect(onView).toHaveBeenCalledWith(card)
  expect(onCollapse).toHaveBeenCalledOnce()
  click('×')
  expect(onDismiss).toHaveBeenCalledWith(card)
})
