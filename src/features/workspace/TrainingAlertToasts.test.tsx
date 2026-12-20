import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, onTestFinished, vi } from 'vitest'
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
  const render = (next: TrainingAlertCard[]) => act(() => root.render(<TrainingAlertToasts cards={next} batch={next.map(card => card.alertKey)}
    studentName={id => id} exerciseName={() => '深蹲'} {...actions} />))
  render(cards)
  const stack = document.querySelector<HTMLElement>('.training-alert-stack')!
  return { stack, bell: host.querySelector('button')!, render, ...actions }
}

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
  expect(list().textContent).toBe('暂无训练提醒')
  expect(bell.textContent).toBe('')
  act(() => bell.click())
  expect(list()).toBeNull()
  act(() => bell.click())
  expect(list().textContent).toBe('暂无训练提醒')
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(list()).toBeNull()
})
