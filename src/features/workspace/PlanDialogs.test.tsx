import { planTemplates } from '../../api/planTemplates'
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

  it('picks the newest template first, adjusts the date and weeks, and preserves a custom name on switch and cancel', async () => {
    const template = (name: string, n: number, day: number) => ({
      id:name, name, weeks_count:n, updated_at:'2026-12-0'+day,
      training_days:Array.from({length:n}, () => Array.from({length:7}, (_,i) => i === day)),
    })
    vi.spyOn(planTemplates,'list').mockResolvedValue([template('长周期',13,1),template('六周',6,2)])
    await act(async () => root.render(<NewPlanDialog open initialStartDate="2026-12-07" studentName="A" onCreate={vi.fn()} onClose={vi.fn()} />))
    const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith(label))!
    const click = (label: string) => act(() => button(label).click())
    expect(host.textContent).toContain('用模板')
    expect(host.querySelector('button')?.textContent).toContain('六周')
    click('六周')
    const input = host.querySelector<HTMLInputElement>('input[aria-label="周期名 1"]')!
    expect(input.value).toBe('六周')
    expect(host.querySelector<HTMLInputElement>('[type=date]')!.value).toBe('2026-12-09')
    expect(host.textContent).not.toMatch(/每周哪几天练|哪天是 D1|③ 第一个/)
    expect(host.textContent).toContain('6 周，6 练')
    click('−')
    expect(host.textContent).toContain('模板 6 周')
    expect(host.textContent).toContain('5 周，5 练')
    click('＋')
    expect(host.textContent).not.toContain('模板 6 周')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'自己写的')
      input.dispatchEvent(new Event('input',{bubbles:true}))
    })
    click('长周期')
    expect(input.value).toBe('自己写的')
    expect(button('＋').disabled).toBe(true)
    click('长周期')
    expect(input.value).toBe('自己写的')
    expect(host.textContent).toContain('4 周，16 练')
    expect(host.textContent).toContain('每周哪几天练')
  })

  it('066 realigns the blank start with D1 when the last template is cancelled', async () => {
    vi.spyOn(planTemplates,'list').mockResolvedValue([{id:'t',name:'方案',weeks_count:1,updated_at:'2026-12-01',
      training_days:[[true,false,false,false,false,false,false]]}])
    await act(async () => root.render(<NewPlanDialog open initialStartDate="2026-12-07" studentName="A"
      onCreateGroup={vi.fn()} onCreate={vi.fn()} onClose={vi.fn()} />))
    const click = (selector:string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click())
    click('button')
    click('.cycle-add')
    click('[data-d1="2"]')
    click('.cycle-row .block-use')
    click('button')
    click('[aria-label="删除 2"]')
    expect(host.querySelector<HTMLInputElement>('[type=date]')?.value).toBe('2026-12-09')
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(false)
  })

  it('targets the new row, switches rows and blocks a collision inside a gap', async () => {
    const items = [0,1].map(d => ({ id:String(d), name:'方案'+d, weeks_count:1, updated_at:'2026-12-01',
      training_days:[Array.from({length:7},(_,i) => i===d)] }))
    vi.spyOn(planTemplates,'list').mockResolvedValue(items)
    const plan = {name:'重叠', status:'published', start_date:'2026-12-14', end_date:'2026-12-14'} as import('../../api/types').PlanResponse
    await act(async () => root.render(<NewPlanDialog open plans={[plan]} initialStartDate="2026-12-07" studentName="A" onCreateGroup={vi.fn()} onCreate={vi.fn()} onClose={vi.fn()} />))
    const click = (text:string) => act(() => [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith(text))!.click())
    click('方案0')
    click('＋ 再加')
    expect(host.textContent).toContain('第 2 个周期')
    expect(host.textContent).toContain('空白周期每周哪几天练')
    click('方案1')
    expect(host.textContent).toContain('12-15 → 12-21')
    expect(host.querySelector('[role=alert]')?.textContent).toContain('重叠')
    act(() => host.querySelector<HTMLButtonElement>('.cycle-row button')!.click())
    expect(host.textContent).toContain('第 1 个周期')
    click('方案0')
    expect([...host.querySelectorAll<HTMLInputElement>('.cycle-row input')].map(i => i.value)).toEqual(['新周期','方案1'])
  })

  it.each([false,true])('keeps the blank dialog when templates are empty or unavailable (%s)', async failed => {
    vi.spyOn(planTemplates,'list').mockImplementation(async () => { if (failed) throw Error(); return [] })
    await act(async () => root.render(<NewPlanDialog open studentName="A" onCreate={vi.fn()} onClose={vi.fn()} />))
    expect(host.textContent).not.toContain('用模板')
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(false)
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
