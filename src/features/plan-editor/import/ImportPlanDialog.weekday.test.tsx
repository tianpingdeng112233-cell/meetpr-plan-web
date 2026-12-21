import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { utils, write } from 'xlsx'
import type { AIWeek } from '../../../api/planImports'
import type { BatchPlanDaysBody, ExerciseResponse } from '../../../api/types'
import { S, setLocale } from '../../../i18n/strings'
import { installLocalStorageMock } from '../../../test/localStorageMock'
import { ExerciseIndex } from '../exerciseIndex'
import { ImportPlanDialog } from './ImportPlanDialog'
import { readFileSync } from 'node:fs'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let host: HTMLDivElement, root: Root
const onCreated = vi.fn()
beforeEach(() => {
  installLocalStorageMock()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  setLocale('zh')
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function button(text: string) { return [...host.querySelectorAll('button')].find(b => b.textContent === text)! }
async function click(text: string) { await act(async () => button(text).click()) }
function options(card = 0) { return [...host.querySelectorAll('.weekday-options')[card].querySelectorAll('button')] }

function sample(index = 0, label = 'DAY4 周末'): AIWeek {
  return {
    index, start_date: ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'][index],
    days: [0, 1, 3, null].map((weekday, i) => {
      const row = index * 80 + [19, 33, 46, 59][i]
      return {
        day_index: i + 1, weekday, rest: false,
        label: { cell: [row, 1], text: ['DAY1 周一', 'DAY2 周二', 'DAY3 周四', label][i] },
        exercises: [{ source_cells: [[row + 5, 2]], name: 'Synthetic squat', sets: 1, reps: String(i + 1),
          intensity_kind: null, intensity_values: [], weight_values: ['100'], note: '', family_guess: null, flags: [] }],
      }
    }),
  }
}

async function recognize(weeks = [0, 1, 2, 3].map(i => sample(i)), paste = false) {
  const sheet = paste ? 'Paste' : 'BLOCK3'
  const requests: boolean[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/coach/plan-imports')) return Response.json({
      import_id: 'synthetic', sheet, truncated_rows: 0, header_region: null,
      weeks: weeks.map(({ index, start_date, days }) => ({
        index, start_date, training_days: days.length, label: `W${index + 1}`,
        region: { r1: index * 80 + 1, r2: index * 80 + 80, c1: 1, c2: 10 },
      })),
    })
    if (url.endsWith('/synthetic/weeks')) {
      requests.push(JSON.parse(String(init.body)).partial_weekdays)
      return Response.json({ weeks })
    }
    throw Error(url)
  }))
  await act(async () => root.render(<ImportPlanDialog studentName="Synthetic" traineeId="synthetic"
    status={{ enabled: true, daily_limit: 3, remaining_today: 3 }}
    exerciseIndex={new ExerciseIndex([{ id: 'squat', name: 'Synthetic squat' } as ExerciseResponse])}
    onCreated={onCreated} onClose={vi.fn()} />))
  const rows = Array.from({ length: weeks.length * 80 }, (_, i) => [`Row ${i + 1}`, 'Squat', '', '5', '6', '7', '8', '9'])
  rows[62] = ['训练项目', '', '', '组数', '次数', '重量', '实际重量', '实际RPE']
  for (const { days } of weeks) for (const { label } of days) {
    if (label) rows[label.cell[0] - 1][label.cell[1] - 1] = label.text
  }
  await act(async () => {
    if (paste) {
      const event = new Event('paste', { bubbles: true })
      Object.defineProperty(event, 'clipboardData', { value: { getData: (type: string) =>
        type === 'text/plain' ? rows.map(row => row.join('\t')).join('\n') : '' } })
      host.querySelector('textarea')!.dispatchEvent(event)
    } else {
      const workbook = utils.book_new()
      utils.book_append_sheet(workbook, utils.aoa_to_sheet(rows), sheet)
      const buffer = write(workbook, { type: 'array', bookType: 'xlsx' })
      const input = host.querySelector('input[type=file]')!
      Object.defineProperty(input, 'files', { value: [{ name: 'Synthetic.xlsx', size: buffer.byteLength, arrayBuffer: async () => buffer }] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })
  await click(S.sheetImport.start)
  await click(S.sheetImport.recognize(weeks.length))
  expect(host.querySelector('h3')?.textContent).toBe(S.sheetImport.done)
  return requests
}

it('1 asks once for four matching weekends and suggests Saturday without selecting it', async () => {
  await recognize()
  expect(host.textContent).toContain('有 1 个问题要你回答')
  expect(host.querySelector('.weekday-question p')?.textContent).toBe('表里的「DAY4 周末」是星期几？')
  expect(host.textContent).toContain('W2–W4 也这样写，答一次就行')
  expect(options().map(b => b.textContent)).toEqual(['周六', '周日', '周三', '周五'])
  expect(options().filter(b => b.classList.contains('suggested'))).toEqual([button('周六')])
  expect(host.querySelector('[aria-pressed=true], .import-weekday-picker, .import-failure')).toBeNull()
})

it('2 blocks draft creation until answered and collapses the answer across all four weeks', async () => {
  await recognize()
  expect(button('创建草稿计划').disabled).toBe(true)
  expect(host.querySelector('footer')?.textContent).toContain('先回答上面的问题')
  await click('周六')
  expect(host.querySelector('.weekday-answer')?.textContent).toBe('DAY4 周末→周六W1–W4改')
  expect(host.textContent).toContain('问题都回答了')
  expect(host.textContent).not.toContain('先回答上面的问题')
  expect(button('创建草稿计划').disabled).toBe(false)
})

it('4 explains both clashing labels and suggests the first free day after Thursday', async () => {
  const week = sample(0, 'DAY4 周四')
  week.days[3].weekday_conflict = 3
  await recognize([week])
  expect(host.querySelector('.weekday-question p')?.textContent).toBe('「DAY3」和「DAY4」都写了周四，「DAY4」排到星期几？')
  expect(options().map(b => b.textContent)).toEqual(['周五', '周三', '周六', '周日'])
})

it('11 requests partial weekdays on the wire', async () => {
  expect(await recognize([sample()])).toEqual([true])
})

it('5 removes the answered day, suggests the next day and releases it on edit', async () => {
  const week = sample()
  week.days.push({ ...week.days[3], day_index: 5, label: { text: 'DAY5 机动', cell: [72, 1] } })
  await recognize([week])
  expect(host.textContent).toContain('有 2 个问题要你回答')
  await click('周六')
  expect(host.textContent).toContain('有 1 个问题要你回答')
  expect(host.textContent).toContain('表里的「DAY5 机动」排到星期几？')
  expect(button(S.sheetImport.create).disabled).toBe(true)
  expect(options().map(b => b.textContent)).toEqual(['周日', '周三', '周五'])
  await click('改')
  expect(options(1).map(b => b.textContent)).toContain('周六')
})

it.each([true, false])('9 keeps the existing path when all weekdays are null or all known (ordinal %s)', async ordinal => {
  const week = sample()
  if (ordinal) week.days.forEach(day => { day.weekday = null })
  else week.days[3].weekday = 5
  await recognize([week])
  expect(host.querySelector('.weekday-questions')).toBeNull()
  expect(!!host.querySelector('.import-weekday-picker')).toBe(ordinal)
  expect(button(S.sheetImport.create).disabled).toBe(false)
})

it('3 saves four weeks of Mon, Tue, Thu and Sat with the original 16 prescriptions', async () => {
  await recognize()
  const saved: BatchPlanDaysBody['upsert_days'] = []
  const draft = { id: 'draft', name: 'Synthetic', status: 'draft', start_date: '2026-12-07', plan_weeks: 4, days: [] }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('/days/batch')) saved.push(...JSON.parse(String(init.body)).upsert_days)
    return Response.json(draft)
  }))
  await click('周六')
  await click(S.sheetImport.create)
  expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ weekdays: [0, 1, 3, 5] }))
  expect(saved.flatMap(day => day.exercises)).toHaveLength(16)
  for (const week of [1, 2, 3, 4]) {
    expect(saved.filter(day => day.week_number === week).map(day => [day.day_of_week, day.exercises[0].sets[0].target_reps]))
      .toEqual([[1, 1], [2, 2], [4, 3], [6, 4]])
  }
})

it('6 shows the sparse week read-only, scrolls only the sheet to A59 and refocuses on edit', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('hit') ? new DOMRect(35, 1500, 104, 30) : new DOMRect(0, 0, 532, 232)
  })
  await recognize()
  const sheet = () => host.querySelector<HTMLDivElement>('.weekday-sheet')!
  expect(sheet()).not.toBeNull()
  // Vitest skips stylesheets. Include the real dialog styles to check the cascade.
  const style = document.createElement('style')
  style.textContent = ['weekday-questions.css', 'import.css'].map(file => readFileSync(`src/features/plan-editor/import/${file}`, 'utf8')).join('\n')
  host.append(style)
  expect(getComputedStyle(host.querySelector('.weekday-question mark')!).whiteSpace).toBe('nowrap')
  expect(getComputedStyle(sheet().querySelector('[aria-label="A63"]')!).color).toBe('rgb(154, 160, 168)')
  expect(getComputedStyle(sheet()).height).toBe('232px')
  expect(getComputedStyle(sheet()).overflow).toBe('auto')
  const col = getComputedStyle(sheet().querySelector('thead th:nth-child(2)')!)
  const row = getComputedStyle(sheet().querySelector('tbody td')!)
  expect([col.position, col.top, row.position, row.left]).toEqual(['sticky', '0px', 'sticky', '0px'])
  const hit = getComputedStyle(sheet().querySelector('.hit')!)
  expect(hit.backgroundColor).toBe('rgb(254, 243, 199)')
  expect(hit.boxShadow).toBe('inset 0 0 0 2px #d97706')
  const suggested = getComputedStyle(options()[0])
  expect([suggested.background, suggested.color, suggested.height]).toEqual(['var(--ink)', 'rgb(255, 255, 255)', '46px'])
  expect(sheet().querySelector('.hit')?.textContent).toBe('DAY4 周末')
  expect(sheet().querySelectorAll('.day')).toHaveLength(3)
  expect(sheet().querySelector('input, textarea, select, button, [contenteditable]')).toBeNull()
  expect([...sheet().querySelectorAll('thead th')].map(th => th.textContent)).toEqual(['', 'A', 'B', 'D', 'E', 'F', 'G', 'H'])
  expect(sheet().querySelector('tbody tr:first-child td')?.textContent).toBe('1')
  expect(sheet().querySelector('tbody tr:last-child td')?.textContent).toBe('80')
  expect(sheet().scrollTop).toBe(1470)
  expect(host.querySelector('.import-dialog')?.scrollTop).toBe(0)
  await click('周六')
  expect(sheet()).toBeNull()
  await click('改')
  expect(sheet().scrollTop).toBe(1470)
})

it('6 scrolls to the column of a distant label without scrolling the dialog', async () => {
  const week = sample()
  week.days[3].label!.cell = [59, 8]
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('hit') ? new DOMRect(750, 1600, 104, 30) : new DOMRect(100, 100, 532, 232)
  })
  await recognize([week])
  const sheet = host.querySelector('.weekday-sheet')!
  expect(sheet.querySelector('.hit')?.getAttribute('aria-label')).toBe('H59')
  expect(sheet.scrollLeft).toBe(615)
  expect(host.querySelector('.import-dialog')?.scrollLeft).toBe(0)
})

it('7 copies the first sheet location for 1.6 seconds', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  await recognize()
  expect(host.textContent).toContain('在表里的位置BLOCK3 页W1 · A59')
  vi.useFakeTimers()
  await click('复制位置')
  expect(writeText).toHaveBeenCalledWith('BLOCK3!A59')
  expect(button('已复制 BLOCK3!A59')).toBeDefined()
  act(() => { vi.advanceTimersByTime(1600) })
  expect(button('复制位置')).toBeDefined()
})

it('7 keeps the coordinate but hides the sheet name and copy button for pasted data', async () => {
  await recognize([sample()], true)
  expect(host.textContent).toContain('在表里的位置W1 · A59')
  expect(host.textContent).not.toMatch(/Paste 页|复制位置/)
})

it('8 uses the first exercise source cell when the label is missing', async () => {
  const week = sample()
  delete week.days[3].label
  await recognize([week])
  expect(host.textContent).toContain('第 4 个训练日是星期几？')
  expect(host.textContent).not.toContain('在表里的位置')
  expect(host.querySelector('.weekday-sheet .hit')?.getAttribute('aria-label')).toBe('B64')
})

it('revalidates answers on each retry, updates unreadable rows and never resurrects a stale answer', async () => {
  const w = sample()
  w.unreadable = [{ day_index: 4, weekday: null, source_cells: [[67, 2]], reason: 'OTHER', detail: {} }]
  const requests = await recognize([w])
  await click('周六')
  expect(host.textContent).toContain('W1 周六 · Squat')
  await click(S.sheetImport.retryUnreadable)
  expect(host.textContent).toContain('问题都回答了')
  w.days[0].weekday = 5
  await click(S.sheetImport.retryUnreadable)
  expect(host.textContent).toContain('有 1 个问题要你回答')
  expect(button('周六')).toBeUndefined()
  w.days[0].weekday = 0
  await click(S.sheetImport.retryUnreadable)
  expect(host.textContent).toContain('有 1 个问题要你回答')
  expect(button('周六')).toBeDefined()
  await click('周六')
  w.days[3].label!.text = 'Later'
  await click(S.sheetImport.retryUnreadable)
  expect(host.textContent).toContain('表里的「Later」是星期几？')
  expect(requests).toEqual([true, true, true, true, true])
})

it('10 labels disjoint weeks separately with no shared scope hint', async () => {
  const a = sample(), b = sample(1)
  a.days.push({ ...a.days[0], weekday: 2, day_index: 5 })
  b.days.forEach((day, i) => { day.weekday = [4, 5, 6, null][i] })
  await recognize([a, b])
  expect(host.querySelectorAll('.weekday-question')).toHaveLength(2)
  expect(host.textContent).not.toContain('答一次就行')
  expect(host.textContent).toContain('W1 · A59')
  expect(host.textContent).toContain('W2 · A139')
  await click('周六')
  await click('周一')
  expect([...host.querySelectorAll('.weekday-answer .scope')].map(e => e.textContent)).toEqual(['W1', 'W2'])
  expect(button(S.sheetImport.create).disabled).toBe(false)
})

it('shows the actual nonconsecutive weeks and only the earliest source', async () => {
  const weeks = [0, 1, 2, 3].map(i => sample(i))
  weeks[2].days[3].weekday = 6
  await recognize(weeks)
  expect(host.textContent).toContain('W2、W4 也这样写，答一次就行')
  expect(host.querySelectorAll('.weekday-sheet')).toHaveLength(1)
  await click('周日')
  expect(host.querySelector('.weekday-answer .scope')?.textContent).toBe('W1、W2、W4')
})

it.each([
  ['en', '1 question to answer', 'Which day of the week is “Weekend” in the sheet?', 'Copy location', 'Sat', 'All questions answered', 'Edit', 'Answer the questions above first'],
  ['zh-Hant', '有 1 個問題要你回答', '表裡的「Weekend」是星期幾？', '複製位置', '週六', '問題都回答了', '改', '先回答上面的問題'],
] as const)('12 translates open and answered states in %s without changing sheet data', async (locale, title, question, copy, saturday, done, edit, pending) => {
  setLocale(locale)
  await recognize([sample(0, 'Weekend')])
  expect(host.textContent).toContain(title)
  expect(host.textContent).toContain(question)
  expect(host.textContent).toContain(pending)
  expect(button(copy)).toBeDefined()
  await click(saturday)
  expect(host.textContent).toContain(done)
  expect(button(edit)).toBeDefined()
})

it('3 lets an undated training day replace a later explicit rest placeholder without losing exercises', async () => {
  const w = sample()
  w.start_date = null
  w.days.push({ day_index: 5, weekday: 5, rest: true, exercises: [] })
  await recognize([w])
  expect(options()[0].textContent).toBe('周六')
  const saved: BatchPlanDaysBody['upsert_days'] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('/days/batch')) saved.push(...JSON.parse(String(init.body)).upsert_days)
    return Response.json({ id: 'draft', status: 'draft', plan_weeks: 1, days: [] })
  }))
  await click('周六')
  await click(S.sheetImport.create)
  expect(saved.map(d => d.day_of_week)).toEqual([1, 2, 4, 6])
  expect(saved[3].exercises[0].sets[0].target_reps).toBe(4)
})
