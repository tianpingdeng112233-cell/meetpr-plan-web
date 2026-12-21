import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CompletePlanDialog, NewPlanDialog } from './PlanDialogs'
import * as planImports from '../../api/planImports'
import { ExerciseIndex } from '../plan-editor/exerciseIndex'
import { ImportPlanDialog } from '../plan-editor/import/ImportPlanDialog'
import { isReloadBlocked } from '../../reloadSafety'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('PlanDialogs', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('requires an explicit irreversible completion confirmation', () => {
    const onComplete = vi.fn()
    act(() => root.render(
      <CompletePlanDialog open name="力量周期" weeks={12} completing={false} error=""
        onClose={() => {}} onComplete={onComplete} />,
    ))

    expect(host.textContent).toContain('将计划标记为完成？')
    expect(host.textContent).toContain('力量周期 · 12 周')
    expect(host.textContent).toContain('学员端将不再显示该计划，此操作不可撤销')
    const confirm = [...host.querySelectorAll('button')].find((button) => button.textContent === '标记完成')
    expect(confirm?.style.background).toBe('var(--green)')
    act(() => confirm?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(onComplete).toHaveBeenCalledOnce()
  })

  it('opens new block and sheet import independently without a method switch or a status request', async () => {
    const status = { enabled: true, daily_limit: 3, remaining_today: 2 }
    const getStatus = vi.spyOn(planImports, 'getImportStatus').mockResolvedValue(status)
    const student = { studentName: '学员', traineeId: 'student', onClose: vi.fn() }
    await act(async () => root.render(<NewPlanDialog open {...student} onCreate={vi.fn()} />))
    expect(host.querySelector('h3')?.textContent).toBe('新建周期')
    expect(host.textContent).not.toContain('从表格导入')
    expect(host.textContent).toContain('倒推到比赛日')
    expect(host.textContent).toContain('再加一个周期')

    await act(async () => root.render(<ImportPlanDialog {...student} status={status}
      exerciseIndex={new ExerciseIndex([])} onCreated={vi.fn()} />))
    expect(host.querySelector('input[type="file"]')).not.toBeNull()
    expect(host.textContent).not.toContain('手动新建')
    expect(host.textContent).toContain('今天还能为 学员 导入 2 次')
    expect(getStatus).not.toHaveBeenCalled()
    expect(isReloadBlocked()).toBe(true)
    act(() => root.render(null))
    expect(isReloadBlocked()).toBe(false)
  })

  it('disables creation on a one-day overlap with a published plan', async () => {
    const plan = { name:'力量', status:'published', start_date:'2026-10-01', end_date:'2026-10-19' } as import('../../api/types').PlanResponse
    const onCreate = vi.fn()
    await act(async () => root.render(<NewPlanDialog open plans={[plan]} initialStartDate="2026-10-19" studentName="学员" onCreate={onCreate} onClose={vi.fn()} />))
    expect(host.querySelector('.cycle-preview .bad')).not.toBeNull()
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('和学员正在练的「力量」重叠 1 周')
    expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
  })

  it('creates a four-week block with explicit training weekdays, D1 and a matching first date', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 9, 19, 12))
    const onCreate = vi.fn().mockResolvedValue(undefined)
    act(() => root.render(<NewPlanDialog open studentName="学员" onClose={() => {}} onCreate={onCreate} />))
    expect(isReloadBlocked()).toBe(true)
    const date = host.querySelector<HTMLInputElement>('input[type="date"]')!
    expect(date.value).toBe('2026-10-19')
    const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    for (const day of [0, 1, 2, 3, 4, 5, 6]) {
      const el = host.querySelector(`[data-training-weekday="${day}"]`)!
      const wanted = [1, 3, 4, 6].includes(day)
      if ((el.getAttribute('aria-pressed') === 'true') !== wanted) click(el)
    }
    click(host.querySelector('[data-d1="6"]')!)
    expect(date.value).toBe('2026-10-25')
    expect(host.querySelector('[data-training-weekday="6"]')?.textContent).toContain('D1')
    expect(host.querySelector('[data-training-weekday="1"]')?.textContent).toContain('D2')
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(onCreate).toHaveBeenCalledWith('新周期', 4, '2026-10-25', 7, [6, 1, 3, 4])
    vi.useRealTimers()
  })
})

it('keeps the existing week choices in plan settings', async () => {
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(<NewPlanDialog open studentName="Synthetic" onCreate={vi.fn()} onClose={vi.fn()} settings={{ name: 'Plan', weeks: 4, weekdays: [0], startDate: '2026-10-19' }} />))
    expect([...host.querySelectorAll('.block-week-options button')].map(b => b.textContent)).toEqual(['3','4','5','6','7','8','9','10','11','12'])
  } finally { act(() => root.unmount()) }
})
