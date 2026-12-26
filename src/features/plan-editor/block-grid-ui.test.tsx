import { answerPrompt, promptDialog, promptText } from '../../test/prompt'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { warmupTemplates } from '../../api/warmups'
import { PlanEditor } from './PlanEditor'
import { relabelWeeksForStartDate } from './mapping'
import { readFileSync } from 'node:fs'
import { setLocale } from '../../i18n/locale'
import type { StudentSetLog } from '../../api/types'
import type { ExerciseRow, Week } from './types'
import { installLocalStorageMock } from '../../test/localStorageMock'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
function fixture(count = 4): Week[] {
  return relabelWeeksForStartDate(Array.from({ length: count }, (_, index) => ({
    num: index + 1, num2: String(index + 1).padStart(2, '0'), range: '', isCurrent: false, vol: '',
    days: Array.from({ length: 7 }, (_, dow) => ({ dow, dowLabel: '', dateLabel: '', rest: ![0,2,4,5].includes(dow),
      rows: [0,2,4,5].includes(dow) ? Array.from({ length: 4 }, (_, r): ExerciseRow => ({
        id: `w${index + 1}-${dow}-${r}`, serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
        exerciseId: 'sq', name: `动作${r + 1}`, ku: true, custom: false, isMain: r < 2, aux: false,
        reps: '3', mode: 'kg', boxes: [{ val: '120', empty: false }], note: '',
      })) : [] })),
  })), '2026-10-19')
}
function hotfixFixture(extraWeeks = [2, 3, 5, 8]): Week[] {
  const weeks = fixture(12)
  for (const week of weeks) {
    if ([6, 7].includes(week.num)) Object.assign(week.days[2], { rest: true, rows: [] })
    if (extraWeeks.includes(week.num)) Object.assign(week.days[3], { rest: false,
      rows: [{ ...week.days[0].rows[0], id: `w${week.num}-extra` }] })
  }
  Object.assign(weeks[0].days[0].rows[0], {
    name: '宽握距罗马尼亚硬拉', weightMode: 'per_set',
    boxes: ['92.5', '82.5', '82.5', '82.5'].map(val => ({ val, empty: false })),
  })
  Object.assign(weeks[0].days[0].rows[1], {
    name: '弹力带辅助引体向上', reps: '12', mode: 'kg',
    intensity: { mode: 'rpe', value: '6', high: '' }, intensityMode: 'per_set',
    intensityBoxes: ['6', '7', '8', '8'].map(val => ({ val, empty: false })),
    boxes: Array.from({ length: 4 }, () => ({ val: '', empty: true })),
  })
  return relabelWeeksForStartDate(weeks, '2026-01-12')
}
const api = vi.hoisted(() => ({ logs: vi.fn().mockResolvedValue([]) }))
vi.mock('../../api/coach', () => ({ getStudentSetLogs: api.logs, getExerciseStats: vi.fn().mockResolvedValue({ recent_sessions: [] }) }))
let host: HTMLDivElement, root: Root
// Initialize React's async act scheduler before any test installs fake timers.
beforeEach(async () => { await act(async () => {}); api.logs.mockResolvedValue([]); host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); setLocale(undefined) })
const cell = (w: number, dx: number) => host.querySelector<HTMLElement>(`[data-block-week="${w}"][data-dx="${dx}"]`)!
const click = (el: Element, init = {}) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init })) })
const key = async (key: string, metaKey = false) => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key, metaKey, bubbles: true, cancelable: true })); await Promise.resolve() })

it('renders a 4×4 block and opens only W2D1, with notes on every row and lossless Escape', async () => {
  const onSave = vi.fn()
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="Block" planStartDate="2026-10-19" onSave={onSave} />))
  expect(host.querySelectorAll('[data-block-week]')).toHaveLength(16)
  expect(host.querySelectorAll('.block-column')).toHaveLength(4)
  expect(host.querySelector('.plan-toolbar,.week-tabs,.selected-context-bar,.formula-bar')).toBeNull()
  expect(host.querySelector('.daygrid')).toBeNull()
  click(cell(2, 0))
  expect(host.querySelectorAll('.daygrid')).toHaveLength(1)
  expect(cell(2, 0).querySelectorAll('textarea[placeholder="备注"]')).toHaveLength(4)
  const note = cell(2, 0).querySelector<HTMLTextAreaElement>('textarea[placeholder="备注"]')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, '保留输入')
    note.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await key('Escape')
  expect(host.querySelector('.daygrid')).toBeNull()
  click(cell(2, 0))
  expect(cell(2, 0).querySelector<HTMLTextAreaElement>('textarea[placeholder="备注"]')?.value).toBe('保留输入')
  expect(onSave).not.toHaveBeenCalled()
})


it.each(['12-week import', 'published with logs', 'student-added', 'shifted', 'uneven weeks', 'irregular weekdays'])(
  'opens legacy %s without changing any prescription or date and without saving', async kind => {
    vi.useFakeTimers()
    const weeks = fixture(kind === '12-week import' ? 12 : 4)
    if (kind === 'uneven weeks') weeks[1].days[4].rows = []
    if (kind === 'irregular weekdays') {
      weeks[1].days[1].rows = weeks[1].days[0].rows
      weeks[1].days[0].rows = []
    }
    const first = weeks[0].days[0]
    if (kind === 'shifted') Object.assign(first, { shiftedToDate: '2026-10-21', shiftBadge: { originalDate: '2026-10-19', days: 2 }, dateLabel: '10/21', dowLabel: '周三' })
    const log: StudentSetLog = {
      id: 'log', student_id: 'student', plan_exercise_id: 'server-row', exercise_id: 'sq', set_index: 0,
      weight_kg: '122.50', reps: 3, rpe: '8', coach_rpe: null, completed: true, failed: false,
      assumed: false, adhoc: false, logged_date: '2026-10-19', logged_at: '2026-10-19T12:00:00Z',
    } as StudentSetLog
    if (kind === 'published with logs') { first.rows[0].hasLogs = true; first.rows[0].serverRowId = 'server-row'; api.logs.mockResolvedValue([log]) }
    if (kind === 'student-added') { first.serverDayId = 'server-day'; api.logs.mockResolvedValue([{ ...log, adhoc: true, plan_exercise_id: null, plan_day_id: 'server-day', exercise_id: 'curl' }]) }
    vi.setSystemTime(new Date(2026, 9, 20, 12))
    const before = JSON.stringify(weeks)
    const onSave = vi.fn()
    await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={weeks.length} studentId="student" studentName="学员" planName="存量" planStartDate="2026-10-19" onSave={onSave} initialPublished={kind === 'published with logs'} />))
    expect(host.querySelectorAll('[data-rowid]')).toHaveLength(weeks.reduce((sum,w) => sum + w.days.reduce((n,d) => n+d.rows.length,0),0))
    for (const week of weeks) for (const day of week.days.filter(day => day.rows.length)) {
      const target = host.querySelector<HTMLElement>(`[data-block-week="${week.num}"][data-dow="${day.dow}"]`)!
      click(target)
      expect(target.querySelector('[data-day-calendar-label]')?.textContent).toContain(day.dateLabel)
      for (const row of day.rows) {
        const el = target.querySelector(`[data-rowid="${row.id}"]`)!
        expect(el.querySelector<HTMLInputElement>('[data-c="name"] input')?.value).toBe(row.name)
        expect(el.querySelector<HTMLInputElement>('[data-c="sets"] input')?.value).toBe(String(row.boxes.length))
        expect(el.querySelector<HTMLInputElement>('[data-c="reps"] input')?.value).toBe(row.reps)
        expect(el.querySelector<HTMLInputElement>('[data-guard-field="weight"]')?.value).toBe(row.boxes[0].val)
        expect(el.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe(row.note)
      }
      if (day === first && kind === 'published with logs') expect(target.querySelector('[data-actuals="combined"]')?.textContent).toContain('122.5×3')
      if (day === first && kind === 'student-added') expect(target.querySelector('[data-student-added="curl"]')?.textContent).toContain('122.5×3')
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave).not.toHaveBeenCalled()
    expect(JSON.stringify(weeks)).toBe(before)
    vi.useRealTimers()
  },
  30_000, // The legacy 12-week fixture mounts every edit card; allow slower CI hosts.
)

it.each([false, true])('fills W1D1 through W4 with confirmation and one-step undo (accept=%s)', async accept => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" />))
  click(cell(1,0))
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => cell(4,0) })
  act(() => {
    cell(1,0).querySelector('.block-fill-handle')!.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
    window.dispatchEvent(new MouseEvent('mousemove', { clientY: 600 }))
  })
  expect(host.querySelectorAll('.fill-preview')).toHaveLength(3)
  act(() => window.dispatchEvent(new MouseEvent('mouseup', { clientY: 600 })))
  await answerPrompt(accept)
  const rows = cell(4,0).querySelectorAll('[data-rowid^="w4-"]')
  expect(rows).toHaveLength(accept ? 0 : 4)
  await key('z',true)
  expect(cell(4,0).querySelector('[data-rowid="w4-0-0"]')).not.toBeNull()
  Reflect.deleteProperty(document, 'elementFromPoint')
})

it('box-selects two bricks then appends them to another day with one undo', async () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" />))
  const source = cell(1,2)
  source.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 150, width: 200, height: 150 } as DOMRect)
  source.querySelectorAll('[data-rowid]').forEach((row,index) => {
    row.getBoundingClientRect = () => ({ left: 10, right: 190, top: 20+index*30, bottom: 44+index*30, width: 180, height:24 } as DOMRect)
  })
  act(() => {
    source.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 2, clientY: 15, bubbles: true }))
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 195, clientY: 76 }))
  })
  expect(source.querySelectorAll('.row-sel')).toHaveLength(2)
  await act(async () => { window.dispatchEvent(new MouseEvent('mouseup')); await new Promise(resolve => setTimeout(resolve,1)) })
  await key('c',true)
  click(cell(2,2)); await key('v',true)
  expect(cell(2,2).querySelectorAll('.exrow')).toHaveLength(6)
  expect([...cell(2,2).querySelectorAll<HTMLInputElement>('[data-c="name"] input')].map(input=>input.value)).toEqual(['动作1','动作2','动作1','动作2','动作3','动作4'])
  await key('z',true)
  expect(cell(2,2).querySelectorAll('.exrow')).toHaveLength(4)
})

it('retains every Dx slot after clearing a draft and allows rebuilding its final day', async () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
  click(cell(1,0)); click(cell(4,3), { shiftKey: true }); await key('Delete')
  await answerPrompt(true)
  expect(host.querySelectorAll('.block-column')).toHaveLength(4)
  click(cell(4,3))
  click(cell(4,3).querySelector('[data-add-tier="main"]')!)
  // Dx is the date-ordered training ordinal; the new Saturday is now this week's D1.
  expect(host.querySelector('[data-block-week="4"][data-dow="5"] .exrow')).not.toBeNull()
})

it('keeps an explicitly changed column weekday even when most weeks are logged', () => {
  const weeks = fixture()
  for (const w of weeks.slice(0,3)) w.days[2].rows.forEach(row => { row.hasLogs = true })
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
  click(host.querySelectorAll('.block-column button')[1])
  const select = host.querySelector<HTMLSelectElement>('[aria-label="修改 Dx 星期"]')!
  act(() => { select.value = '3'; select.dispatchEvent(new Event('change',{bubbles:true})) })
  expect(host.querySelectorAll('.block-column button')[1].textContent).toContain('周四')
  expect(cell(1,1).dataset.dow).toBe('2')
  expect(cell(4,1).dataset.dow).toBe('3')
})

it('box-selects edit-card bricks across covered columns without selecting hidden days', () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" />))
  click(cell(2,0))
  const edit = cell(2,0)
  const rect = { left: 0, top: 0, right: 800, bottom: 300, width: 800, height:300 } as DOMRect
  edit.getBoundingClientRect = () => rect
  for (const dx of [1,2,3]) cell(2,dx).getBoundingClientRect = () => ({ ...rect, left: dx*200 })
  edit.querySelectorAll('[data-rowid]').forEach((row,index) => {
    row.getBoundingClientRect = () => ({ left: 10, right: 790, top: 40+index*40, bottom: 78+index*40, width:780,height:38 } as DOMRect)
  })
  act(() => {
    edit.dispatchEvent(new MouseEvent('mousedown', { button:0, clientX:2, clientY:35, bubbles:true }))
    window.dispatchEvent(new MouseEvent('mousemove',{clientX:795,clientY:119}))
  })
  expect(host.querySelectorAll('.is-editing')).toHaveLength(1)
  expect(edit.querySelectorAll('.exrow.row-sel')).toHaveLength(2)
  act(() => window.dispatchEvent(new MouseEvent('mouseup')))
})

it('expands an empty Dx over the adjacent cells and adds its first row', () => {
  const weeks = fixture()
  weeks[1].days[4].rows = []
  weeks[1].days[5].rows = []
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
  click(cell(2,2))
  expect(cell(2,2).classList.contains('is-editing')).toBe(true)
  expect(cell(2,1).style.visibility).not.toBe('hidden')
  expect(cell(2,3).style.visibility).not.toBe('hidden')
  expect(cell(2,2).querySelectorAll('.tierhead')).toHaveLength(2)
  expect(cell(2,2).querySelectorAll('.week-band-section-add')).toHaveLength(2)
  click(cell(2,2).querySelector('[data-add-tier="main"]')!)
  expect(cell(2,2).querySelectorAll('.exrow')).toHaveLength(1)
  click(cell(2,1))
  expect(cell(2,1).classList.contains('is-editing')).toBe(true)
  expect(host.querySelectorAll('.is-editing')).toHaveLength(1)
  expect(getComputedStyle(cell(1,0).closest('.block-week')!).opacity).not.toBe('0.4')
})

it('renders the new block and editing controls in English', () => {
  setLocale('en')
  const weeks = fixture()
  for (const week of weeks) for (const day of week.days) for (const row of day.rows) {
    row.name = 'Squat'; row.nameEn = 'Squat'
  }
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="Student" planName="Block" planStartDate="2026-10-19" />))
  expect(host.querySelector('.block-column button')?.textContent).toContain('Mon')
  click(cell(1,0))
  expect(cell(1,0).querySelectorAll('textarea[placeholder="Notes"]')).toHaveLength(4)
  expect(cell(1,0).textContent).toContain('Esc Collapse')
  expect(cell(1,0).textContent).not.toContain('Drag to select rows')
  expect(host.querySelector('.block-grid')?.textContent).not.toMatch(/[\u3400-\u9fff]/)
})


it('keeps the edit header compact and opens the date picker only on demand', async () => {
  await act(async () => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentId="student" studentName="Student" planName="Block" planStartDate="2026-10-19" />))
  click(cell(2,2))
  expect(cell(2,2).querySelector('.block-existing-context,.dayhead-context')).toBeNull()
  expect(cell(2,2).querySelector('input[type="date"]')).toBeNull()
  click(cell(2,2).querySelector('[aria-label="修改本日日期"]')!)
  const date = cell(2,2).querySelector<HTMLInputElement>('input[type="date"]')!
  expect(date.value).toBe('2026-10-30')
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(date, '2026-10-29'); date.dispatchEvent(new Event('change', { bubbles:true })); date.dispatchEvent(new Event('input', { bubbles:true })) })
  expect(host.querySelector('.is-editing [data-day-calendar-label]')?.textContent).toContain('10/29')
  expect(host.querySelector('.is-editing input[type="date"]')).toBeNull()
})


it.each(['en', 'zh-Hant'] as const)('keeps both translated selectors on matching 98px tracks in %s', locale => {
  setLocale(locale)
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/plan-editor/components/block-grid.css', 'utf8')
  document.head.append(style)
  try {
    act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="Student" planName="Block" />))
    click(cell(1,0))
    for (const selector of ['.intensity-controls', '.weight-controls']) {
      const controls = cell(1,0).querySelector<HTMLElement>(selector)!
      expect(getComputedStyle(controls).display).toBe('grid')
      expect(getComputedStyle(controls).gridTemplateColumns).toBe('144px repeat(6, 48px)')
      expect(getComputedStyle(controls.querySelector('select')!).width).toBe('98px')
    }
    const weightMode = cell(1,0).querySelector<HTMLSelectElement>('.weight-controls select')!
    expect(weightMode.selectedOptions[0].textContent).toBe(locale === 'en' ? 'Weight' : '重量')
    const toggle = cell(1,0).querySelector<HTMLButtonElement>('.weight-mode-toggle')!
    expect(getComputedStyle(toggle).whiteSpace).toBe('nowrap')
    const weights = cell(1,0).querySelector('.weight-controls')!
    expect(weights.querySelector('select')).not.toBeNull()
    expect(weights.querySelector('[data-guard-field="weight"]')).not.toBeNull()
  } finally { style.remove() }
})


it.each([3, 10])('wraps all %i per-set RPE and weight boxes in an auto-height edit row', count => {
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/plan-editor/components/block-grid.css', 'utf8')
  document.head.append(style)
  try {
    const weeks = fixture()
    Object.assign(weeks[0].days[0].rows[0], {
      intensity: { mode: 'rpe', value: '8', high: '' }, intensityMode: 'per_set',
      intensityBoxes: Array.from({ length: count }, () => ({ val: '8', empty: false })),
      weightMode: 'per_set', boxes: Array.from({ length: count }, () => ({ val: '120', empty: false })),
    })
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="Student" planName="Block" />))
    click(cell(1,0))
    const row = cell(1,0).querySelector('[data-rowid="w1-0-0"]')!
    for (const field of ['intensity', 'weight']) {
      const controls = row.querySelector<HTMLElement>(`.${field}-controls`)!
      const inputs = row.querySelectorAll<HTMLInputElement>(`[data-guard-field="${field}"]`)
      expect(inputs).toHaveLength(count)
      for (const input of inputs) {
        expect(input.disabled).toBe(false)
        act(() => {
          input.focus()
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, field === 'intensity' ? '9' : '125')
          input.dispatchEvent(new Event('input', { bubbles: true }))
        })
        expect(document.activeElement).toBe(input)
        expect(input.value).toBe(field === 'intensity' ? '9' : '125')
      }
      expect(getComputedStyle(controls).display).toBe('grid')
      expect(row.querySelectorAll('.set-band')).toHaveLength(Math.ceil(count / 6))
      expect([...row.querySelectorAll(`.${field}-controls`)].map(line => line.querySelectorAll('input').length))
        .toEqual(count <= 6 ? [count] : [6, count - 6])
    }
    expect(getComputedStyle(row.querySelector('.exercise-row-main')!).height).toBe('auto')
  } finally { style.remove() }
})

it.each(['date', 'weekday'])('keeps Dx identities after changing a column, then changing its %s again', action => {
  act(() => root.render(<PlanEditor initialWeeks={fixture(1)} weeksCount={1} studentName="Student" planName="Block" planStartDate="2026-10-19" />))
  const changeWeekday = (value: string, column = 0) => {
    click(host.querySelectorAll('.block-column button')[column])
    const select = host.querySelector<HTMLSelectElement>('[aria-label="修改 Dx 星期"]')!
    act(() => { select.value = value; select.dispatchEvent(new Event('change', { bubbles:true })) })
  }
  changeWeekday('3')
  expect([...host.querySelectorAll('.block-column button')].map(button => button.textContent)).toEqual(['周三', '周四', '周五', '周六'])
  // Thursday moved to the second display column; edit that same prescription.
  if (action === 'weekday') changeWeekday('1', 1)
  else {
    click(cell(1,1))
    click(cell(1,1).querySelector('[aria-label="修改本日日期"]')!)
    const date = cell(1,1).querySelector<HTMLInputElement>('input[type="date"]')!
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(date, '2026-10-20'); date.dispatchEvent(new Event('input', { bubbles:true })) })
  }
  // A single-date exception stays under its pattern header; a weekday edit reorders it.
  const moved = cell(1, action === 'date' ? 1 : 0)
  const unchanged = cell(1, action === 'date' ? 0 : 1)
  expect(moved.dataset.dow).toBe('1')
  expect(moved.querySelector('[data-rowid="w1-0-0"]')).not.toBeNull()
  expect(unchanged.dataset.dow).toBe('2')
  expect(unchanged.querySelector('[data-rowid="w1-2-0"]')).not.toBeNull()
})

it('shows only weekdays in column headers and date-ordered Dx on every card and edit header', () => {
  const weeks = fixture()
  weeks[1].days[2].rows = []; weeks[1].days[2].rest = true
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
  expect([...host.querySelectorAll('.block-column button')].map(el => el.textContent)).toEqual(['周一', '周三', '周五', '周六'])
  expect(cell(2,2).querySelector('.block-date')?.textContent).toBe('D2 · 10/30')
  expect(cell(2,3).querySelector('.block-date')?.textContent).toBe('D3 · 10/31')
  click(cell(2,2))
  expect(cell(2,2).querySelector('.block-edit-head')?.textContent).toContain('W2 · D2 周五 10/30')
})

it.each([
  [[2, 3, 5, 8], '周四'],
  [[2, 3, 5], '周四'],
  [[2, 3, 5, 8, 10, 12], '周四'],
] as const)('shows only weekdays for extra columns in a legacy 12-week plan (%s)', (extraWeeks, thursday) => {
  const weeks = hotfixFixture([...extraWeeks])
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={12} studentName="学员" planName="01-12" planStartDate="2026-01-12" />))
  expect([...host.querySelectorAll('.block-column button')].map(el => el.textContent))
    .toEqual(['周一', '周三', thursday, '周五', '周六'])
})

it('clips legacy 12-week column headers to one line and exposes their full labels on hover', () => {
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/plan-editor/components/block-grid.css', 'utf8')
  document.head.append(style)
  try {
    act(() => root.render(<PlanEditor initialWeeks={hotfixFixture()} weeksCount={12} studentName="学员" planName="01-12" planStartDate="2026-01-12" />))
    for (const button of host.querySelectorAll<HTMLButtonElement>('.block-column button')) {
      expect.soft(button.title).toBe(button.textContent)
      expect.soft(getComputedStyle(button).minWidth).toBe('0')
      expect.soft(getComputedStyle(button).maxWidth).toBe('100%')
      const label = getComputedStyle(button.querySelector('span')!)
      expect.soft(label.whiteSpace).toBe('nowrap')
      expect.soft(label.overflow).toBe('hidden')
      expect.soft(label.textOverflow).toBe('ellipsis')
    }
  } finally { style.remove() }
})

it('keeps a data-inferred regular column plain even when fewer than half the weeks train there', () => {
  const weeks = hotfixFixture([])
  for (const week of weeks.slice(4)) Object.assign(week.days[5], { rest: true, rows: [] })
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={12} studentName="学员" planName="01-12" planStartDate="2026-01-12" />))
  expect([...host.querySelectorAll('.block-column button')].map(el => el.textContent))
    .toEqual(['周一', '周三', '周五', '周六'])
})

it('shows only the weekday in English extra-column headers and hover titles', () => {
  setLocale('en')
  act(() => root.render(<PlanEditor initialWeeks={hotfixFixture()} weeksCount={12} studentName="Student" planName="01-12" planStartDate="2026-01-12" />))
  const button = host.querySelectorAll<HTMLButtonElement>('.block-column button')[2]
  expect(button.textContent).toBe('Thu')
  expect(button.title).toBe(button.textContent)
})

it.each([
  ['zh', 1, 0, '1 段视频 · 都看过了'],
  ['zh', 3, 0, '3 段视频 · 都看过了'],
  ['en', 1, 0, '1 video · all watched'],
  ['en', 3, 0, '3 videos · all watched'],
  ['zh', 3, 2, '3 段视频 · 2 段待看 · 点开看'],
  ['en', 1, 1, '1 video · 1 to watch · Open'],
  ['en', 3, 2, '3 videos · 2 to watch · Open'],
] as const)('013 repair 2 labels %s video markers with total=%s pending=%s', (locale, total, pending, hint) => {
  setLocale(locale)
  const weeks = fixture(1)
  const row = weeks[0].days[0].rows[0]
  row.serverRowId = row.id
  const videos = Array.from({ length: total }, (_, i) => ({ id: `video-${i}`, set_log_id: null, plan_exercise_id: row.id,
    content_type: 'video/mp4', size_bytes: 1, filename: 'squat.mp4', created_at: '2026-01-05', logged_at: '2026-01-05',
    viewed_at: i < pending ? null : '2026-01-06',
  }))
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="学员" planName="Block" videos={videos} />))
  const marker = host.querySelector<HTMLElement>(`[data-rowid="${row.id}"] [data-video-marker]`)!
  expect(marker.title).toBe(hint)
  expect(marker.getAttribute('data-hint')).toBe(hint)
  expect(marker.getAttribute('aria-label')).toBe(hint)
  expect(marker.classList.contains(pending ? 'pending' : 'viewed')).toBe(true)
})

it('013 repair 2 keeps completion and video markers beside the final shorthand line', async () => {
  installLocalStorageMock()
  const weeks = fixture(1)
  const day = weeks[0].days[0]
  day.serverDayId = 'logged-day'
  const row = day.rows[0]
  Object.assign(row, { serverRowId: row.id, hasLogs: true, weightMode: 'per_set',
    boxes: Array.from({ length: 10 }, (_, i) => ({ val: String(120 + i * 2.5), empty: false })) })
  const log = { id: 'log', student_id: 'student', plan_exercise_id: row.id, plan_day_id: 'logged-day', exercise_id: 'sq', set_index: 0, weight_kg: '120', reps: 3, rpe: '8', coach_rpe: null, completed: true, failed: false, assumed: false, adhoc: false, logged_date: '2026-01-05', logged_at: '2026-01-05' }
  api.logs.mockResolvedValue([
    ...Array.from({ length: 10 }, (_, i) => ({ ...log, id: `log-${i}`, set_index: i, weight_kg: String(120 + i * 2.5) })),
    { ...log, id: 'added-log', plan_exercise_id: null, exercise_id: 'curl', adhoc: true },
  ])
  const video = { id: 'video', set_log_id: 'log-0', plan_exercise_id: row.id, content_type: 'video/mp4', size_bytes: 1, filename: 'squat.mp4', created_at: '2026-01-05', logged_at: '2026-01-05', viewed_at: null }
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/plan-editor/components/block-grid.css', 'utf8')
  document.head.append(style)
  try {
    await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="学员" planName="Block" planStartDate="2026-01-05"
      videos={[video, { ...video, id: 'added-video', set_log_id: 'added-log', plan_exercise_id: null }]} />))
    const checkLayout = (brick: Element, actual: boolean) => {
      const summary = brick.querySelector('.block-brick-summary')
      expect(summary).not.toBeNull()
      const code = summary!.querySelector('code')!
      const status = summary!.querySelector('.block-brick-status')!
      expect(status.textContent).toContain('✓')
      expect(status.querySelector('[data-video-marker]')).not.toBeNull()
      expect(code.textContent).not.toContain('✓')
      expect(getComputedStyle(summary!).display).toBe('flex')
      expect(getComputedStyle(summary!).flexWrap).toBe('nowrap')
      expect(getComputedStyle(summary!).alignItems).toBe('flex-end')
      expect(getComputedStyle(summary!).minWidth).toBe('0')
      expect(getComputedStyle(status).flexShrink).toBe('0')
      expect(getComputedStyle(status).whiteSpace).toBe('nowrap')
      expect(getComputedStyle(code).whiteSpace).toBe(actual ? 'normal' : 'nowrap')
      if (!actual) expect(getComputedStyle(code).textOverflow).toBe('ellipsis')
    }
    expect(host.querySelector('[data-rowid="w1-0-2"] code')?.textContent).toBe('1×3 · 120')
    checkLayout(host.querySelector(`[data-rowid="${row.id}"]`)!, true)
    checkLayout(host.querySelector('[data-student-added="curl"]')!, true)
  } finally { style.remove() }
})

it('lets long per-set bricks wrap below a six-character name without losing hover text', () => {
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/plan-editor/components/block-grid.css', 'utf8')
  document.head.append(style)
  try {
    act(() => root.render(<PlanEditor initialWeeks={hotfixFixture()} weeksCount={12} studentName="学员" planName="01-12" planStartDate="2026-01-12" />))
    for (const [id, name, shorthand] of [
      ['w1-0-0', '宽握距罗马尼亚硬拉', '4×3 · 92.5/82.5/82.5/82.5'],
      ['w1-0-1', '弹力带辅助引体向上', '4×12 @6/7/8/8'],
      ['w1-0-2', '动作3', '1×3 · 120'],
    ]) {
      const brick = host.querySelector<HTMLElement>(`.block-brick[data-rowid="${id}"]`)!
      expect.soft(brick.title).toBe(`${name} ${shorthand}`)
      expect.soft(brick.querySelector('span')?.textContent).toBe(name)
      expect.soft(brick.querySelector('span')?.hasAttribute('title')).toBe(false)
      expect.soft(brick.querySelector('code')?.textContent).toBe(shorthand)
      const layout = getComputedStyle(brick)
      expect.soft(layout.flexWrap).toBe('wrap')
      expect.soft(layout.height).toBe('auto')
      expect.soft(layout.minHeight).toBe('24px')
      expect.soft(layout.rowGap).toBe('0')
      const nameStyle = getComputedStyle(brick.querySelector('span')!)
      expect.soft(nameStyle.minWidth).toBe('min(6em, 100%)')
      expect.soft(nameStyle.flexGrow).toBe('1')
      const shorthandStyle = getComputedStyle(brick.querySelector('code')!)
      expect.soft(shorthandStyle.flexShrink).toBe('1')
      expect.soft(shorthandStyle.marginLeft).toBe('auto')
      expect.soft(shorthandStyle.textAlign).toBe('right')
      for (const textStyle of [nameStyle, shorthandStyle]) {
        expect.soft(textStyle.maxWidth).toBe('100%')
        expect.soft(textStyle.whiteSpace).toBe('nowrap')
        expect.soft(textStyle.overflow).toBe('hidden')
        expect.soft(textStyle.textOverflow).toBe('ellipsis')
      }
    }
  } finally { style.remove() }
})

it('inserts Thursday from the W2 gap as a selected empty card and keeps other weeks blank and numbered', async () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
  const gap = host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!
  expect(gap).not.toBeNull()
  click(gap)
  const choices = [...host.querySelectorAll('[role="menuitem"][data-insert-date]')]
  expect(choices.map(el => el.getAttribute('data-insert-date'))).toEqual(['2026-10-29'])
  click(choices[0])
  expect(host.querySelectorAll('.block-column')[2].textContent).toBe('周四')
  expect(host.querySelector('.is-editing')).toBeNull()
  expect(cell(2,2).classList.contains('is-selected')).toBe(true)
  expect(cell(2,2).querySelector('.block-date')?.textContent).toBe('D3 · 10/29')
  expect(cell(2,2).querySelector('.block-empty svg')).not.toBeNull()
  expect(cell(2,2).querySelectorAll('.exrow')).toHaveLength(0)
  expect(cell(2,4).querySelector('.block-date')?.textContent).toBe('D5 · 10/31')
  for (const w of [1,3,4]) {
    expect(cell(w,2).textContent).toBe('')
    expect(cell(w,2).querySelector('.block-empty')).toBeNull()
    expect(cell(w,4).querySelector('.block-date')?.textContent).toMatch(/^D4 · /)
  }
  expect(host.querySelector('[data-insert-week="2"][data-insert-before="4"]')).toBeNull()
})

it('opens the newly inserted empty card for editing only when clicked', () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
  click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!)
  click(host.querySelector('[data-insert-date="2026-10-29"]')!)
  expect(host.querySelector('.is-editing')).toBeNull()
  click(cell(2,2))
  expect(host.querySelectorAll('.is-editing')).toHaveLength(1)
  expect(cell(2,2).classList.contains('is-editing')).toBe(true)
  expect(cell(2,2).querySelector('.block-edit-head')?.textContent).toContain('W2 · D3 周四 10/29')
  expect(cell(2,2).querySelectorAll('.exrow')).toHaveLength(0)
})

it('confirms whole-day deletion, renumbers, collapses the extra column, and restores it with undo', async () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
  click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!)
  click(host.querySelector('[data-insert-date="2026-10-29"]')!)
  await key('Escape'); click(cell(2,2)); await key('Delete')
  expect(promptText()).toBe('删除 W2 · D3（周四 10/29）及其中 0 个动作？')
  await answerPrompt(false)
  expect(host.querySelectorAll('.block-column')).toHaveLength(5)
  await key('Delete')
  await answerPrompt(true)
  expect(host.querySelectorAll('.block-column')).toHaveLength(4)
  expect(cell(2,2).querySelector('.block-date')?.textContent).toBe('D3 · 10/30')
  await key('z', true)
  expect(host.querySelectorAll('.block-column')).toHaveLength(5)
  expect(cell(2,2).querySelector('.block-date')?.textContent).toBe('D3 · 10/29')
})

it.each([false, true])('removes an inserted extra column on undo and restores it only on redo (saved=%s)', async savedFirst => {
  vi.useFakeTimers()
  try {
    const onSave = vi.fn(async (weeks: Week[]) => {
      const saved = structuredClone(weeks)
      saved[1].days[3].serverDayId = 'inserted-thursday'
      return { changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: saved }
    })
    act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" onSave={onSave} />))
    click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!)
    click(host.querySelector('[data-insert-date="2026-10-29"]')!)
    expect(host.querySelectorAll('.block-column')).toHaveLength(5)
    if (savedFirst) await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave).toHaveBeenCalledTimes(savedFirst ? 1 : 0)
    await key('Escape')
    await key('z', true)
    expect(host.querySelectorAll('.block-column')).toHaveLength(4)
    await key('y', true)
    expect(host.querySelectorAll('.block-column')).toHaveLength(5)
    expect(cell(2,2).querySelector('.block-date')?.textContent).toBe('D3 · 10/29')
  } finally { vi.useRealTimers() }
})

it('ignores stale extra weekdays after saving an insertion, undoing it, and remounting', async () => {
  const storage = installLocalStorageMock()
  vi.useFakeTimers()
  try {
    let saved = fixture()
    const onSave = vi.fn(async (weeks: Week[], _start?: string | null, _past?: boolean, _progress?: unknown, deleted?: readonly string[]) => {
      saved = structuredClone(weeks)
      if (!saved[1].days[3].rest) saved[1].days[3].serverDayId = 'inserted-thursday'
      // The save adapter retains a server empty day without explicit deletion.
      else if (!deleted?.includes('inserted-thursday')) Object.assign(saved[1].days[3], { rest: false, serverDayId: 'inserted-thursday' })
      return { changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: saved }
    })
    const render = (key: string) => root.render(<PlanEditor key={key} currentPlanId="card-e-undo" initialWeeks={saved} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" onSave={onSave} />)
    act(() => render('original'))
    click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!)
    click(host.querySelector('[data-insert-date="2026-10-29"]')!)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(saved[1].days[3].rest).toBe(false)
    await key('Escape'); await key('z', true)
    expect.soft(host.querySelectorAll('.block-column')).toHaveLength(4)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave).toHaveBeenCalledTimes(2)
    expect.soft(onSave.mock.calls[1][4]).toEqual(['inserted-thursday'])
    expect(saved[1].days[3].rest).toBe(true)
    act(() => render('reopened'))
    expect(host.querySelectorAll('.block-column')).toHaveLength(4)
  } finally {
    storage.clear()
    vi.useRealTimers()
  }
})

it('retains all pending insertion removals across consecutive undo and redo before saving', async () => {
  vi.useFakeTimers()
  try {
    let saved = fixture()
    const live = new Set<number>()
    const onSave = vi.fn(async (weeks: Week[], _start?: string | null, _past?: boolean, _progress?: unknown, deleted?: readonly string[]) => {
      saved = structuredClone(weeks)
      for (const dow of [1, 3]) {
        const day = saved[1].days[dow]
        if (!day.rest) live.add(dow)
        else if (deleted?.includes(`inserted-${dow}`)) live.delete(dow)
        if (live.has(dow)) Object.assign(day, { rest: false, serverDayId: `inserted-${dow}` })
      }
      return { changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: saved }
    })
    const render = (key: string) => root.render(<PlanEditor key={key} initialWeeks={saved} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" onSave={onSave} />)
    act(() => render('original'))
    click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!)
    click(host.querySelector('[data-insert-date="2026-10-29"]')!)
    await key('Escape')
    click(host.querySelector('[data-insert-week="2"][data-insert-before="0"] button')!)
    click(host.querySelector('[data-insert-date="2026-10-27"]')!)
    await key('Escape')
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(host.querySelectorAll('.block-column')).toHaveLength(6)
    await key('z', true); await key('z', true)
    expect(host.querySelectorAll('.block-column')).toHaveLength(4)
    await key('y', true)
    expect(host.querySelectorAll('.block-column')).toHaveLength(5)
    await key('z', true)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect.soft([...onSave.mock.calls[1][4] ?? []].sort()).toEqual(['inserted-1', 'inserted-3'])
    expect.soft([...live]).toEqual([])
    act(() => render('reopened'))
    expect(host.querySelectorAll('.block-column')).toHaveLength(4)
  } finally { vi.useRealTimers() }
})

it('disables whole-day deletion with logs but keeps clear-day and brick deletion separate', async () => {
  const weeks = fixture()
  weeks[0].days[0].rows[0].hasLogs = true
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
  act(() => cell(1,0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
  const remove = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(b => b.textContent === '删除这天')!
  expect(remove).toBeDefined()
  expect(remove.disabled).toBe(true)
  expect(remove.title).toBe('已有打卡记录，不能删除')
  click(cell(1,0)); await key('Delete')
  expect(promptDialog()).toBeNull()
  expect(cell(1,0).querySelectorAll('.exrow')).toHaveLength(4)
  await key('Escape')
  click(cell(2,0).querySelector('[data-rowid="w2-0-1"]')!)
  click(cell(2,0).querySelector('[data-rowid="w2-0-2"]')!, { metaKey: true })
  await key('Delete')
  expect(cell(2,0).querySelectorAll('[data-rowid]')).toHaveLength(2)
  expect(cell(2,0).querySelector('.block-date')?.textContent).toBe('D1 · 10/26')
  act(() => cell(2,0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
  click([...host.querySelectorAll('[role="menuitem"]')].find(b => b.textContent === '清空本日')!)
  expect(cell(2,0).querySelectorAll('[data-rowid]')).toHaveLength(0)
  expect(cell(2,0).querySelector('.block-date')?.textContent).toBe('D1 · 10/26')
})

it('lists only available start/end dates, reuses a pattern column, and hides insertion in read-only mode', async () => {
  const weeks = fixture()
  weeks[1].days[0].rows = []; weeks[1].days[0].rest = true
  act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
  click(host.querySelector('[data-insert-week="2"][data-insert-before="start"] button')!)
  expect([...host.querySelectorAll('[data-insert-date]')].map(el => el.getAttribute('data-insert-date'))).toEqual(['2026-10-26','2026-10-27'])
  click(host.querySelector('[data-insert-date="2026-10-26"]')!)
  expect(host.querySelectorAll('.block-column')).toHaveLength(4)
  expect(cell(2,0).querySelector('.block-date')?.textContent).toBe('D1 · 10/26')
  await key('Escape')
  click(host.querySelector('[data-insert-week="2"][data-insert-before="5"] button')!)
  expect([...host.querySelectorAll('[data-insert-date]')].map(el => el.getAttribute('data-insert-date'))).toEqual(['2026-11-01'])
  click(host.querySelector('[data-insert-date="2026-11-01"]')!)
  expect(cell(2,4).querySelector('.block-date')?.textContent).toBe('D5 · 11/1')
  act(() => root.render(<PlanEditor key="readonly" initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" readOnly />))
  expect(host.querySelector('[data-insert-week]')).toBeNull()
})

it('shows gap and empty-cell plus signs without hover, but hides both in read-only plans', () => {
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/plan-editor/components/block-grid.css', 'utf8')
  document.head.append(style)
  try {
    const weeks = fixture()
    Object.assign(weeks[1].days[0], { rest: true, rows: [] })
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
    const gaps = host.querySelectorAll<HTMLElement>('.block-insert-gap > button')
    expect(gaps.length).toBeGreaterThan(0)
    const empty = cell(2,0).querySelector<HTMLElement>('.block-empty')!
    expect(empty).not.toBeNull()
    for (const plus of [...gaps, empty]) {
      const css = getComputedStyle(plus)
      expect.soft(css.opacity).toBe('1')
      expect.soft(css.display).not.toBe('none')
      expect.soft(css.visibility).not.toBe('hidden')
      expect.soft(css.color).toBe('rgb(156, 163, 175)')
    }
    for (const button of gaps) {
      const css = getComputedStyle(button)
      expect.soft(css.width).toBe('18px')
      expect.soft(css.height).toBe('18px')
      expect.soft(css.boxSizing).toBe('border-box')
      expect.soft(css.borderRadius).toBe('50%')
      expect.soft(css.borderColor).toBe('rgb(156, 163, 175)')
      // The button stays in the existing gutter; the card's 11px padding
      // keeps its small edge overlap clear of the content.
      const gutter = getComputedStyle(button.parentElement!)
      expect.soft(gutter.width).toBe('14px')
      expect.soft(gutter.marginLeft).toBe('-12px')
    }
    act(() => root.render(<PlanEditor key="readonly-plus" initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" readOnly />))
    expect(host.querySelector('.block-insert-gap,.block-empty')).toBeNull()
  } finally { style.remove() }
})

it('centers SVG plus signs in insertion buttons and empty cells', () => {
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/plan-editor/components/block-grid.css', 'utf8')
  document.head.append(style)
  try {
    const weeks = fixture()
    Object.assign(weeks[1].days[0], { rest: true, rows: [] })
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" />))
    const button = host.querySelector<HTMLElement>('.block-insert-gap > button')!
    const empty = cell(2,0).querySelector<HTMLElement>('.block-empty')!
    for (const [plus, size] of [[button, '10'], [empty, '23']] as const) {
      const svg = plus.querySelector('svg')
      expect.soft(svg).not.toBeNull()
      expect.soft(plus.textContent).not.toContain('＋')
      expect.soft(svg?.getAttribute('width')).toBe(size)
      expect.soft(svg?.getAttribute('height')).toBe(size)
      expect.soft(svg?.getAttribute('aria-hidden')).toBe('true')
      expect.soft(svg?.getAttribute('stroke')).toBe('currentColor')
      const css = getComputedStyle(plus)
      expect.soft(css.display).toBe('flex')
      expect.soft(css.alignItems).toBe('center')
      expect.soft(css.justifyContent).toBe('center')
      expect.soft(css.lineHeight).toBe('0')
    }
  } finally { style.remove() }
})

it('labels insertion, weekday columns, delete confirmation and locked deletion in English', async () => {
  setLocale('en')
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="Student" planName="Block" planStartDate="2026-10-19" />))
  click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] [aria-label="Insert training day"]')!)
  click(host.querySelector('[data-insert-date="2026-10-29"]')!)
  expect(host.querySelectorAll('.block-column')[2].textContent).toBe('Thu')
  await key('Escape')
  act(() => cell(2,2).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
  click([...host.querySelectorAll('[role="menuitem"]')].find(el => el.textContent === 'Delete day')!)
  expect(promptText()).toBe('Delete W2 · D3 (Thu Oct 29) and its 0 exercises?')
  await answerPrompt(true)
  expect(host.querySelectorAll('.block-column')).toHaveLength(4)
})

it.each(['insert','delete'])('keeps published %s local until Update plan and reopens the saved structure', async action => {
  vi.useFakeTimers()
  try {
    let saved = fixture()
    const onSave = vi.fn(async (weeks: Week[]) => {
      saved = structuredClone(weeks)
      return { changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: saved }
    })
    act(() => root.render(<PlanEditor initialWeeks={saved} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" initialPublished onSave={onSave} />))
    if (action !== 'delete') {
      click(cell(1,0).querySelector('[data-rowid]')!)
      await key('c', true)
      click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!)
      click(host.querySelector('[data-insert-date="2026-10-29"]')!)
      if (action === 'insert') await key('v', true)
    } else {
      click(cell(2,1)); await key('Delete')
      await answerPrompt(true)
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(host.querySelector('.block-topbar')?.textContent).toContain('有未推送修改')
    expect(onSave).not.toHaveBeenCalled()
    await act(async () => { [...host.querySelectorAll('button')].find(button => button.textContent?.includes('更新计划'))!.click() })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(saved[1].days[3].rows.length).toBe(action === 'insert' ? 1 : 0)
    expect(saved[1].days[2].rows.length).toBe(action !== 'delete' ? 4 : 0)
    act(() => root.render(<PlanEditor key="reopen" initialWeeks={saved} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" initialPublished onSave={onSave} />))
    const card = host.querySelector(`[data-block-week="2"][data-dow="${action !== 'delete' ? 3 : 4}"]`)!
    expect(card.querySelector('.block-date')?.textContent).toBe(action !== 'delete' ? 'D3 · 10/29' : 'D2 · 10/30')
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave).toHaveBeenCalledTimes(1)
  } finally { vi.useRealTimers() }
})

it('autosaves a draft empty-day insertion and deletion through the existing save callback', async () => {
  vi.useFakeTimers()
  try {
    const onSave = vi.fn(async (weeks: Week[]) => ({ changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: structuredClone(weeks) }))
    act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" onSave={onSave} />))
    click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!)
    click(host.querySelector('[data-insert-date="2026-10-29"]')!)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][0][1].days[3]).toMatchObject({ rest: false, rows: [] })
    await key('Delete')
    await answerPrompt(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(onSave.mock.calls[1][0][1].days[3]).toMatchObject({ rest: true, rows: [] })
    expect(host.querySelectorAll('.block-column')).toHaveLength(4)
  } finally { vi.useRealTimers() }
})


it.each([[false, 'zh'], [true, 'zh'], [false, 'en'], [true, 'en']] as const)('delivers scheduled sessions and retains empty training days (published=%s, locale=%s)', async (published, locale) => {
  vi.useFakeTimers()
  try {
    setLocale(locale)
    const onSave = vi.fn(async (weeks: Week[]) => ({ changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: structuredClone(weeks) }))
    const onPublish = vi.fn().mockResolvedValue(undefined)
    act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" initialPublished={published} onSave={onSave} onPublish={onPublish} />))
    for (const week of [2,3]) {
      click(host.querySelector(`[data-insert-week="${week}"][data-insert-before="2"] button`)!)
      click(host.querySelector(`[data-insert-date="2026-${week === 2 ? '10-29' : '11-05'}"]`)!)
    }
    await act(async () => { click(host.querySelector('.block-primary')!) })
    expect(promptDialog()).toBeNull()
    expect(onSave).toHaveBeenCalledOnce()
    expect(onPublish).toHaveBeenCalledTimes(published ? 0 : 1)
    expect(onSave.mock.lastCall![0][1].days[3]).toMatchObject({ rest: false, rows: [] })
    expect([...host.querySelectorAll('button')].some(button => button.textContent?.includes(locale === 'zh' ? '处待核对' : 'to review'))).toBe(false)
  } finally { vi.useRealTimers() }
})

it.each([false, true])('requires at least one scheduled session even when a rest day retains exercises (published=%s)', async published => {
  const weeks = fixture(1)
  for (const day of weeks[0].days) {
    if (day.dow === 0) Object.assign(day, { dayType: 'rest', rest: true })
    else Object.assign(day, { dayType: 'training', rest: false, rows: [] })
  }
  const onPublish = vi.fn(), onSave = vi.fn()
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="学员" planName="计划" initialPublished={published} onSave={onSave} onPublish={onPublish} />))
  await act(async () => { click(host.querySelector('.block-primary')!) })
  expect(promptText()).toBe('请至少为一个训练日排好动作和组数，再提交给学员。')
  expect(onPublish).not.toHaveBeenCalled()
  expect(onSave).not.toHaveBeenCalled()
})

it.each(['Delete', 'menu'])('passes only explicitly deleted server IDs to saving, with undo/redo (%s)', async gesture => {
  vi.useFakeTimers()
  try {
    const weeks = fixture()
    weeks[1].days[3] = { ...weeks[1].days[3], rest: false, serverDayId: 'empty-server' }
    const onSave = vi.fn(async (weeks: Week[], _start?: string | null, _past?: boolean, _progress?: unknown, _deleted?: readonly string[]) => ({ changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: structuredClone(weeks) }))
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" onSave={onSave} />))
    const empty = host.querySelector('[data-block-week="2"][data-dow="3"]')!
    if (gesture === 'Delete') { click(empty); await key('Delete') }
    else {
      act(() => empty.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
      click([...host.querySelectorAll('[role="menuitem"]')].find(button => button.textContent === '删除这天')!)
    }
    await answerPrompt(true)
    await key('z', true)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave.mock.calls[0][4]).toEqual([])
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey: true, bubbles: true })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave.mock.calls[1][4]).toEqual(['empty-server'])
  } finally { vi.useRealTimers() }
})

it('keeps explicit deletion intent through save, undo/save with a new server ID, and redo/save', async () => {
  vi.useFakeTimers()
  try {
    const weeks = fixture()
    weeks[1].days[3] = { ...weeks[1].days[3], rest: false, serverDayId: 'empty-server' }
    const onSave = vi.fn(async (weeks: Week[], _start?: string | null, _past?: boolean, _progress?: unknown, _deleted?: readonly string[]) => {
      const saved = structuredClone(weeks)
      saved[1].days[3].serverDayId = saved[1].days[3].rest ? null : `restored-empty-${onSave.mock.calls.length}`
      return { changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: saved }
    })
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" onSave={onSave} />))
    click(host.querySelector('[data-block-week="2"][data-dow="3"]')!)
    await key('Delete')
    await answerPrompt(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave.mock.calls[0][4]).toEqual(['empty-server'])
    for (let cycle = 0; cycle < 2; cycle++) {
      await key('z', true)
      await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
      expect(onSave.mock.calls[cycle * 2 + 1][4]).toEqual([])
      await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey: true, bubbles: true })) })
      await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
      expect(onSave.mock.calls[cycle * 2 + 2][4]).toEqual([`restored-empty-${cycle * 2 + 2}`])
    }
  } finally { vi.useRealTimers() }
})

it.each([true, false])('deletes a new explicit rest day when its save returns before confirmation=%s', async saveFirst => {
  vi.useFakeTimers()
  try {
    const weeks = fixture(1)
    weeks[0].days[2].rows = []
    let finish!: () => void
    const onSave = vi.fn(async (snapshot: Week[], _start?: string | null, _past?: boolean, _progress?: unknown, _deleted?: readonly string[]) => {
      const saved = structuredClone(snapshot)
      if (onSave.mock.calls.length === 1) {
        saved[0].days[2].serverDayId = 'rest-id'
        await new Promise<void>(resolve => { finish = resolve })
      }
      return { changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: saved }
    })
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="学员" planName="计划"
      planStartDate="2026-10-19" restDaysEnabled onSave={onSave} />))
    act(() => cell(1, 2).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
    click([...host.querySelectorAll('[role="menuitem"]')].find(button => button.textContent === '设为休息日')!)
    await act(async () => vi.advanceTimersByTimeAsync(1600))
    expect(onSave.mock.calls[0][0][0].days[2].dayType).toBe('rest')
    click(cell(1, 2))
    await key('Delete')
    if (saveFirst) await act(async () => finish())
    await answerPrompt(true)
    if (!saveFirst) await act(async () => finish())
    await act(async () => vi.advanceTimersByTimeAsync(1600))
    expect(onSave.mock.calls[1]?.[4]).toEqual(['rest-id'])
  } finally { vi.useRealTimers() }
})

it.each(['Delete', 'undo', 'delayed Delete', 'delayed week copy'])('binds a new server ID to an explicit %s made while the empty-day autosave is in flight', async gesture => {
  vi.useFakeTimers()
  try {
    let finish!: (value: { changedDays: number; skippedRows: number; degradedRows: number; weeks: Week[] }) => void
    const onSave = vi.fn(async (weeks: Week[], _start?: string | null, _past?: boolean, _progress?: unknown, _deleted?: readonly string[]) => {
      if (onSave.mock.calls.length === 1) return new Promise<{ changedDays: number; skippedRows: number; degradedRows: number; weeks: Week[] }>(resolve => { finish = resolve })
      return { changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: structuredClone(weeks) }
    })
    act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" onSave={onSave} />))
    click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!)
    click(host.querySelector('[data-insert-date="2026-10-29"]')!)
    await act(async () => { await vi.advanceTimersByTimeAsync(1600) })
    expect(onSave).toHaveBeenCalledTimes(1)
    if (gesture === 'undo') { await key('Escape'); await key('z', true) }
    else if (gesture === 'delayed week copy') {
      const header = host.querySelector<HTMLElement>('[data-wnum="1"] .block-week-label')!
      act(() => header.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
      click(header.querySelector('[aria-label="复制到下一周"]')!)
    } else {
      await key('Delete')
      if (gesture === 'Delete') await answerPrompt(true)
    }
    const saved = structuredClone(onSave.mock.calls[0][0])
    saved[1].days[3].serverDayId = 'new-empty-id'
    await act(async () => { finish({ changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: saved }); await vi.advanceTimersByTimeAsync(4000) })
    if (gesture.startsWith('delayed')) {
      await answerPrompt(true)
      await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    }
    expect(onSave.mock.calls[1][4]).toEqual(['new-empty-id'])
    expect(host.querySelector('[data-block-week="2"][data-dow="3"]')).toBeNull()
  } finally { vi.useRealTimers() }
})

it.each(['replacement-empty', 'old-empty'])('does not transfer an old Delete action to a newly inserted empty day at the same date (%s)', async savedId => {
  vi.useFakeTimers()
  try {
    const weeks = fixture()
    weeks[1].days[3] = { ...weeks[1].days[3], rest: false, serverDayId: 'old-empty' }
    const onSave = vi.fn(async (weeks: Week[], _start?: string | null, _past?: boolean, _progress?: unknown, _deleted?: readonly string[]) => {
      const saved = structuredClone(weeks)
      if (!saved[1].days[3].rest) saved[1].days[3].serverDayId = savedId
      return { changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: saved }
    })
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={4} studentName="学员" planName="计划" planStartDate="2026-10-19" onSave={onSave} />))
    click(host.querySelector('[data-block-week="2"][data-dow="3"]')!)
    await key('Delete')
    await answerPrompt(true)
    click(host.querySelector('[data-insert-week="2"][data-insert-before="2"] button')!)
    click(host.querySelector('[data-insert-date="2026-10-29"]')!)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    click(host.querySelector('[data-block-week="2"][data-dow="3"]')!)
    click(host.querySelector('[data-block-week="2"][data-dow="3"] [data-day-calendar-label]')!)
    const date = host.querySelector<HTMLInputElement>('.is-editing input[type="date"]')!
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(date, '2026-10-27'); date.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(onSave.mock.calls[1][4]).not.toContain(savedId)
  } finally { vi.useRealTimers() }
})


it('toggles 力竭 in the edit card and shows it in the shorthand without a 待填全 issue', async () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture(1)} weeksCount={1} studentName="学员" planName="计划" />))
  click(cell(1, 0))
  const repsCell = () => cell(1, 0).querySelector('[data-rowid="w1-0-0"] [data-c="reps"]')!
  const toggle = () => repsCell().querySelector<HTMLButtonElement>('button')!
  expect(toggle()?.textContent).toBe('力竭')
  click(toggle())
  expect(toggle().getAttribute('aria-pressed')).toBe('true')
  expect(repsCell().querySelector<HTMLInputElement>('input')?.value).toBe('力竭')
  expect(repsCell().querySelector<HTMLInputElement>('input')?.disabled).toBe(true)
  expect(cell(1, 0).querySelector('[data-rowid="w1-0-0"]')?.textContent).not.toContain('待填全')
  await key('Escape')
  expect(cell(1, 0).querySelector('[data-rowid="w1-0-0"]')?.textContent).toContain('1×力竭')
  click(cell(1, 0)); click(toggle())
  const input = repsCell().querySelector<HTMLInputElement>('input')!
  expect(toggle().getAttribute('aria-pressed')).toBe('false')
  expect(input.disabled).toBe(false)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '8')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await key('Escape')
  expect(cell(1, 0).querySelector('[data-rowid="w1-0-0"]')?.textContent).toContain('1×8')
})

it.each([
  { label: 'absent', stored: null },
  { label: 'out of order', stored: [5, 6, 1, 2] },
  { label: 'already ordered', stored: [1, 2, 5, 6] },
])('renders the reported October dates in calendar order with $label settings', ({ stored }) => {
  const storage = installLocalStorageMock()
  if (stored) storage.setItem('meetpr.plan-editor.weekdays.column-order', JSON.stringify(stored))
  const weeks = relabelWeeksForStartDate(fixture(3).map((week, index) => ({ ...week,
    days: week.days.map(day => ({ ...day, rest: !(index === 0 ? [5, 6] : [1, 2, 5, 6]).includes(day.dow),
      rows: (index === 0 ? [5, 6] : [1, 2, 5, 6]).includes(day.dow)
        ? [{ ...week.days[0].rows[0], id: `order-${week.num}-${day.dow}` }] : [] })),
  })), '2026-10-26')
  const before = JSON.stringify(weeks)
  const onSave = vi.fn()
  act(() => root.render(<PlanEditor currentPlanId="column-order" initialWeeks={weeks} weeksCount={3} studentName="学员" planName="列顺序" planStartDate="2026-10-26" onSave={onSave} />))
  const headers = [...host.querySelectorAll('.block-column button')].map(el => el.textContent)
  const dates = [1, 2, 3].map(w => [...host.querySelectorAll(`[data-block-week="${w}"] .block-date > span:first-child`)].map(el => el.textContent))
  expect.soft(headers).toEqual(['周二', '周三', '周六', '周日'])
  expect.soft(dates).toEqual([
    ['10/27', '10/28', 'D1 · 10/31', 'D2 · 11/1'],
    ['D1 · 11/3', 'D2 · 11/4', 'D3 · 11/7', 'D4 · 11/8'],
    ['D1 · 11/10', 'D2 · 11/11', 'D3 · 11/14', 'D4 · 11/15'],
  ])
  expect(JSON.stringify(weeks)).toBe(before)
  expect(onSave).not.toHaveBeenCalled()
})

it('hides insert-day controls across the expanded week until the day is collapsed', async () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="Block" planStartDate="2026-10-19" />))
  expect(host.querySelectorAll('[data-insert-week="1"] button').length).toBeGreaterThan(0)
  click(cell(1, 0))
  expect(host.querySelectorAll('[data-insert-week="1"] button')).toHaveLength(0)
  expect(host.querySelectorAll('[data-insert-week="2"] button').length).toBeGreaterThan(0)
  await key('Escape')
  expect(host.querySelectorAll('[data-insert-week="1"] button').length).toBeGreaterThan(0)
})

it('keeps the expanded day open while a mouse selects bodyweight from the weight popup', () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="学员" planName="Block" planStartDate="2026-10-19" />))
  click(cell(1, 0))
  const menu = cell(1, 0).querySelector<HTMLSelectElement>('[aria-label="重量模式"]')!
  act(() => { menu.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })) })
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(el => el.textContent === '自重')!
  expect(option).toBeDefined()
  act(() => { option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })) })
  expect(host.querySelector('.daygrid')).not.toBeNull()
  expect(option.isConnected).toBe(true)
  act(() => { option.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); option.click() })
  expect(cell(1, 0).querySelector<HTMLSelectElement>('[aria-label="重量模式"]')?.value).toBe('bodyweight')
  expect(document.querySelector('[role="listbox"]')).toBeNull()
})

it('switches rest cells in the seven-day grid and restores their bricks with continuous D numbers', () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture(1)} weeksCount={1} studentName="学员" planName="休息日" planStartDate="2026-10-19" restDaysEnabled />))
  expect(host.querySelectorAll('[data-block-week]')).toHaveLength(7)
  act(() => cell(1, 2).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
  const rest = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(button => button.textContent === '设为休息日')!
  click(rest)
  expect(cell(1, 2).textContent).toContain('已保留 4 个动作')
  expect(cell(1, 2).querySelector('.block-brick')).toBeNull()
  expect(cell(1, 4).getAttribute('aria-label')).toBe('W1 D2')
  click(cell(1, 2).querySelector('button[data-day-menu]')!)
  click([...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(button => button.textContent === '设为训练日')!)
  expect(cell(1, 2).querySelectorAll('.block-brick')).toHaveLength(4)
  expect(cell(1, 4).getAttribute('aria-label')).toBe('W1 D3')
})

it('121 shows group progress and distinguishes system-filled prescriptions from imported actuals', async () => {
  installLocalStorageMock()
  const weeks = fixture(1)
  for (const day of weeks[0].days.filter(day => day.rows.length)) {
    day.serverDayId = `day-${day.dow}`
    day.rows.forEach(row => { row.serverRowId = row.id })
  }
  const day = weeks[0].days[2]
  const row = day.rows[0]
  day.rows = [row]
  Object.assign(row, { hasLogs: true, serverRowId: row.id, weightMode: 'per_set',
    boxes: ['120', '130'].map(val => ({ val, empty: false })),
    intensity: { mode: 'rpe', value: '7', high: '' } })
  const log = { id: 'import', plan_exercise_id: row.id, set_index: 0, weight_kg: '110', reps: 4,
    rpe: '9', completed: true, failed: false, assumed: true, logged_date: '2026-01-05', logged_at: '2026-01-05T12:00:00Z' }
  // One prescription straddles the plan start. The first GET only sees the filled set.
  api.logs.mockImplementation(async (_id, from) => from === '1970-01-01'
    ? [{ ...log, logged_date: '2026-01-04', logged_at: '2026-01-04T12:00:00Z' }]
    : [{ ...log, id: 'fill', set_index: 1, filled_by: 'hold' }])
  const draft = structuredClone(weeks)
  draft[0].days[2].rows.push({ ...row, id: 'unsaved', serverRowId: null, hasLogs: false })
  await act(async () => root.render(<PlanEditor initialServerWeeks={weeks} initialWeeks={draft} weeksCount={1} studentId="student"
    studentName="学员" planName="Block" planStartDate="2026-01-05" />))
  expect(cell(1, 0).querySelector('.block-date')?.textContent).toContain('未练')
  expect(cell(1, 1).querySelector('.block-date')?.textContent).toContain('全部完成')
  expect(cell(1, 2).querySelector('.block-date')?.textContent).not.toContain('未练')
  expect(cell(1, 1).querySelector('[title="系统补齐"]')?.textContent).toBe('130')
  click(cell(1, 1))
  const weight = cell(1, 1).querySelector('[data-actuals="combined"]')!
  expect(weight.querySelector('.system-filled[title="系统补齐"]')?.textContent).toBe('130×3@7')
  expect(weight.querySelector('.tone-off')?.textContent).toBe('110×4@9')
})

it.each([
  { visibleWidth: 1680, visibleHeight: 1000, left: 120, right: 325, expectedX: 120, expectedWidth: 944, expectedHeight: 700 },
  { visibleWidth: 1440, visibleHeight: 860, left: 1100, right: 1305, expectedX: 361, expectedWidth: 944, expectedHeight: 700 },
  { visibleWidth: 820, visibleHeight: 580, left: 450, right: 655, expectedX: 14, expectedWidth: 792, expectedHeight: 552 },
])('places the last-week editor inside its measured $visibleWidth×$visibleHeight scrollport', async bounds => {
  const { visibleWidth, visibleHeight, left, right, expectedX, expectedWidth, expectedHeight } = bounds
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="A" planName="Block" />))
  const target = cell(4, 3)
  const scroller = target.closest<HTMLElement>('.scroller')!
  Object.defineProperties(scroller, { clientWidth: { value: visibleWidth }, clientHeight: { value: visibleHeight } })
  host.querySelectorAll('.block-column')[3].getBoundingClientRect = () => ({ left, right, width: right - left } as DOMRect)
  target.scrollIntoView = vi.fn()
  click(target)
  expect(target.style.getPropertyValue('--editor-left')).toBe(`${expectedX}px`)
  expect(target.style.getPropertyValue('--editor-width')).toBe(`${expectedWidth}px`)
  expect(target.style.getPropertyValue('--editor-height')).toBe(`${expectedHeight}px`)
  expect(target.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })
  const count = target.querySelectorAll('[data-rowid]').length
  click(target.querySelector('[data-add-tier="aux"]')!)
  expect(target.querySelectorAll('[data-rowid]')).toHaveLength(count + 1)
})

it('updates the note height mirror without starting a marquee while selecting text', () => {
  act(() => root.render(<PlanEditor initialWeeks={fixture()} weeksCount={4} studentName="A" planName="Block" />))
  click(cell(1,0))
  const note = cell(1,0).querySelector('textarea')!
  const value = '深蹲备注'.repeat(10)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, value)
    note.dispatchEvent(new Event('input', { bubbles: true }))
    note.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 100, clientY: 60 }))
  })
  expect(note.closest('[data-note]')?.getAttribute('data-note')).toBe(value)
  expect(host.querySelector('.block-marquee')).toBeNull()
})

it('060 wraps referenced shorthand and puts the source next to the percentage or drop', () => {
  const weeks = fixture(1)
  const [source, pct, drop, plain] = weeks[0].days[0].rows
  for (const row of [source, pct, drop, plain]) {
    row.boxes = Array.from({ length: 5 }, () => ({ val: row === drop ? '10' : '110', empty: false }))
  }
  source.rowKey = 'box'
  source.name = '箱式深蹲'
  pct.intensity = { mode: 'pct', value: '95', high: '' }
  pct.pctAnchor = 'top_set'
  pct.reference = drop.reference = { rowKey: 'box', setNumber: 5 }
  drop.topSetDrop = true
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/plan-editor/components/block-grid.css', 'utf8')
  document.head.append(style)
  try {
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block" />))
    const code = cell(1, 0).querySelectorAll('code')
    expect(code[1].textContent).toBe('5×3 95% 箱式深蹲 第 5 组 · 110')
    expect(code[2].textContent).toBe('5×3 −10 箱式深蹲 第 5 组')
    expect(code[3].textContent).toBe('5×3 · 110')
    expect(getComputedStyle(code[1]).whiteSpace).toBe('pre-wrap')
    expect(getComputedStyle(code[2]).textOverflow).not.toBe('ellipsis')
    expect(getComputedStyle(code[3]).whiteSpace).toBe('nowrap')
  } finally { style.remove() }
})

it('138 keeps the tempo after long names with the full sentence on hover in both layouts', async () => {
  const weeks = fixture(1)
  Object.assign(weeks[0].days[0].rows[0], { name:'节奏罗马尼亚硬拉',hasLogs:true,
    tempo:[{seconds:3,phase:'控制下降'},{seconds:1,phase:null},{seconds:0,phase:'拉起'}] })
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="学员" planName="Block" />))
  for (const layout of ['按周排','按天排']) {
    click(host.querySelector(`button[aria-label="${layout}"]`)!)
    const brick = host.querySelector<HTMLElement>('.block-brick[data-rowid="w1-0-0"]')!
    expect(brick.textContent).toContain('节奏罗马尼亚硬拉3-1-0')
    expect(brick.title).toContain('控制下降3秒，拉起')
  }
})

it('139 七列、60 字三套热身在按周、按天、只读和上一周期显示完整悬停名', async () => {
  const weeks = fixture(1)
  for (const day of weeks[0].days) { day.rest = false; day.rows = [{...weeks[0].days[0].rows[0],id:String(day.dow)}] }
  const list = ['a','b','c'].map(id => ({id,name:id.repeat(60),families:['all' as const],created_at:id,updated_at:id,content:{items:[]}}))
  vi.spyOn(warmupTemplates,'list').mockResolvedValue(list)
  const plan = {id:'prev',plan_weeks:1,start_date:'2026-10-19',status:'completed',name:'Old'} as const
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentName="A" coachId="coach"
    previousCycle={{plan:plan as import('../../api/types').PlanWithChildren,weeks,onRetry:vi.fn()} as NonNullable<import('./PlanEditor').PlanEditorProps['previousCycle']>}
    currentPlanId="current" weeksCount={1} planName="B" planStartDate="2026-10-19" readOnly />))
  const title = list.map(t => t.name).join(' + ')
  expect(host.querySelectorAll('.warmup-summary')).toHaveLength(14)
  expect(host.querySelector('.previous-cycle .warmup-summary')?.getAttribute('title')).toBe(title)
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="按天排"]')!.click())
  expect(host.querySelector('.warmup-summary')?.getAttribute('title')).toBe(title)
})
