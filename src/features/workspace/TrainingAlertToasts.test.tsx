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
  const root = createRoot(document.createElement('div'))
  onTestFinished(() => { act(() => root.unmount()); vi.useRealTimers() })
  const actions = { onView: vi.fn(), onPlanNext: vi.fn(), onDismiss: vi.fn(), onCollapse: vi.fn() }
  const render = (next: TrainingAlertCard[]) => act(() => root.render(<TrainingAlertToasts cards={next}
    studentName={id => id} exerciseName={() => '深蹲'} {...actions} />))
  render(cards)
  const stack = document.querySelector<HTMLElement>('.training-alert-stack')!
  return { stack, render, ...actions }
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

it.each(['Escape', 'outside'])('expands only from the card, stays open until %s', close => {
  const { stack, onCollapse, onView, onPlanNext, onDismiss } = show(batch)
  expect(stack.querySelectorAll('article')).toHaveLength(1)
  expect(stack.textContent).toContain('周二 深蹲 第 3 组 RPE 9.5（计划 8）')
  expect(stack.textContent).toContain('等 3 组')
  const click = (label: string) => act(() => [...stack.querySelectorAll('button')].find(b => b.textContent === label)!.click())
  click('查看')
  click('×')
  expect(onView).toHaveBeenCalledWith(red)
  expect(onDismiss).toHaveBeenCalledWith(red)
  expect(stack.querySelectorAll('article')).toHaveLength(1)
  act(() => stack.querySelector('article')!.click())
  expect(stack.querySelectorAll('article')).toHaveLength(3)
  click('去排下周')
  expect(onPlanNext).toHaveBeenCalledWith(orange)
  advance(10000)
  expect(onCollapse).not.toHaveBeenCalled()
  act(() => {
    if (close === 'Escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: close, bubbles: true }))
    else document.body.click()
  })
  expect(onCollapse).toHaveBeenCalledOnce()
})
