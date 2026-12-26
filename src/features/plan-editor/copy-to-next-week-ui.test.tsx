import { answerPrompt, promptDialog, promptText } from '../../test/prompt'
import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setLocale } from '../../i18n/locale'
import { installLocalStorageMock } from '../../test/localStorageMock'
import { PlanEditor } from './PlanEditor'
import { blockCell, blockKey, blockRow, blockWeeks } from './blockGridTestUtils'
import { rowSetGridSignature, type Week } from './types'

let host: HTMLDivElement, root: Root
beforeEach(() => {
  installLocalStorageMock()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.useRealTimers()
  setLocale(undefined)
})

function render(weeks: Week[], props: Partial<ComponentProps<typeof PlanEditor>> = {}) {
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={weeks.length} planStartDate="2026-10-19"
    studentName="学员" planName="计划" {...props} />))
}
function header(week: number) {
  return host.querySelector<HTMLElement>(`[data-wnum="${week}"] .block-week-label`)!
}
function mouse(element: Element, type: string, relatedTarget: Element | null = null) {
  act(() => element.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget })))
}
function icon(week: number, name = '复制到下一周') {
  return header(week).querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)
}
function copy(week = 1, name?: string) {
  mouse(header(week), 'mouseover')
  const button = icon(week, name)
  expect(button).not.toBeNull()
  act(() => button!.click())
}
function menuItem(label = '整周复制到下一周') {
  return [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(item => item.textContent === label)
}
function selected() {
  return [...host.querySelectorAll<HTMLElement>('.block-cell.is-selected')].map(cell => [Number(cell.dataset.blockWeek), Number(cell.dataset.dow)])
}
function receipt() { return host.querySelector('.coach-toast')?.textContent ?? '' }

it.each(['by-week', 'by-day'])('reveals only the hovered week and shows its tooltip only over the icon in %s', layout => {
  render(blockWeeks([[0], [0, 2]]))
  if (layout === 'by-day') act(() => host.querySelector<HTMLButtonElement>('[aria-label="按天排"]')!.click())
  expect(icon(2)).toBeNull()
  const day = blockCell(host, 2, 1)
  mouse(day, 'mouseover')
  expect(icon(1)).toBeNull()
  expect(icon(2)?.textContent).toBe('')
  expect(header(2).textContent).not.toContain('复制到下一周')
  mouse(day, 'mouseout', icon(2))
  expect(icon(2)).not.toBeNull()
  expect([...header(2).querySelectorAll('[role="tooltip"]')].map(tip => tip.textContent)).toContain('复制到下一周')
  mouse(icon(2)!, 'mouseout', header(2))
  expect(header(2).textContent).not.toContain('复制到下一周')
  mouse(header(2), 'mouseout', document.body)
  expect(icon(2)).toBeNull()
  act(() => header(2).focus())
  expect(icon(2)?.tabIndex).toBe(0)
  const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
  act(() => header(2).dispatchEvent(tab))
  expect(tab.defaultPrevented).toBe(false)
  act(() => icon(2)!.focus())
  expect(document.activeElement).toBe(icon(2))
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  act(() => icon(2)!.dispatchEvent(enter))
  expect(enter.defaultPrevented).toBe(false)
  expect(header(2).textContent).not.toContain('复制到下一周')
  act(() => icon(2)!.blur())
  expect(icon(2)).toBeNull()
})

it.each(['empty', 'rest only', 'completed', 'unbound', 'week 52'])('hides the icon and disables the menu for %s', scenario => {
  const week = scenario === 'week 52' ? 52 : 1
  const weeks = blockWeeks(Array.from({ length: week }, () => scenario === 'empty' || scenario === 'rest only' ? [] : [0]))
  if (scenario === 'rest only') weeks[0].days.forEach(day => { day.dayType = 'rest' })
  render(weeks, { restDaysEnabled: true, planStatus: scenario === 'completed' ? 'completed' : 'draft', readOnly: scenario === 'unbound' || undefined })
  mouse(header(week), 'mouseover')
  expect(icon(week)).toBeNull()
  mouse(blockCell(host, week, 0), 'contextmenu')
  expect(menuItem()?.disabled).toBe(true)
})

it('respects the rest-day write capability when a source plan already contains an explicit rest day', () => {
  const weeks = blockWeeks([[0]])
  weeks[0].days[1].dayType = 'rest'
  render(weeks, { restDaysEnabled: false })
  copy()
  expect(host.querySelectorAll('[data-week-slot]')).toHaveLength(1)
  expect(host.textContent).toContain('休息日切换暂不可用')
})

it('copies every calendar day, independent prescriptions and per-set notes, then selects and reveals the next week', async () => {
  vi.useFakeTimers()
  const weeks = blockWeeks([[0, 4], []])
  const source = blockRow('squat', { tempo:[{seconds:3,phase:'控制下降'}], note: '控制离心', opaqueSets: [{ set_number: 1, target_reps: 3, target_reps_max: null,
    intensity_mode: 'weight', target_value: '120', set_type: 'working', rest_seconds: 180, coach_note: '组备注' }] })
  source.opaqueSetBaseline = rowSetGridSignature(source)
  weeks[0].days[0].rows = [source]
  weeks[0].days[2].dayType = 'rest'
  weeks[0].days[3].dayType = 'training'
  weeks[0].days[3].rest = false
  const onSave = vi.fn(async (saved: Week[]) => ({ weeks: saved, changedDays: 4, degradedRows: 0, skippedRows: 0 }))
  render(weeks, { restDaysEnabled: true, initialPublished: true, onSave })
  const target = header(2).closest<HTMLElement>('[data-week-slot]')!
  const scroll = vi.fn()
  Object.defineProperty(target, 'scrollIntoView', { value: scroll })
  copy()
  expect(promptDialog()).toBeNull()
  expect(selected()).toEqual([[2,0],[2,1],[2,2],[2,3],[2,4],[2,5],[2,6]])
  expect(host.querySelector('.is-editing')).toBeNull()
  expect(receipt()).toContain('✓ 已复制 W1 到 W2')
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'nearest', inline: 'nearest' }))
  expect(onSave).not.toHaveBeenCalled()
  act(() => blockCell(host, 1, 0).click())
  const reps = blockCell(host, 1, 0).querySelector<HTMLInputElement>('[data-c="reps"] input')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(reps, '5')
    reps.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const update = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('更新计划'))!
  await act(async () => update.click())
  expect(onSave).toHaveBeenCalledOnce()
  const [original, next] = onSave.mock.calls[0][0]
  expect(original.days[0].rows[0].reps).toBe('5')
  expect(next.days[0].rows[0]).toMatchObject({ name: 'squat', reps: '3', boxes: source.boxes, opaqueSets: source.opaqueSets,
    tempo: source.tempo, opaqueSetBaseline: source.opaqueSetBaseline, note: '控制离心' })
  expect(next.days[0].rows[0].tempo?.[0]).not.toBe(source.tempo?.[0])
  expect(next.days[0].rows[0].id).not.toBe(source.id)
  expect(next.days[1]).toMatchObject({ rest: true, rows: [] })
  expect(next.days[2]).toMatchObject({ dayType: 'rest', rows: [] })
  expect(next.days[3]).toMatchObject({ dayType: 'training', rows: [] })
  expect(next.days[4].rows[0].name).toBe('w1-4-0')
})

it.each([false, true])('confirms the occupied day count and retains locked rows (accept=%s)', async accept => {
  const weeks = blockWeeks([[0], [0, 3]])
  weeks[1].days[0].rows.unshift(blockRow('logged', { hasLogs: true }))
  render(weeks)
  copy()
  expect(promptText()).toBe('W2 已有 2 天训练内容，复制会覆盖这些天的可编辑内容。是否继续？')
  await answerPrompt(accept)
  expect(blockCell(host, 2, 0).querySelector('[data-rowid="logged"]')?.getAttribute('data-locked')).toBe('true')
  if (accept) {
    expect(blockCell(host, 2, 0).textContent).toContain('w1-0-0')
    expect(host.querySelector('[data-rowid="w2-3-0"]')).toBeNull()
    await blockKey('z', { metaKey: true })
  } else {
    expect(selected()).toEqual([])
    expect(receipt()).not.toContain('✓ 已复制')
  }
  expect(blockCell(host, 2, 0).textContent).toContain('w2-0-0')
  expect(host.querySelector('[data-rowid="w2-3-0"]')).not.toBeNull()
})

it('removes saved empty day cards under unused source slots while preserving the completed day', async () => {
  const weeks = blockWeeks([[0], []])
  const targetDays = weeks[1].days
  Object.assign(targetDays[1], { serverDayId: 'empty-training', dayType: 'training', rest: false })
  Object.assign(targetDays[2], { serverDayId: 'rest-card', dayType: 'rest' })
  Object.assign(targetDays[3], { serverDayId: 'completed', dayType: 'training', rest: false, completedAt: '2026-10-29' })
  const onSave = vi.fn<NonNullable<ComponentProps<typeof PlanEditor>['onSave']>>(async saved =>
    ({ weeks: saved, changedDays: 3, degradedRows: 0, skippedRows: 0 }))
  render(weeks, { restDaysEnabled: true, onSave, initialPublished: true })
  copy()
  await answerPrompt(true)
  await blockKey('z', { metaKey: true })
  expect(blockCell(host, 2, 1).dataset.blockDayId).toBe('empty-training')
  await blockKey('z', { metaKey: true, shiftKey: true })
  await blockKey('s', { metaKey: true })
  const [saved, , , , removed] = onSave.mock.calls[0]
  expect(removed).toEqual(['empty-training', 'rest-card'])
  expect(saved[1].days[1].serverDayId).toBeUndefined()
  expect(saved[1].days[2].dayType).toBeUndefined()
  expect(saved[1].days[3]).toMatchObject({ serverDayId: 'completed', dayType: 'training', rest: false })
})

it('extends the last week, autosaves the new week, and undoes the copy and extension together', async () => {
  vi.useFakeTimers()
  const onSave = vi.fn(async (saved: Week[]) => ({ weeks: saved, changedDays: 1, degradedRows: 0, skippedRows: 0 }))
  render(blockWeeks([[0], [2]]), { restDaysEnabled: true, onSave })
  copy(2)
  expect(receipt()).toContain('✓ 已复制 W2 到 W3 · 计划已延长到 3 周')
  expect(selected()).toEqual([[3,0],[3,1],[3,2],[3,3],[3,4],[3,5],[3,6]])
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(onSave.mock.calls[0][0][2].days[2].rows[0].name).toBe('w2-2-0')
  expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toBe('草稿 · 已自动保存')
  await act(async () => vi.advanceTimersByTimeAsync(1499))
  expect(receipt()).toContain('计划已延长到 3 周')
  await act(async () => vi.advanceTimersByTimeAsync(1))
  expect(receipt()).toBe('')
  await blockKey('z', { metaKey: true })
  expect(host.querySelectorAll('[data-week-slot]')).toHaveLength(2)
  expect(blockCell(host, 2, 2).textContent).toContain('w2-2-0')
})

it('preserves the copied exercise for the next paste and leaves the system clipboard untouched', async () => {
  const system = { writeText: vi.fn(async () => {}), readText: vi.fn(async () => '') }
  vi.spyOn(window, 'navigator', 'get').mockReturnValue({ language: navigator.language, clipboard: system } as unknown as Navigator)
  render(blockWeeks([[0, 2], [], [0]]))
  act(() => host.querySelector<HTMLElement>('[data-rowid="w1-2-0"]')!.click())
  await blockKey('c', { metaKey: true })
  expect(system.writeText).toHaveBeenCalledOnce()
  copy()
  expect(system.writeText).toHaveBeenCalledOnce()
  expect(system.readText).not.toHaveBeenCalled()
  act(() => blockCell(host, 3, 0).click())
  await blockKey('v', { metaKey: true })
  expect([...blockCell(host, 3, 0).querySelectorAll<HTMLInputElement>('[data-c="name"] input')].map(input => input.value))
    .toEqual(['w3-0-0', 'w1-2-0'])
})

it.each(['contextmenu', '···'])('copies the clicked day’s week from the item after Paste via %s', entry => {
  render(blockWeeks([[0], [2], []]), { restDaysEnabled: true })
  const day = blockCell(host, 2, 2)
  if (entry === 'contextmenu') mouse(day, 'contextmenu')
  else act(() => day.querySelector<HTMLButtonElement>('[data-day-menu]')!.click())
  const item = menuItem()
  expect(item?.previousElementSibling?.textContent).toBe('粘贴')
  act(() => item!.click())
  expect(blockCell(host, 3, 2).textContent).toContain('w2-2-0')
  expect(selected()).toHaveLength(7)
  expect(receipt()).toContain('✓ 已复制 W2 到 W3')
})

it.each([
  ['en', 'Copy to next week', 'Copy whole week to next week', '✓ Copied W1 to W2'],
  ['zh-Hant', '複製到下一週', '整週複製到下一週', '✓ 已複製 W1 到 W2'],
] as const)('localizes the icon, menu and result in %s', (locale, name, menu, result) => {
  setLocale(locale)
  render(blockWeeks([[0], []]))
  mouse(blockCell(host, 1, 0), 'contextmenu')
  expect(menuItem(menu)).toBeDefined()
  mouse(document.body, 'mousedown')
  copy(1, name)
  expect(receipt()).toContain(result)
})

it('139 复制到下一周保存调整，不复制已做', async () => {
  vi.useFakeTimers()
  const weeks = blockWeeks([[0],[]])
  const source = weeks[0].days[0]
  source.warmupOverrides = {added:['m'],removed:['s'],order:['m','g']}
  source.warmupFrozen = {names:['旧名'],done:true}
  const onSave = vi.fn(async (saved: Week[]) => ({weeks:saved,changedDays:1,degradedRows:0,skippedRows:0}))
  render(weeks, { onSave })
  copy()
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  const target = onSave.mock.calls[0][0][1].days[0]
  expect(target.warmupOverrides).toEqual(source.warmupOverrides)
  expect(target.warmupFrozen).toBeUndefined()
})
