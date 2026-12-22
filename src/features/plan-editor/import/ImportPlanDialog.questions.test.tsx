import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { utils, write } from 'xlsx'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AIWeek, AIExercise, UnreadableExercise, AIWeekResult, WeekRequest } from '../../../api/planImports'
import type { BatchPlanDaysBody, ExerciseResponse } from '../../../api/types'
import { S, setLocale } from '../../../i18n/strings'
import { installLocalStorageMock } from '../../../test/localStorageMock'
import { ExerciseIndex } from '../exerciseIndex'
import { PlanEditor, findIssueRows } from '../PlanEditor'
import { blockWeeks, openBlockDay } from '../blockGridTestUtils'
import { ImportPlanDialog, type ImportedPlan } from './ImportPlanDialog'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let host: HTMLDivElement, root: Root
const created = vi.fn<(plan: ImportedPlan) => void>()
const weeksApi = vi.fn<(request: { weeks: WeekRequest[]; detailed_failures: boolean }) => Response | Promise<Response>>()
const saved: BatchPlanDaysBody['upsert_days'] = []
const customs: string[] = []
const revisions: ImportedPlan['weeks'][] = []
const names = ['哑铃', '哈克深蹲', '腿举', '高位下拉', '臀桥', '髋部激活', '传统硬拉', '罗马尼亚硬拉', '竞技卧推', '4×8 @7', '平板支撑']
const catalog = names.map((name, i) => ({ id: 'lift' + i, name, equipment: [] } as unknown as ExerciseResponse))
beforeEach(() => {
  installLocalStorageMock()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  saved.length = customs.length = revisions.length = 0
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  setLocale('zh')
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

function button(text: string, scope: ParentNode = host) {
  return [...scope.querySelectorAll('button')].find(b => b.textContent === text || b.firstChild?.textContent === text)!
}
async function click(text: string, scope: ParentNode = host) {
  const b = button(text, scope)
  expect(b, text).toBeDefined()
  await act(async () => b.click())
}
async function fill(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const fields = () => [...host.querySelectorAll<HTMLInputElement>('.weekday-questions input')]
const exercise = (name = '哑铃'): AIExercise => ({
  name, sets: 1, reps: '8', weight_values: ['40'], intensity_kind: null, intensity_values: [],
  source_cells: [[1, 1]], family_guess: null, flags: [], note: '',
})
function week(index: number, unreadable: UnreadableExercise[] = []): AIWeek {
  return { index, start_date: null, unreadable, days: [
    { day_index: 1, weekday: 0, rest: false, exercises: [exercise()] },
  ] }
}
const problem = { day_index: 1, weekday: 0, source_cells: [[8, 2], [8, 4]] as [number, number][] }

async function open(weeks: AIWeekResult[], horizontal = false, ...fileRows: string[][]) {
  weeksApi.mockImplementation(({ weeks: batch }) => Response.json({ weeks: weeks.filter(w => batch.some(b => b.index === w.index)) }))
  const draft = { id: 'draft', name: 'Synthetic', status: 'draft', start_date: '2026-12-07', plan_weeks: weeks.length, days: [] }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/coach/plan-imports')) return Response.json({
      import_id: 'synthetic', sheet: fileRows.length ? 'Training' : 'Paste', truncated_rows: 0, header_region: null,
      weeks: weeks.map(({ index }) => ({
        index, start_date: null, training_days: 1, label: 'W' + (index + 1),
        region: horizontal ? { r1: 1, r2: 10, c1: index * 7 + 1, c2: index * 7 + 7 }
          : { r1: index * 22 + 1, r2: index * 22 + 22, c1: 1, c2: 7 },
      })),
    })
    if (url.endsWith('/synthetic/weeks')) return weeksApi(JSON.parse(String(init.body)))
    if (url.endsWith('/pending-revision') && init.method === 'PUT') revisions.push(JSON.parse(String(init.body)).content.weeks)
    if (url.includes('/days/batch')) saved.push(...JSON.parse(String(init.body)).upsert_days)
    if (url.includes('/exercises')) {
      const { name } = JSON.parse(String(init.body))
      customs.push(name)
      return Response.json({ id: 'custom', name, equipment: [], created_by_coach_id: 'coach' })
    }
    return Response.json(draft)
  }))
  await act(async () => root.render(<ImportPlanDialog studentName="Synthetic" traineeId="synthetic"
    status={{ enabled: true, daily_limit: 3, remaining_today: 3 }}
    exerciseIndex={new ExerciseIndex(catalog)} onCreated={created} onClose={vi.fn()} />))
  const rows = Array.from({ length: weeks.length * 22 }, (_, i) =>
    ['Row ' + (i + 1), '4', '8', '100/105/110', '7', 'x', 'y', 'z', 'h', 'i', 'j', 'k', 'l', 'm'])
  rows[7] = ['哈克深蹲', '4', '8', '100/105/110']
  rows[8] = ['罗马尼亚硬拉', '3×8', '120']
  if (fileRows.length) {
    fileRows.forEach((row, index) => { rows[7 + index * 22] = row })
    const workbook = utils.book_new()
    utils.book_append_sheet(workbook, utils.aoa_to_sheet(rows), 'Training')
    const buffer = write(workbook, { type: 'array', bookType: 'xlsx' })
    const input = host.querySelector('input[type=file]')!
    Object.defineProperty(input, 'files', { value: [{ name: 'Synthetic.xlsx', size: buffer.byteLength, arrayBuffer: async () => buffer }] })
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
  } else await fill(host.querySelector('textarea')!, rows.map(r => r.join('\t')).join('\n'))
  await click(S.sheetImport.start)
  await click(S.sheetImport.recognize(weeks.length))
  expect(host.querySelector('h3')?.textContent).toBe(S.sheetImport.done)
}
async function create() {
  expect(button(S.sheetImport.create).disabled).toBe(false)
  await click(S.sheetImport.create)
  expect(created).toHaveBeenCalledOnce()
  return created.mock.calls[0][0].weeks.flatMap(w => w.days.flatMap(d => d.rows))
}
function mismatch(index: number): AIWeek {
  const row = index * 22 + 8
  return week(index, [{ ...problem, source_cells: [[row, 2], [row, 4]], reason: 'SETS_VALUES_MISMATCH',
    detail: { track: 'weight', sets: 4, got: 3 },
    parsed: { ...exercise('哈克深蹲'), sets: 4, weight_values: ['100', '105', String(110 + index)] } }])
}
it('1 fills the fourth weight in each week, retains the first three, and edits the answer in place', async () => {
  await open([0, 1, 2, 3].map(mismatch))
  expect(host.textContent).toContain('有 1 个问题要你回答')
  for (const n of [1, 2, 3, 4]) await click('W' + n)
  expect(host.querySelector('.hit')?.getAttribute('aria-label')).toBe('B74')
  const values = ['110', '112.5', '115', '120']
  for (const [i, value] of values.entries()) {
    expect(button('确定').disabled).toBe(true)
    await fill(fields()[i], value)
  }
  await click('确定')
  await click('改')
  expect(fields().map(i => i.value)).toEqual(values)
  await click('确定')
  await create()
  expect(saved.map(d => d.exercises[1].sets.map(s => s.target_weight))).toEqual([
    ['100', '105', '110', '110'], ['100', '105', '111', '112.5'],
    ['100', '105', '112', '115'], ['100', '105', '113', '120'],
  ])
  expect(weeksApi).toHaveBeenCalledOnce()
  expect(weeksApi.mock.calls[0][0].detailed_failures).toBe(true)
})

it.each(['和第 3 组一样', '只做 3 组'])('2 applies %s separately to each week', async text => {
  await open([0, 1, 2, 3].map(mismatch))
  await click(text)
  await create()
  expect(saved).toHaveLength(4)
  for (const [i, day] of saved.entries()) {
    const weights = day.exercises[1].sets.map(s => s.target_weight)
    expect(weights).toEqual(text.startsWith('和') ? ['100', '105', String(110+i), String(110+i)] : ['100', '105', String(110+i)])
  }
})
it.each([3,4])('3 retains the first %i weights on excess input', async n => {
  await open([week(0, [{ ...problem, reason: 'SETS_VALUES_MISMATCH', detail: { track: 'weight', sets: 3, got: 4 },
    parsed: { ...exercise('腿举'), sets: 3, weight_values: ['150','160','170','180'] } }])])
  await click(n === 3 ? '做 3 组，去掉 180' : '做 4 组')
  await create()
  expect(saved[0].exercises[1].sets.map(s => s.target_weight)).toEqual(['150','160','170','180'].slice(0,n))
})

function textWeek(index: number, field: 'weight' | 'intensity' | 'reps' = 'weight') {
  const w = week(index)
  w.days[0].exercises.push({ ...exercise('高位下拉'), sets: 2, intensity_kind: 'rpe', intensity_values: ['7','7'],
    weight_values: [], source_cells: [[8 + 22*index,4]],
    unparsed: [{ field, text: field === 'weight' ? '看状态' : '60%top rpe8' }] })
  return w
}
it.each([true,false])('4 groups identical text across weeks and retains it in notes (fill=%s)', async fillKg => {
  await open([textWeek(0), textWeek(1)])
  expect(fields()).toHaveLength(1)
  if (fillKg) {
    await fill(fields()[0], '55')
    await act(async () => { fields()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  } else await click('不设重量')
  await create()
  expect(saved).toHaveLength(2)
  for (const day of saved) {
    expect(day.exercises[1].notes).toContain('看状态')
    expect(day.exercises[1].sets.map(s => s.target_weight)).toEqual(fillKg ? ['55','55'] : [null,null])
  }
})
it('5 validates RPE and percent against different editor limits', async () => {
  await open([textWeek(0, 'intensity')])
  await fill(fields()[0], '60')
  expect(fields()[0].getAttribute('aria-invalid')).toBe('true')
  expect(button('确定').disabled).toBe(true)
  await act(async () => {
    const select = host.querySelector('select')!
    select.value = 'pct'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await click('确定')
  await create()
  expect(saved[0].exercises[1].sets.map(s => s.target_pct)).toEqual(['60','60'])
})
it.each([true,false])('11 leaves or skips the whole group (blank=%s) without creating a custom name', async blank => {
  const noName: UnreadableExercise = { ...problem, reason: 'MISSING_NAME', detail: {},
    parsed: { ...exercise(), name: null, sets: 4, reps: '8', intensity_kind: 'rpe', intensity_values: ['7','7','7','7'], weight_values: null } }
  await open([week(0,[noName]), week(1,[{ ...noName, source_cells: [[30,2],[30,3]] }])])
  await click(blank ? '先空着，进编辑器补' : '不导这个动作')
  if (blank) expect(host.querySelector('[data-doubt-count=left_blank] b')?.textContent).toBe('2')
  const rows = await create()
  expect(customs).toEqual([])
  expect(rows).toHaveLength(blank ? 4 : 2)
  if (blank) for (const i of [1,3]) {
    expect(rows[i]).toMatchObject({ exerciseId: null, name: '4×8 @7', reps: '8', importDoubts: ['left_blank'] })
    expect(rows[i].note).toContain('4×8 @7')
    expect(revisions.at(-1)?.[(i-1)/2].days[0].rows[1]).toMatchObject({
      name: '4×8 @7', note: expect.stringContaining('4×8 @7'), exerciseId: null, importDoubts: ['left_blank'],
    })
    expect(rows[i].intensityBoxes?.map(b => b.val)).toEqual(['7','7','7','7'])
  }
})

function missing(name: string | null, reps: string | null = '12', sets: number | null = null): UnreadableExercise {
  return { ...problem, reason: name ? 'MISSING_SETS' : 'MISSING_NAME', detail: {},
    parsed: { ...exercise(), name, sets, reps, weight_values: [] } }
}
it.each(['腿举','模拟跳步'])('6 searches catalog or creates %s', async name => {
  await open([week(0,[missing(null,'8',4)])])
  await fill(fields()[0], name === '腿举' ? '腿' : name)
  await click(name === '腿举' ? name : '确定')
  const rows = await create()
  expect(rows[1].exerciseId).toBe(name === '腿举' ? 'lift2' : 'custom')
  expect(customs).toEqual(name === '腿举' ? [] : [name])
})
it.each([3,8])('7/10 asks for name before sets, validates and binds %i sets', async n => {
  await open([week(0,[missing(null)])])
  expect(button('3 组')).toBeUndefined()
  await fill(fields()[0], '臀桥')
  await click('确定')
  expect(host.textContent).toContain('没写组数，做几组？')
  if (n === 3) await click('3 组')
  else {
    await fill(fields()[0], '0')
    expect(button('确定').disabled).toBe(true)
    await fill(fields()[0], '8')
    await click('确定')
  }
  expect((await create())[1].boxes).toHaveLength(n)
})
it.each([true,false])('8 answers warmup once across all weeks (train=%s)', async train => {
  await open([0,1,2,3].map(i => week(i, [missing('髋部激活', null)])))
  expect(button('先空着，进编辑器补')).toBeUndefined()
  await click(train ? '要练' : '热身，不导')
  if (train) {
    await fill(fields()[0], '2')
    await fill(fields()[1], '15')
    await click('确定')
  }
  const rows = (await create()).filter(r => r.name === '髋部激活')
  expect(rows).toHaveLength(train ? 4 : 0)
  for (const r of rows) expect([r.boxes.length, r.reps]).toEqual([2,'15'])
})
const merged: UnreadableExercise = { ...problem, reason: 'MERGED_ROWS', parsed: exercise('传统硬拉'),
  detail: { names: [{ cell: [8,1], text: '传统硬拉' }, { cell: [9,1], text: '罗马尼亚硬拉' }],
    exercises: [{ ...exercise('传统硬拉'), sets: 2, reps: '4', weight_values: ['140','150'] },
      { ...exercise('罗马尼亚硬拉'), sets: 3, weight_values: ['120','120','120'] }] } }
const segments: UnreadableExercise = { ...problem, reason: 'UNSPLIT_SETS', parsed: exercise('竞技卧推'),
  detail: { segments: [{ sets: 1, reps: '5', weight: '100' }, { sets: 1, reps: '3', weight: '110' }] } }
it.each([true,false])('9 keeps separate exercises and segments or preserves the remainder in notes (both=%s)', async both => {
  await open([week(0,[merged, segments])])
  await click(both ? '两个动作' : '一个动作')
  await click(both ? '两段都做' : '只做第一段')
  const rows = (await create()).slice(1)
  const result = rows.map(r => [r.name, r.reps, r.boxes.map(b => b.val)])
  const first = ['传统硬拉','4',['140','150']], bench = ['竞技卧推','5',['100']]
  expect(result).toEqual(both ? [first, ['罗马尼亚硬拉','8',['120','120','120']], bench, ['竞技卧推','3',['110']]] : [first,bench])
  if (!both) {
    expect(rows[0].note).toContain('罗马尼亚硬拉')
    expect(rows[1].note).toContain('110×3')
  }
})

function failed(index: number, reason: 'DAYS_UNCLEAR' | 'SERVICE_UNAVAILABLE' | 'REGION_SUSPECT'): AIWeekResult {
  return { index, reason, error: 'PARSE_FAILED' }
}
it('12 chooses up to seven ordered starts, retries W2 only and preserves another answer', async () => {
  await open([textWeek(0), failed(1,'DAYS_UNCLEAR')])
  await click('不设重量')
  for (const label of ['27','32','36']) await click(label)
  expect(fields()[0].value).toBe('27/32/36')
  await click('32')
  expect(fields()[0].value).toBe('27/36')
  for (const value of ['32/27','27/27','0','27/28/29/30/31/32/33/34','22','45']) {
    await fill(fields()[0], value)
    expect(button('确定').disabled).toBe(true)
  }
  await fill(fields()[0], '27/32/36')
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [week(1)] }))
  await click('确定')
  expect(weeksApi.mock.calls[1][0].weeks).toEqual([expect.objectContaining({ index: 1, day_starts: { axis: 'row', at: [27,32,36] } })])
  expect((await create())[1].note).toContain('看状态')
})
it('12 detects horizontal weeks and switches axes on click', async () => {
  await open([failed(0,'DAYS_UNCLEAR'), week(1)], true)
  expect(host.textContent).toContain('每天从哪一列开始')
  await click('2')
  expect(host.textContent).toContain('每天从哪一行开始')
  await click('C')
  await click('F')
  expect(fields()[0].value).toBe('C/F')
  await click('确定')
  expect(weeksApi.mock.calls[1][0].weeks[0].day_starts).toEqual({ axis: 'col', at: [3,6] })
})
it.each([true,false])('13 shows neighboring weeks, crops the new region and handles evidence=%s', async evidence => {
  await open([week(0), week(1), { index: 2, reason: 'REGION_SUSPECT', error: 'PARSE_FAILED',
    evidence: evidence ? { cell: [67,1], text: 'WEEK 4' } : undefined }, week(3)])
  expect(host.textContent).toContain(evidence ? 'WEEK 4' : '不像完整的一周')
  for (const r of [23,88]) expect(host.querySelector(`[aria-label="A${r}"]`)).not.toBeNull()
  await fill(fields()[0], '46')
  await fill(fields()[1], '65')
  await click('确定')
  const batch = weeksApi.mock.calls[1][0].weeks
  expect(batch).toHaveLength(1)
  expect([...new Set(batch[0].cells.map(c => c[0]))]).toEqual(Array.from({length:20}, (_,i) => 46+i))
})
function partial(): AIWeek {
  const w = week(0)
  w.days.push({ day_index: 2, weekday: 2, label: { cell:[8,1], text:'DAY2 周三' }, rest: false, exercises: [], failed: 'INCOMPLETE' },
    { day_index: 3, weekday: 4, rest: false, exercises: [exercise('臀桥')] })
  return w
}
it.each(['再读这一天','这天先空着','不导这一天'])('14 %s preserves the two good days', async action => {
  await open([partial()])
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [{ index: 0, start_date: null, days: [
    { day_index: 2, weekday: 2, rest: false, exercises: [exercise('腿举')] },
  ] }] }))
  await click(action)
  const rows = await create()
  expect(rows[0].name).toBe('哑铃')
  expect(rows.at(-1)?.name).toBe('臀桥')
  if (action === '再读这一天') {
    expect(weeksApi.mock.calls[1][0].weeks[0].only_days).toEqual([2])
    expect(rows[1].name).toBe('腿举')
  } else if (action === '这天先空着') {
    const day = created.mock.calls[0][0].weeks[0].days[2]
    expect(day.rest).toBe(false)
    expect(day.rows[0]).toMatchObject({ name: 'DAY2 周三 · 没读到', exerciseId: null, importDoubts: ['left_blank'] })
    expect(customs).toEqual([])
  } else expect(rows).toHaveLength(2)
})
it.each(['这两周先空着','不导这两周'])('15 groups unavailable weeks and allows %s after quota failure', async choice => {
  await open([week(0),failed(1,'SERVICE_UNAVAILABLE'),failed(2,'SERVICE_UNAVAILABLE')])
  expect(host.textContent).toContain('有 1 个问题要你回答')
  expect(host.querySelector('table')).toBeNull()
  weeksApi.mockResolvedValueOnce(Response.json({ error: 'IMPORT_WEEK_CALL_LIMIT' }, { status: 409 }))
  await click('再试一次')
  expect(weeksApi.mock.calls[1][0].weeks.map(w => w.index)).toEqual([1,2])
  expect(button('再试一次')).toBeUndefined()
  expect(host.textContent).toContain('这份表格的识别次数已用完')
  await click(choice)
  await create()
  expect(created.mock.calls[0][0].weeks).toHaveLength(choice.startsWith('不') ? 1 : 3)
})

it('14 retains the original ordinal slots when one of two weeks skips Day2', async () => {
  const good = partial(), bad = partial()
  bad.index = 1
  good.days[1] = { day_index: 2, rest: false, weekday: null, exercises: [exercise('腿举')] }
  for (const w of [good,bad]) for (const day of w.days) day.weekday = null
  await open([good,bad])
  await click('不导这一天')
  await create()
  expect(saved.filter(d => d.week_number === 2).map(d => d.day_of_week)).toEqual([1,5])
})
it('14 resolves a conflicting retry before creating and never overwrites a good day', async () => {
  await open([partial()])
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [{ index: 0, start_date: null,
    days: [{ day_index: 2, weekday: 0, rest: false, exercises: [exercise('腿举')] }] }] }))
  await click('再读这一天')
  if (button('周三')) await click('周三')
  expect((await create()).map(r => r.name)).toEqual(['哑铃','腿举','臀桥'])
})
it('17/18 shares one sorted list with weekday questions, then removes a skipped day and its weekday', async () => {
  const w = partial()
  w.days[1].weekday = null
  w.days[0].exercises.push(textWeek(0).days[0].exercises[1])
  await open([w])
  expect(host.querySelectorAll('.weekday-title')).toHaveLength(1)
  expect(host.textContent).toContain('有 2 个问题要你回答')
  expect(host.querySelector('.weekday-question > p')?.textContent).toContain('星期几')
  expect(host.querySelector('table input, table textarea, table [contenteditable]')).toBeNull()
  expect(host.textContent).not.toMatch(/没读懂|改好了，重新识别|跳过这几个动作|复制位置|Paste/)
  expect(button('不导这一天')).toBeUndefined()
  await click('周三')
  await click('不导这一天')
  expect(host.textContent).not.toContain('DAY2 周三→周三')
  expect(button(S.sheetImport.create).disabled).toBe(true)
  await click('不设重量')
  await create()
})
it('18 leaves a clean summary without questions unchanged', async () => {
  await open([week(0)])
  expect(host.querySelector('.weekday-questions')).toBeNull()
  expect(host.querySelector('[data-doubt-count=left_blank]')).toBeNull()
  expect(button(S.sheetImport.create).disabled).toBe(false)
})
it.each(['en', 'zh-Hant'] as const)('19 renders localized recovery, exercise and summary controls in %s', async locale => {
  setLocale(locale)
  await open([textWeek(0), failed(1,'DAYS_UNCLEAR'), failed(2,'SERVICE_UNAVAILABLE')])
  const title = host.querySelector('.weekday-title')!.textContent
  expect(title).toContain(locale === 'en' ? '3 questions' : '有 3 個問題')
  const labels = [...host.querySelectorAll('.weekday-questions button')].map(b => b.textContent).join(' ')
  expect(labels).toContain(locale === 'en' ? 'Skip this exercise' : '不導這個動作')
  expect(labels).toContain(locale === 'en' ? 'Try again' : '再試一次')
  expect(labels).not.toMatch(/importQuestions|sheetImport|这|进|组|读|设|动/)
  await click(S.importQuestions.blank)
  expect(host.querySelector('[data-doubt-count=left_blank]')?.textContent).toContain(locale === 'en' ? 'Leave blank' : '先空著')
})
it('shares the same weight even if it is revealed only after answering reps', async () => {
  const other = textWeek(1)
  other.days[0].exercises[1].unparsed!.push({ field:'reps', text:'若干' })
  await open([textWeek(0),other])
  await click('不设重量')
  await click('力竭')
  expect(button(S.sheetImport.create).disabled).toBe(false)
  expect(host.querySelectorAll('.weekday-answer')).toHaveLength(2)
  await create()
  expect(saved[1].exercises[1].notes).toContain('看状态')
})
it('lets other questions be answered during a retry and keeps them on expiry', async () => {
  await open([textWeek(0), failed(1,'SERVICE_UNAVAILABLE')])
  let finish!: (r: Response) => void
  weeksApi.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await click('再试一次')
  expect(host.textContent).toContain('正在重读…')
  await click('不设重量')
  await act(async () => finish(Response.json({error:'IMPORT_NOT_FOUND'}, {status:404})))
  expect(host.textContent).toContain('本次识别已过期')
  expect(host.querySelector('.weekday-answer')?.textContent).toContain('不设重量')
  await click('不导这一周')
  await create()
})

it.each([true,false])('11 handles remaining question types consistently (leave blank=%s)', async blank => {
  const w = mismatch(0)
  w.unreadable!.push(merged, segments, missing('臀桥'),
    { ...problem, parsed: { ...exercise('哑铃'), reps:null }, reason:'INVALID_REPS', detail:{value:'尽量多'} },
    { ...problem, parsed: { ...exercise('腿举'), weight_values:null }, reason:'INVALID_NUMBER', detail:{track:'weight',value:'轻松'} },
    { ...problem, parsed: { ...exercise('高位下拉'), intensity_values:null }, reason:'INVALID_NUMBER', detail:{track:'intensity',value:'适中'} },
    { ...problem, parsed: { ...exercise(), name:null }, reason:'OTHER', detail:{} })
  await open([w])
  expect(host.textContent).not.toMatch(/没读懂|改好了，重新识别/)
  expect(host.querySelectorAll('.import-question')).toHaveLength(8)
  for (let i = 0; i < 8; i++) await click(blank ? '先空着，进编辑器补' : '不导这个动作')
  const rows = (await create()).slice(1)
  expect(rows).toHaveLength(blank ? 8 : 0)
  expect(customs).toHaveLength(0)
  for (const row of rows) {
    expect(row.importDoubts).toContain('left_blank')
    expect(row.note).not.toBe('')
  }
  if (blank) {
    expect(rows[0].boxes.map(b => b.val)).toEqual(['100','105','110',''])
    expect(rows[4].note).toContain('尽量多')
    expect(rows[7].exerciseId).toBeNull()
  }
})
it('asks only once for mixed failures, names both reasons and retries only the affected days', async () => {
  const w = partial()
  w.days[2] = { day_index:3, weekday:4, label:{cell:[12,1],text:'DAY3'}, rest:false, failed:'SERVICE_UNAVAILABLE', exercises:[] }
  await open([w])
  expect(host.textContent).toContain('有 1 个问题要你回答')
  expect(host.textContent).toContain('识别服务没响应')
  expect(host.textContent).toContain('只读回来一半')
  await click('再读这几天')
  expect(weeksApi.mock.calls[1][0].weeks[0].only_days).toEqual([2,3])
})
it('keeps every original day when one retry returns a conflict with no original weekday', async () => {
  const w = partial()
  w.days[1].weekday = null
  await open([w])
  await click('周三')
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [{ index: 0, start_date: null,
    days: [{ day_index: 2, weekday: 0, rest: false, exercises: [exercise('腿举')] }] }] }))
  await click('再读这一天')
  expect((await create()).map(r => r.name)).toEqual(['哑铃','腿举','臀桥'])
})
it('preserves previously answered weeks when a retry reveals the same text in a new week', async () => {
  await open([textWeek(0), failed(1,'SERVICE_UNAVAILABLE'), textWeek(2)])
  await fill(fields()[0],'55')
  await click('确定')
  weeksApi.mockResolvedValueOnce(Response.json({ weeks:[textWeek(1)] }))
  await click('再试一次')
  expect(host.querySelector('.weekday-answer')?.textContent).toContain('55 kg')
  expect(host.querySelector('.weekday-answer')?.textContent).toContain('W1、W3')
  expect(fields()[0].value).toBe('')
  await fill(fields()[0],'60')
  await click('确定')
  await create()
  expect(saved.map(day => day.exercises[1].sets[0].target_weight)).toEqual(['55','60','55'])
})
it('R1-3 keeps the original training dates across a skipped week in a dated plan', async () => {
  await open([{ ...week(0), start_date:'2026-12-07' }, failed(1,'DAYS_UNCLEAR'), { ...week(2), start_date:'2026-12-21' }])
  await click('不导这一周')
  await create()
  const weeks = created.mock.calls[0][0].weeks
  expect(weeks.flatMap(w => w.days.filter(d => d.rows.length).map(d => d.dateLabel))).toEqual(['12/7','12/21'])
  expect(weeks[1].days.every(day => day.rest)).toBe(true)
  expect(saved.map(d => d.week_number)).toEqual([1,3])
})
it('R1-3 joins the remaining weeks in an undated plan', async () => {
  await open([week(0), failed(1,'DAYS_UNCLEAR'), week(2)])
  await click('不导这一周')
  await create()
  expect(saved.map(d => d.week_number)).toEqual([1,2])
})
it('accepts column ranges with neighboring context and restricts the retry to those cells', async () => {
  await open([week(0),failed(1,'REGION_SUSPECT')],true)
  expect(host.textContent).toContain('从哪一列到哪一列')
  await click('C')
  await click('H')
  expect(fields().map(i => i.value)).toEqual(['C','H'])
  await click('确定')
  expect([...new Set(weeksApi.mock.calls[1][0].weeks[0].cells.map(c => c[1]))]).toEqual([3,4,5,6,7,8])
})
it('keeps an unreadable-only day even if it has no successful exercise in days', async () => {
  const w = week(0, [{ ...missing('臀桥'), day_index:2, weekday:2 }])
  await open([w])
  await click('3 组')
  const rows = await create()
  expect(rows.map(r => r.name)).toEqual(['哑铃','臀桥'])
})

it('shows the current sheet on focus and uses the approved card, table and input measurements', async () => {
  await open([mismatch(0), mismatch(1)])
  const style = document.createElement('style')
  style.textContent = ['weekday-questions','import-questions','import'].map(name =>
    readFileSync(`src/features/plan-editor/import/${name}.css`, 'utf8')).join('\n')
  host.append(style)
  const css = (selector: string) => getComputedStyle(host.querySelector(selector)!)
  const card = css('.import-question')
  expect([card.padding,card.gap,card.borderRadius,card.backgroundColor]).toEqual(['18px','14px','14px','rgb(255, 251, 235)'])
  expect(css('.answers .opt').minHeight).toBe('46px')
  expect(css('.own input').width).toBe('56px')
  expect(css('.weekday-sheet').height).toBe('232px')
  expect(css('.weeks button[aria-pressed=true]').borderColor).toBe('rgb(253, 230, 138)')
  await act(async () => fields()[1].focus())
  expect(host.querySelector('.hit')?.getAttribute('aria-label')).toBe('B30')
  await fill(fields()[1], '1000')
  expect(css('input[aria-invalid=true]').color).toBe('rgb(185, 28, 28)')
})
it('keeps the other track and validates slash-separated missing intensities', async () => {
  await open([week(0,[{ ...problem, reason:'SETS_VALUES_MISMATCH', detail:{track:'intensity',sets:4,got:2},
    parsed:{ ...exercise('腿举'), sets:4, weight_values:['100','105','110','115'], intensity_kind:'rir', intensity_values:['4','3'] } }])])
  expect(host.textContent).toContain('第 3、4 组')
  expect(button('都和第 2 组一样')).toBeDefined()
  for (const v of ['1','1/0/0','1/10','2/1.5']) {
    await fill(fields()[0],v)
    expect(button('确定').disabled).toBe(true)
  }
  await fill(fields()[0], '2/0')
  await click('确定')
  const rows = await create()
  expect(rows[1].boxes.map(b => b.val)).toEqual(['100','105','110','115'])
  expect(rows[1].intensityBoxes?.map(b => b.val)).toEqual(['4','3','2','0'])
})
it('hides all retry controls on quota failure including the day-start and range pickers', async () => {
  await open([partial(), failed(1,'DAYS_UNCLEAR'), failed(2,'REGION_SUSPECT'), failed(3,'SERVICE_UNAVAILABLE')])
  weeksApi.mockResolvedValueOnce(Response.json({error:'IMPORT_WEEK_CALL_LIMIT'},{status:409}))
  await click('再试一次')
  expect(fields()).toHaveLength(0)
  expect(host.querySelector('table button')).toBeNull()
  expect(button('再读这一天')).toBeUndefined()
  expect(button('再试一次')).toBeUndefined()
  expect(button('这天先空着')).toBeDefined()
  expect(button('不导这一周')).toBeDefined()
})

it('14 retains a newly identified training day over a later rest placeholder on retry', async () => {
  const w = partial()
  w.days[1].weekday = null
  w.days.push({ day_index:4, weekday:2, rest:true, exercises:[] })
  await open([w])
  await click('周三')
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [{ index: 0, start_date: null,
    days: [{ day_index: 2, weekday: 2, rest: false, exercises: [exercise('腿举')] }] }] }))
  await click('再读这一天')
  expect((await create()).map(r => r.name)).toEqual(['哑铃','腿举','臀桥'])
})

it('R1-1 sends the confirmed W2 starts with every day retry until the day is read', async () => {
  await open([week(0), failed(1, 'DAYS_UNCLEAR')])
  const w = { ...partial(), index: 1 }
  const starts = { axis: 'row', at: [27,33,39] }
  await fill(fields()[0], '27/33/39')
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [w] }))
  await click('确定')
  expect(weeksApi.mock.calls[1][0].weeks[0].day_starts).toEqual(starts)
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [w] }))
  await click('再读这一天')
  expect(weeksApi.mock.calls[2][0].weeks).toEqual([
    expect.objectContaining({ index: 1, only_days: [2], day_starts: starts }),
  ])
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [{ index: 1, start_date: null, days: [
    { day_index: 2, weekday: 2, rest: false, exercises: [exercise('腿举')] },
  ] }] }))
  await click('再读这一天')
  expect(weeksApi.mock.calls[3][0].weeks[0].day_starts).toEqual(starts)
  expect((await create()).map(r => r.name)).toEqual(['哑铃','哑铃','腿举','臀桥'])
})
it('R1-1 keeps starts local to their week during a grouped retry and clears them on a new region', async () => {
  await open([failed(0, 'SERVICE_UNAVAILABLE'), failed(1, 'DAYS_UNCLEAR')])
  await fill(fields()[0], '27/33/39')
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [failed(1,'SERVICE_UNAVAILABLE')] }))
  await click('确定')
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [week(0), failed(1,'REGION_SUSPECT')] }))
  await click('再试一次')
  expect(weeksApi.mock.calls[2][0].weeks.map(w => w.day_starts)).toEqual([undefined, {axis:'row',at:[27,33,39]}])
  await fill(fields()[0], '24')
  await fill(fields()[1], '43')
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [{ ...partial(), index: 1 }] }))
  await click('确定')
  expect(weeksApi.mock.calls[3][0].weeks[0]).not.toHaveProperty('day_starts')
  await click('再读这一天')
  expect(weeksApi.mock.calls[4][0].weeks[0]).not.toHaveProperty('day_starts')
})
it('R1-1 clears column starts when replacing the source spreadsheet', async () => {
  await open([failed(0,'DAYS_UNCLEAR'), week(1)], true)
  await fill(fields()[0], 'C/F')
  weeksApi.mockResolvedValueOnce(Response.json({ weeks: [partial()] }))
  await click('确定')
  await click('再读这一天')
  expect(weeksApi.mock.calls[2][0].weeks[0].day_starts).toEqual({axis:'col',at:[3,6]})
  await click(S.sheetImport.reselect)
  await click(S.sheetImport.changeSource)
  await fill(host.querySelector('textarea')!, '新表\t3\t10')
  await click(S.sheetImport.start)
  await click(S.sheetImport.recognize(2))
  expect(weeksApi.mock.calls[3][0].weeks[0]).not.toHaveProperty('day_starts')
})

it.each([false,true])('R1-2 keeps valid blank reps for editor review, unparsed weight=%s', async weight => {
  const w = week(0)
  w.days[0].exercises = [{
    ...exercise('平板支撑'), sets: 3, reps: '', weight_values: weight ? [] : ['10','10','10'],
    unparsed: weight ? [{ field: 'weight', text: '看状态' }] : undefined,
  }]
  await open([w])
  if (weight) {
    expect(host.querySelector('.import-question > p')?.textContent).toContain('重量写着 看状态')
    await fill(fields()[0], '10')
    await click('确定')
  }
  expect(host.querySelector('.import-question')).toBeNull()
  const [row] = await create()
  expect(row).toMatchObject({ name: '平板支撑', reps: '' })
  expect(row.boxes.map(b => b.val)).toEqual(['10','10','10'])
  expect(findIssueRows(created.mock.calls[0][0].weeks)).toEqual([{ rowId: row.id, kind: 'noSets' }])
})
it('R1-2 still asks for missing reps on an unreadable row after fixing its name', async () => {
  await open([week(0,[missing(null,null,3)])])
  await fill(fields()[0], '臀桥')
  await click('确定')
  expect(host.querySelector('.import-question > p')?.textContent).toContain('次数没读出来')
  await fill(fields()[0], '12')
  await click('确定')
  expect((await create())[1].reps).toBe('12')
})

it.each(['zh','zh-Hant'] as const)('R1-4 separates the week and failed day in %s', async locale => {
  setLocale(locale)
  await open([week(0), week(1), week(2), { ...partial(), index: 3 }])
  expect(host.querySelector('.import-question > p')?.textContent).toContain('W4 的 DAY2 周三')
})
it.each([1,2])('R1-4 agrees with the number of unavailable weeks in English (%i)', async count => {
  setLocale('en')
  await open([week(0),week(1),week(2),week(3),
    ...Array.from({length:count}, (_,i) => failed(4+i,'SERVICE_UNAVAILABLE'))])
  expect(host.querySelector('.import-question > p')?.textContent).toContain(
    count === 1 ? 'W5 hasn’t been read' : 'W5, W6 haven’t been read')
})

it('R1-5 highlights the set count and weight list and copies the first highlighted cell', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const w = mismatch(0)
  w.unreadable![0].source_cells = [[8,1],[8,4],[8,3],[8,2],[8,5]]
  await open([w], false, ['哈克深蹲','4','8','100/105/110 kg','7'])
  expect([...host.querySelectorAll('.hit')].map(cell => cell.getAttribute('aria-label'))).toEqual(['B8','D8'])
  expect(host.querySelector('.weekday-location')?.textContent).toContain('W1 · B8')
  await click('复制位置')
  expect(writeText).toHaveBeenCalledWith('Training!B8')
})
it.each([true,false])('R1-5 narrows excess intensity highlights only for a complete source match (%s)', async matches => {
  const w = week(0,[{
    ...problem, source_cells:[[8,1],[8,2],[8,3],[8,4],[8,5]], reason:'SETS_VALUES_MISMATCH',
    detail:{track:'intensity',sets:3,got:4},
    parsed:{ ...exercise('腿举'),sets:3,weight_values:[],intensity_kind:'rpe',intensity_values:['6','7','7.5','8'] },
  }])
  await open([w], false, ['腿举','3组','12','130', matches ? 'RPE 6 / 7 / 7.5 / 8' : 'RPE 6 / 7 / 7.5 / 8.5'])
  expect([...host.querySelectorAll('.hit')].map(cell => cell.getAttribute('aria-label')))
    .toEqual(matches ? ['B8','E8'] : ['A8','B8','C8','D8','E8'])
  expect(host.querySelector('.weekday-location')?.textContent).toContain(matches ? 'W1 · B8' : 'W1 · A8')
})

it('R1-5 distinguishes a combined set and rep cell from the same numbers in the weight list', async () => {
  const w = week(0,[{
    ...problem, source_cells:[[8,1],[8,2],[8,3],[8,4]], reason:'SETS_VALUES_MISMATCH',
    detail:{track:'weight',sets:4,got:2},
    parsed:{ ...exercise('哈克深蹲'),sets:4,weight_values:['4','8'] },
  }])
  await open([w], false, ['哈克深蹲','4×8','RPE 7','4/8 kg'])
  expect([...host.querySelectorAll('.hit')].map(cell => cell.getAttribute('aria-label'))).toEqual(['B8','D8'])
})
it('R1-5 avoids guessing between identical unlabelled rep and weight cells', async () => {
  const w = week(0,[{
    ...problem, source_cells:[[8,1],[8,2],[8,3],[8,4]], reason:'SETS_VALUES_MISMATCH',
    detail:{track:'weight',sets:4,got:1},
    parsed:{ ...exercise('哈克深蹲'),sets:4,weight_values:['8'] },
  }])
  await open([w], false, ['哈克深蹲','4','8','8'])
  expect([...host.querySelectorAll('.hit')].map(cell => cell.getAttribute('aria-label'))).toEqual(['A8','B8','C8','D8'])
})

function missingSetsWithLoad(reps: string | null = '8'): UnreadableExercise {
  return {
    ...problem, source_cells: [[8,1],[8,3],[8,4],[8,5]], reason: 'MISSING_SETS', detail: {},
    parsed: {
      name: '臀桥', sets: null, reps, weight_values: ['80'], intensity_kind: 'rpe', intensity_values: ['7'],
      note: '', family_guess: null, flags: [],
    },
  }
}

it.each([false,true])('R2-1 applies one weight and RPE to every newly supplied set (train=%s)', async train => {
  const row = missingSetsWithLoad(train ? null : '8')
  await open([week(0,[row])], false, ['臀桥','',train ? '' : '8','80','RPE 7'])
  if (train) {
    await click('要练')
    await fill(fields()[0], '3')
    await fill(fields()[1], '15')
    await click('确定')
  } else await click('3 组')
  expect(host.querySelector('.import-question > p')?.textContent).toBeUndefined()
  await create()
  expect(saved[0].exercises[1].sets).toMatchObject(Array(3).fill({
    target_reps: train ? 15 : 8, target_weight: '80', load_mode: 'rpe', target_rpe: '7',
  }))
})

it.each(['weight','intensity'] as const)('R2-1 still asks about two %s values after choosing three sets', async track => {
  const row = missingSetsWithLoad()
  if (track === 'weight') row.parsed.weight_values = ['80','85']
  else row.parsed.intensity_values = ['7','8']
  await open([week(0,[row])])
  await click('3 组')
  expect(host.querySelector('.import-question > p')?.textContent).toContain(
    track === 'weight' ? '只有 2 个重量' : '只有 2 个RPE')
  await click('和第 2 组一样')
  await create()
  const sets = saved[0].exercises[1].sets
  expect(sets.map(s => s.target_weight)).toEqual(track === 'weight' ? ['80','85','85'] : ['80','80','80'])
  expect(sets.map(s => s.target_rpe)).toEqual(track === 'intensity' ? ['7','8','8'] : ['7','7','7'])
})

it('R2-1 keeps the mismatch question for a set count already present in the sheet', async () => {
  const row = missingSetsWithLoad()
  await open([week(0,[{ ...problem, reason:'SETS_VALUES_MISMATCH', detail:{track:'weight',sets:3,got:1},
    parsed:{ ...row.parsed, sets:3, intensity_values:['7','7','7'] } }])])
  expect(host.querySelector('.import-question > p')?.textContent).toContain('只有 1 个重量')
  expect(button(S.sheetImport.create).disabled).toBe(true)
})

it('R2-2 keeps the original load and effort in the zero-set note through draft creation and recovery', async () => {
  await open([week(0,[missingSetsWithLoad()])], false, ['臀桥','','8','80','@7'])
  await click('先空着，进编辑器补')
  const [,row] = await create()
  expect(row).toMatchObject({ name:'臀桥', boxes:[], importDoubts:['left_blank'] })
  expect(row.note).toContain('80 kg')
  expect(row.note).toContain('RPE 7')
  expect(revisions.at(-1)?.[0].days[0].rows[1].note).toBe(row.note)

  // Remount from an empty server tree, using the snapshot saved by the import itself.
  const { plan } = created.mock.calls[0][0]
  await act(async () => root.render(<PlanEditor initialWeeks={blockWeeks([[]])} weeksCount={1}
    currentPlanId={plan.id} planStartDate={plan.start_date} studentName="Synthetic" planName="Synthetic" />))
  await click('恢复')
  openBlockDay(host,1,0)
  const restored = host.querySelector(`[data-rowid="${row.id}"]`)!
  expect(restored.querySelector<HTMLTextAreaElement>('[data-c=note] textarea')?.value).toBe(row.note)
  expect(restored.querySelector('.import-doubt-label')?.textContent).toBe('先空着')
})

it('R2-3 groups two detailed mismatches with different weights into one fourth-set question', async () => {
  const weights = [['100','105','110'], ['102.5','107.5','112.5']]
  const weeks = weights.map((values, index) => {
    const r = 8 + index * 22
    return week(index, [{
      day_index: 1, weekday: 0, source_cells: [[r,1],[r,2],[r,3],[r,4],[r,5]],
      reason: 'SETS_VALUES_MISMATCH', detail: { track:'weight', sets:4, got:3 },
      parsed: {
        name: '哈克深蹲', sets: 4, reps: '8', intensity_kind: 'rpe', intensity_values: ['7','7','7','7'],
        weight_values: values, note: '', family_guess: 'squat', flags: [],
      },
    }])
  })
  await open(weeks, false, ...weights.map(values => ['哈克深蹲','4','8',values.join('/'),'7']))
  expect(host.querySelectorAll('.import-question')).toHaveLength(1)
  expect(host.querySelector('.import-question > p')?.textContent).toContain('只有 3 个重量，第 4 组多重？')
  expect([...host.querySelectorAll('.weeks button')].map(b => b.textContent)).toEqual(['W1','W2'])
  expect(fields()).toHaveLength(2)
  await fill(fields()[0], '115')
  await fill(fields()[1], '117.5')
  await click('确定')
  await create()
  expect(saved.map(d => d.exercises[1].sets.map(s => s.target_weight))).toEqual([
    ['100','105','110','115'], ['102.5','107.5','112.5','117.5'],
  ])
})

it.each(['weight','intensity'] as const)('R2-1 keeps the singleton uniform when extra %s values increase the chosen count', async track => {
  const row = missingSetsWithLoad()
  if (track === 'weight') row.parsed.weight_values = ['80','85','90','95']
  else row.parsed.intensity_values = ['6','7','8','9']
  await open([week(0,[row])])
  await click('3 组')
  await click('做 4 组')
  expect(host.querySelector('.import-question > p')?.textContent).toBeUndefined()
  await create()
  const sets = saved[0].exercises[1].sets
  expect(sets.map(s => s.target_weight)).toEqual(track === 'weight' ? ['80','85','90','95'] : ['80','80','80','80'])
  expect(sets.map(s => s.target_rpe)).toEqual(track === 'intensity' ? ['6','7','8','9'] : ['7','7','7','7'])
})

it('R2-1 rechecks multiple weights if the RPE answer adds another set', async () => {
  const row = missingSetsWithLoad()
  row.parsed.weight_values = ['80','85','90']
  row.parsed.intensity_values = ['6','7','8','9']
  await open([week(0,[row])], false, ['臀桥','','8','80/85/90','6/7/8/9'])
  await click('3 组')
  await click('做 4 组')
  expect(host.querySelector('.import-question > p')?.textContent).toContain('只有 3 个重量，第 4 组多重？')
  expect(button(S.sheetImport.create).disabled).toBe(true)
  await fill(fields()[0], '95')
  await click('确定')
  await create()
  expect(saved[0].exercises[1].sets.map(s => [s.target_weight, s.target_rpe])).toEqual([
    ['80','6'], ['85','7'], ['90','8'], ['95','9'],
  ])
})

it('060-B saves the fourth set as the reference and shows it in the imported brick and card', async () => {
  const w = week(0)
  w.days[0].exercises = [
    { ...exercise('竞技卧推'), sets: 4, weight_values: ['60','65','70','75'] },
    { ...exercise('哑铃'), sets: 2, weight_values: ['40','45'], note: '60%top', flags: ['note_fallback'],
      unparsed: [{ field: 'intensity', text: '60%top' }] },
  ]
  await open([w])
  expect(host.querySelector('.import-question')).toBeNull()
  expect(host.querySelector('[data-doubt-count=note_fallback] b')?.textContent).toBe('0')
  const [source, row] = await create()
  const ref = { rowKey: source.rowKey, setNumber: 4 }
  expect(source.rowKey).toBeTruthy()
  expect(row).toMatchObject({ reference: ref, pctAnchor: 'top_set', note: '' })
  expect(revisions[0][0].days[0].rows[1].reference).toEqual(ref)
  const [base, dependent] = saved[0].exercises
  expect(base.row_key).toBe(source.rowKey)
  expect(dependent.sets).toMatchObject(['40','45'].map(target_weight => ({
    load_mode: 'pct', target_pct: '60', pct_anchor: 'top_set', target_weight,
    ref_row_key: base.row_key, ref_set_number: 4,
  })))

  const { weeks } = created.mock.calls[0][0]
  expect(findIssueRows(weeks)).toEqual([])
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="Synthetic" planName="Synthetic" />))
  expect(host.querySelectorAll('code')[1].textContent).toContain('60% 竞技卧推 第 4 组')
  openBlockDay(host, 1, 0)
  expect(host.querySelector('.set-reference')?.textContent).toContain('竞技卧推 · 第 4 组')
})

it('060-B keeps the one-set reference without a supplied weight even with free weight enabled', async () => {
  vi.stubEnv('VITE_FREE_WEIGHT_ENABLED', 'true')
  try {
    const w = week(0)
    w.days[0].exercises.push({ ...exercise('臀桥'), weight_values: [],
      unparsed: [{ field: 'intensity', text: '77.5% top set' }] })
    await open([w])
    const [source] = await create()
    expect(saved[0].exercises[1].sets).toMatchObject([{
      ref_row_key: source.rowKey, ref_set_number: 1, pct_anchor: 'top_set',
      load_mode: 'pct', target_pct: '77.5', target_weight: null,
    }])
  } finally {
    vi.unstubAllEnvs()
  }
})

function relativeRow(text = '65%top组'): AIExercise {
  return { ...exercise('臀桥'), source_cells: [[10, 1]], unparsed: [{ field: 'intensity', text }] }
}

it('060-B binds to the last split row after skipping the intervening exercise', async () => {
  const w = week(0, [{ ...problem, reason: 'UNSPLIT_SETS', parsed: exercise('竞技卧推'),
    detail: { segments: [{ sets: 1, reps: '5', weight: '70' }, { sets: 3, reps: '3', weight: '80' }] } }])
  w.days[0].exercises.push({ ...exercise(), source_cells: [[9, 1]], unparsed: [{ field: 'reps', text: '?' }] }, relativeRow())
  await open([w])
  await click('两段都做')
  await click('不导这个动作')
  const rows = await create()
  expect(rows).toHaveLength(4)
  expect(rows[2].boxes).toHaveLength(3)
  expect(rows[3].reference).toEqual({ rowKey: rows[2].rowKey, setNumber: 3 })
  expect(saved[0].exercises[3].sets[0]).toMatchObject({ ref_row_key: rows[2].rowKey, ref_set_number: 3 })
})

it('060-B requires review for the first row of a day, consecutive percentages and a zero-set predecessor', async () => {
  const w = week(0)
  w.days.push({ day_index: 2, weekday: 1, rest: false, exercises: [
    relativeRow(), exercise(), relativeRow(), relativeRow(),
    { ...exercise(), sets: 0, weight_values: [], unparsed: [{ field: 'reps', text: '?' }] }, relativeRow(),
  ] })
  await open([w])
  await click('先空着，进编辑器补')
  const [, first, source, valid, consecutive, empty, last] = await create()
  expect(valid.reference).toEqual({ rowKey: source.rowKey, setNumber: 1 })
  const issues = findIssueRows(created.mock.calls[0][0].weeks)
  for (const row of [first, consecutive, last]) {
    expect(row).toMatchObject({ reference: null, pctAnchor: 'top_set', intensity: { mode: 'pct', value: '65' } })
    expect(issues).toContainEqual({ rowId: row.id, kind: 'target' })
  }
  expect(empty.boxes).toHaveLength(0)
})

it('060-B retains 200% in the snapshot and flags it under the existing editor limits', async () => {
  const w = week(0)
  w.days[0].exercises.push(relativeRow('200%top'))
  await open([w])
  const [source, row] = await create()
  expect(revisions.at(-1)?.[0].days[0].rows[1]).toMatchObject({
    intensity: { mode: 'pct', value: '200' }, reference: { rowKey: source.rowKey, setNumber: 1 },
  })
  expect(findIssueRows(created.mock.calls[0][0].weeks)).toEqual([{ rowId: row.id, kind: 'noSets' }])
  expect(saved[0].exercises[1].sets).toEqual([])
})

it('060-B keeps a uniform percentage when the coach defers the set count', async () => {
  const w = week(0)
  w.days[0].exercises.push({ ...relativeRow(), sets: 0, weight_values: [], note: '65%top组' })
  await open([w])
  await click('先空着，进编辑器补')
  const [source, row] = await create()
  expect(saved[0].exercises[1].sets).toEqual([])
  expect(revisions.at(-1)?.[0].days[0].rows[1]).toMatchObject({
    boxes: [], intensity: { mode: 'pct', value: '65' }, reference: { rowKey: source.rowKey, setNumber: 1 },
    importDoubts: ['left_blank'],
  })
  expect(row.note).not.toContain('65%top组')
  const { weeks } = created.mock.calls[0][0]
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="Synthetic" planName="Synthetic" />))
  openBlockDay(host, 1, 0)
  const cardRow = host.querySelector(`[data-rowid="${row.id}"]`)!
  await fill(cardRow.querySelector('[data-c=sets] input')!, '3')
  expect(cardRow.querySelector<HTMLInputElement>('[data-c=int] input')?.value).toBe('65')
})
