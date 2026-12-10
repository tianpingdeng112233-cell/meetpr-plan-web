import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { TrainingAlertCard } from './trainingAlertsModel'
import { TrainingAlertToasts } from './TrainingAlertToasts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

it('expands the stack and dispatches view, plan next week and dismiss for the clicked card', () => {
  const row = { type: 'rpe_over', date: '2026-12-08', plan_day_id: 'd', plan_exercise_id: 'r', exercise_id: 'ex', set_index: 2, actual_rpe: '9.5', target_rpe: '8' } as const
  const red: TrainingAlertCard = { studentId: 'a', title: 'RPE 超了 3 组', at: row.date, kind: 'rpe_over', items: [row, row, row] }
  const orange: TrainingAlertCard = { studentId: 'b', kind: 'plan_ending', title: '计划今天结束', at: row.date, endDate: row.date, dismissKey: 'p:0' }
  const onView = vi.fn(), onPlanNext = vi.fn(), onDismiss = vi.fn()
  const root = createRoot(document.createElement('div'))
  try {
    act(() => root.render(<TrainingAlertToasts cards={[red, orange, {...red, studentId: 'c'}, {...red, studentId: 'd'}]}
      dismissed={new Set()} studentName={id => id} exerciseName={() => '深蹲'} {...{ onView, onPlanNext, onDismiss }} />))
    const stack = document.querySelector<HTMLElement>('.training-alert-stack')!
    expect(stack.querySelectorAll('article')).toHaveLength(3)
    expect(stack.textContent).toContain('周二 深蹲 第 3 组 RPE 9.5（计划 8）')
    expect(stack.textContent).toContain('等 3 组')
    const click = (label: string) => act(() => [...stack.querySelectorAll('button')].find(b => b.textContent === label)!.click())
    click('还有 1 条')
    expect(stack.querySelectorAll('article')).toHaveLength(4)
    click('查看')
    click('去排下周')
    click('×')
    expect(onView).toHaveBeenCalledWith(red)
    expect(onPlanNext).toHaveBeenCalledWith(orange)
    expect(onDismiss).toHaveBeenCalledWith(red)
  } finally { act(() => root.unmount()) }
})
