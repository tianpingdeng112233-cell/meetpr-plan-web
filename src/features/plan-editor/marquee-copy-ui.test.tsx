import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PlanEditor } from './PlanEditor'
import { blockKey, blockRow, blockWeeks } from './blockGridTestUtils'
import type { Week } from './types'

let host: HTMLDivElement, root: Root
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks() })
const toastSelector = '[role="status"]:not([data-testid="plan-save-status"])'
const key = (key: string) => blockKey(key, { metaKey: true })
const cell = (week: number, dow: number) => host.querySelector<HTMLElement>(`[data-block-week="${week}"][data-dow="${dow}"]`)!
const brick = (id: string) => host.querySelector<HTMLElement>(`[data-rowid="${id}"]`)!
function click(el: Element, modifiers: MouseEventInit = {}) {
  act(() => el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...modifiers })))
}
function board() {
  const weeks = blockWeeks([[0, 2], [0], [0, 1, 2]])
  weeks[0].days[0].rows.push(blockRow('good morning', { isMain: false }), blockRow('logged', { isMain: false, hasLogs: true }))
  weeks[0].days[1].dayType = 'rest'
  weeks[2].days[0].rows.push(blockRow('replace', { isMain: false }), blockRow('tail', { isMain: false }))
  weeks[2].days[1].rows.push(blockRow('press'))
  weeks[2].days[2].rows.push(blockRow('fly'), blockRow('pull'))
  for (const week of weeks) for (const day of week.days) for (const row of day.rows) row.rowKey = 'key-' + row.id
  return weeks
}
function render(weeks = board(), student = 'A') {
  const save = vi.fn(async (weeks: Week[]) => ({ weeks, changedDays: 1, degradedRows: 0, skippedRows: 0 }))
  act(() => root.render(<PlanEditor key={student} initialWeeks={weeks} weeksCount={weeks.length} restDaysEnabled
    planStartDate="2026-10-19" studentName={student} planName="计划" onSave={save} />))
  return async () => {
    await key('s')
    return save.mock.calls.at(-1)![0]
  }
}
function drag(start = 45, end = 290, modifiers: MouseEventInit = {}) {
  const rect = (top: number, height: number) => new DOMRect(10, top, 150, height)
  for (const dow of [0, 1, 2]) {
    const day = cell(1, dow)
    day.getBoundingClientRect = () => rect(dow * 100, 95)
    day.querySelectorAll('.block-brick').forEach((row, index) => {
      row.getBoundingClientRect = () => rect(dow * 100 + 20 + index * 25, 20)
    })
  }
  act(() => host.querySelector('.block-grid')!.dispatchEvent(new MouseEvent('mousedown', {
    bubbles: true, clientX: 5, clientY: start, ...modifiers,
  })))
  act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 170, clientY: end })))
  act(() => window.dispatchEvent(new MouseEvent('mouseup', { clientX: 170, clientY: end })))
}
it('starts in a gutter, adds a partial day to a rest and full day, toggles bricks and clears on Escape', async () => {
  render()
  drag(100)
  drag(45, 95, { shiftKey: true })
  expect(host.querySelectorAll('.block-cell.daysel')).toHaveLength(2)
  expect(host.querySelectorAll('.row-sel')).toHaveLength(2)
  await new Promise(resolve => setTimeout(resolve, 1))
  click(brick('logged'), { metaKey: true })
  click(brick('tail'), { metaKey: true })
  expect([...host.querySelectorAll<HTMLElement>('.row-sel')].map(el => el.dataset.rowid)).toEqual(['good morning', 'tail'])
  await blockKey('Escape')
  expect(host.querySelector('.is-selected,.row-sel')).toBeNull()
})

it('replaces the copy status with the paste action and restarts the timeout on repeated copies', async () => {
  render()
  click(brick('good morning'))
  const statuses = () => [...host.querySelectorAll(toastSelector)].map(el => el.textContent)
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  vi.useFakeTimers()
  try {
    await key('c')
    expect(statuses()).toEqual(['已复制'])
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toBe('草稿 · 已存')
    expect(host.querySelector(toastSelector)?.querySelector('button')).toBeNull()
    await advance(1000)
    await key('c')
    await advance(1999)
    expect(statuses()).toEqual(['已复制'])
    await advance(1)
    expect(statuses()).toEqual([])

    await key('c')
    click(brick('replace'))
    await key('v')
    expect(statuses()).toEqual(['已粘贴撤销⌘Z'])
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toBe('草稿 · 已存')
    await advance(3999)
    expect(statuses()).toEqual(['已粘贴撤销⌘Z'])
    await advance(1)
    expect(statuses()).toEqual([])
  } finally {
    vi.useRealTimers()
  }
})

it('replaces undo and redo receipts without overwriting the save status', async () => {
  render()
  vi.useFakeTimers()
  try {
    const receipt = () => host.querySelector(toastSelector)?.textContent
    await key('z')
    expect(receipt()).toBe('没有可撤回的操作')
    click(brick('good morning'))
    await key('c')
    click(brick('replace'))
    await key('v')
    click(host.querySelector('.paste-toast button')!)
    expect(receipt()).toBe('已撤回')
    await blockKey('z', { metaKey: true, shiftKey: true })
    expect(receipt()).toBe('已重做')
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toBe('草稿 · 已存')
    await act(async () => vi.advanceTimersByTimeAsync(1999))
    expect(receipt()).toBe('已重做')
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(receipt()).toBeUndefined()
  } finally {
    vi.useRealTimers()
  }
})

it('reports skipped rows separately from the saved draft and the pending snapshot', async () => {
  const weeks = board()
  const save = vi.fn(async () => ({ weeks, changedDays: 1, degradedRows: 1, skippedRows: 2 }))
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={weeks.length}
    planStartDate="2026-10-19" studentName="A" planName="计划" onSave={save} />))
  await key('s')
  expect(save).toHaveBeenCalledOnce()
  expect(host.querySelector(toastSelector)?.textContent).toBe('2 行未绑定被跳过')
  const status = host.querySelector('[data-testid="plan-save-status"]')?.textContent
  expect(status).toContain('草稿 · 已保存 · 1 个动作待填全')
  expect(status).not.toContain('被跳过')
})

it('retires the editor receipt when a newer workspace toast arrives', async () => {
  render()
  click(brick('good morning'))
  await key('c')
  expect(host.querySelector(toastSelector)?.textContent).toBe('已复制')
  act(() => window.dispatchEvent(new CustomEvent('meetpr:toast', { detail: '没有未读消息了' })))
  expect(host.querySelector(toastSelector)).toBeNull()
})

it('ignores a late save receipt from an unmounted editor after switching students', async () => {
  const weeks = board()
  let finish!: () => void
  const saved = new Promise<void>(resolve => { finish = resolve })
  act(() => root.render(<PlanEditor key="A" initialWeeks={weeks} weeksCount={weeks.length}
    planStartDate="2026-10-19" studentName="A" planName="计划" onSave={async () => {
      await saved
      return { weeks, changedDays: 1, degradedRows: 0, skippedRows: 1 }
    }} />))
  await key('s')
  render(board(), 'B')
  click(brick('good morning'))
  await key('c')
  await act(async () => finish())
  expect(host.querySelector(toastSelector)?.textContent).toBe('已复制')
})

it('cuts only editable sources, cancels the overwrite without losing the cut, then moves and undoes in one step', async () => {
  const save = render()
  drag()
  await key('c')
  expect(host.querySelector(toastSelector)?.textContent).toBe('已复制')
  await key('x')
  expect(host.querySelector(toastSelector)).toBeNull()
  expect(host.querySelectorAll('.ants')).toHaveLength(3)
  expect(brick('logged').closest('.ants')).toBeNull()
  expect(brick('good morning').classList.contains('ants')).toBe(true)
  await new Promise(resolve => setTimeout(resolve, 1))
  click(brick('replace'))
  await key('v')
  const dialog = () => host.querySelector('[role="dialog"]')!
  expect(dialog().textContent).toContain('覆盖 W3 周二、周三？')
  expect(dialog().textContent).toContain('这两天原有的 5 个动作会被换掉。')
  click(dialog().querySelector('button')!)
  expect(host.querySelectorAll('.ants')).toHaveLength(3)
  expect(brick('replace')).toBeTruthy()
  await key('v')
  click(dialog().querySelector('button:last-child')!)
  expect(host.querySelector('.ants')).toBeNull()
  expect(cell(3, 0).querySelector('.row-sel')?.textContent).toContain('good morning')
  expect(cell(3, 1).classList.contains('daysel')).toBe(true)
  expect(cell(1, 2).querySelector('.block-empty')).toBeTruthy()
  const saved = await save()
  expect(saved[0].days[0].rows.map(r => r.name)).toEqual(['w1-0-0', 'logged'])
  expect(saved[0].days[2]).toMatchObject({ dayType: 'training', rows: [], rest: false })
  expect(saved[2].days[0].rows.map(r => r.name)).toEqual(['w3-0-0', 'good morning', 'tail'])
  expect(saved[2].days[1]).toMatchObject({ dayType: 'rest', rows: [] })
  expect(saved[2].days[2].rows.map(r => r.name)).toEqual(['w1-2-0'])
  click(host.querySelector('.paste-toast button')!)
  const undone = await save()
  expect(undone.map(w => w.days.map(d => d.rows.map(r => r.name)))).toEqual(board().map(w => w.days.map(d => d.rows.map(r => r.name))))
})

it('cancels an outstanding clipboard read on Escape without moving or deleting any row', async () => {
  render()
  let finish!: (value: string) => void
  const read = new Promise<string>(resolve => { finish = resolve })
  vi.spyOn(window, 'navigator', 'get').mockReturnValue({ language: navigator.language,
    clipboard: { readText: () => read, writeText: async () => {} } } as unknown as Navigator)
  click(brick('good morning'))
  await key('x')
  click(brick('replace'))
  await key('v')
  await blockKey('Escape')
  await act(async () => finish(''))
  expect(brick('good morning')).toBeTruthy()
  expect(brick('replace')).toBeTruthy()
  expect(host.querySelector('.ants,.paste-toast')).toBeNull()
  expect(host.textContent).not.toContain('待移走')
})

it('keeps implicit rest at its source and confirms even an empty training day changing to rest', async () => {
  const weeks = board()
  weeks[0].days[1].dayType = undefined
  weeks[2].days[1].rows = []
  weeks[2].days[1].dayType = 'training'
  const save = render(weeks)
  click(cell(1, 1))
  await key('x')
  click(cell(3, 1))
  await key('v')
  expect(host.querySelector('.paste-confirm')?.textContent).toContain('覆盖 W3 周二？')
  click(host.querySelector('.paste-confirm .go')!)
  const saved = await save()
  expect(saved[0].days[1].rest).toBe(true)
  expect(saved[2].days[1]).toMatchObject({ dayType: 'rest', rest: true })
})

it('deletes just the selected bricks across days and clears the selection', async () => {
  const save = render()
  click(brick('good morning'))
  click(brick('replace'), { metaKey: true })
  await blockKey('Delete')
  const saved = await save()
  expect(saved[0].days[0].rows.map(row => row.name)).toEqual(['w1-0-0', 'logged'])
  expect(saved[2].days[0].rows.map(row => row.name)).toEqual(['w3-0-0', 'tail'])
  expect(host.querySelector('.daysel,.row-sel')).toBeNull()
})

it('uses the clicked section only, highlights all replacements and appends after a locked target', async () => {
  const weeks = board()
  weeks[0].days[0].rows.push(blockRow('second', { isMain: false }))
  Object.assign(weeks[2].days[0].rows[1], { hasLogs: true, serverSortOrder: 1 })
  weeks[2].days[0].rows[2].serverSortOrder = 5
  const save = render(weeks)
  click(brick('good morning'))
  click(brick('second'), { shiftKey: true })
  await key('c')
  click(brick('replace'))
  await key('v')
  const saved = await save()
  const rows = saved[2].days[0].rows
  expect(rows.map(row => row.name)).toEqual(['w3-0-0', 'replace', 'good morning', 'second', 'tail'])
  expect(rows.slice(2, 4).map(row => row.serverSortOrder)).toEqual([2, 3])
  expect(cell(3, 0).querySelectorAll('.row-sel')).toHaveLength(2)
})

it.each(['按天排', '按周排'])('moves multiple partial days with offsets, extends and undoes in %s', async layout => {
  const save = render()
  click(host.querySelector(`[aria-label="${layout}"]`)!)
  click(brick('good morning'))
  click(brick('w1-2-0'), { metaKey: true })
  await key('x')
  click(cell(3, 6))
  await key('v')
  const saved = await save()
  expect(saved).toHaveLength(4)
  expect(saved[2].days[6]).toMatchObject({ dayType: 'training', rows: [{ name: 'good morning' }] })
  expect(saved[3].days[1].rows.map(row => row.name)).toEqual(['w1-2-0'])
  expect(saved[0].days[2].rows).toHaveLength(0)
  expect(host.querySelectorAll('.row-sel')).toHaveLength(2)
  await key('z')
  const undone = await save()
  expect(undone[0].days[2].rows.map(row => row.name)).toEqual(['w1-2-0'])
  expect(undone[2].days[6].rows).toHaveLength(0)
  expect(host.querySelector('.daysel,.row-sel')).toBeNull()
})

it('treats cut on another student as a copy and preserves the clicked block in another section', async () => {
  const source = board()
  render(source)
  click(brick('w1-0-0'))
  await key('x')
  const save = render(board(), 'B')
  click(brick('replace'))
  await key('v')
  const saved = await save()
  expect(saved[2].days[0].rows.map(row => row.name)).toEqual(['w3-0-0', 'w1-0-0', 'replace', 'tail'])
  expect(saved[0].days[0].rows).toEqual(source[0].days[0].rows)
  expect(source[0].days[0].rows).toHaveLength(3)
})

it('pastes at the section end on a date click, cancels a prior cut and leaves Excel text unchanged', async () => {
  const save = render()
  const writeText = vi.fn(async (_text: string) => {})
  vi.spyOn(window, 'navigator', 'get').mockReturnValue({ language: navigator.language,
    clipboard: { readText: async () => '', writeText } } as unknown as Navigator)
  click(brick('w1-0-0'))
  await key('x')
  click(brick('good morning'))
  await key('c')
  expect(host.querySelector('.ants')).toBeNull()
  expect(writeText.mock.calls.at(-1)![0].split('\n')[1].split('\t')).toEqual(['good morning', '1', '3', '无', '', '固定重量', '120', '', ''])
  click(cell(3, 0).querySelector('.block-date')!)
  await key('v')
  const saved = await save()
  expect(saved[2].days[0].rows.map(row => row.name)).toEqual(['w3-0-0', 'replace', 'tail', 'good morning'])
  expect(saved[0].days[0].rows).toHaveLength(3)
})

it('keeps scrolling both axes at the edge, expands hits with the content and stops on Escape', async () => {
  render()
  const scroller = host.querySelector<HTMLElement>('.scroller')!
  Object.defineProperty(scroller, 'clientWidth', { value: 200 })
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200)
  cell(1, 0).getBoundingClientRect = () => new DOMRect(200 - scroller.scrollLeft, 200 - scroller.scrollTop, 150, 90)
  brick('good morning').getBoundingClientRect = () => new DOMRect(215 - scroller.scrollLeft, 215 - scroller.scrollTop, 80, 24)
  let next: FrameRequestCallback | undefined
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(fn => { next = fn; return 1 })
  const cancel = vi.spyOn(window, 'cancelAnimationFrame')
  act(() => host.querySelector('.block-grid')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 5, clientY: 5 })))
  act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 196, clientY: 196 })))
  expect(host.querySelector('.row-sel')).toBeNull()
  act(() => next!(16))
  act(() => next!(32))
  expect(scroller.scrollTop).toBeGreaterThan(20)
  expect(scroller.scrollLeft).toBeGreaterThan(20)
  expect(brick('good morning').classList.contains('row-sel')).toBe(true)
  await blockKey('Escape')
  expect(cancel).toHaveBeenCalled()
  expect(host.querySelector('.block-marquee,.row-sel')).toBeNull()
})

it('keeps position when cutting onto the original block and moves overlapping whole days from a snapshot', async () => {
  const save = render()
  click(brick('replace'))
  await key('x')
  click(brick('replace'))
  await key('v')
  expect([...cell(3, 0).querySelectorAll('.block-brick > span')].map(el => el.textContent))
    .toEqual(['w3-0-0', 'replace', 'tail'])
  click(cell(3, 0).querySelector('.block-date')!)
  click(cell(3, 1).querySelector('.block-date')!, { shiftKey: true })
  await key('x')
  click(cell(3, 1))
  await key('v')
  click(host.querySelector('.paste-confirm .go')!)
  const saved = await save()
  expect(saved[2].days.slice(0, 3).map(d => d.rows.map(r => r.name))).toEqual([
    [], ['w3-0-0', 'replace', 'tail'], ['w3-1-0', 'press'],
  ])
})

it('060 drops external references across students even with matching row keys, keeps lifts', async () => {
  const source = board()
  Object.assign(source[0].days[0].rows[1], {tempo:[{seconds:2,phase:'底部暂停'}],topSetDrop:true,reference:{rowKey:'key-w1-0-0',setNumber:1},
    backoffs:[{mode:'kg',boxes:[{val:'',empty:true}],reps:'3',intensity:{mode:'pct',value:'80',high:''},pctLift:'squat'}]})
  render(source)
  click(brick('good morning'))
  await key('c')
  const save = render(board(),'B')
  click(brick('tail'))
  await key('v')
  const saved = await save()
  const copy = saved[2].days[0].rows.at(-1)!
  expect(copy.rowKey).not.toBe('key-good morning')
  expect(copy.tempo).toEqual([{seconds:2,phase:'底部暂停'}])
  expect(copy.reference).toBeNull()
  expect(copy.backoffs?.[0].pctLift).toBe('squat')
})

it('139 整天剪切跨学员粘贴只带调整，同一计划剪切后清来源', async () => {
  const source = board()
  const value = {added:['m'],removed:['b'],order:['m','s']}
  source[0].days[2].warmupOverrides = value
  source[0].days[2].warmupFrozen = {names:['旧名'],done:true}
  render(source)
  click(cell(1,2))
  await key('x')
  const save = render(board(),'B')
  click(cell(2,2))
  await key('v')
  const copy = (await save())[1].days[2]
  expect(copy.warmupOverrides).toEqual(value)
  expect(copy.warmupFrozen).toBeUndefined()
  click(cell(2,2))
  await key('x')
  click(cell(2,1))
  await key('v')
  const moved = (await save())[1].days
  expect(moved[1].warmupOverrides).toEqual(value)
  expect(moved[2].warmupOverrides).toBeNull()
})
