import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { it, expect, vi } from 'vitest'
import { BatchDialog } from './BatchDialog'
import type { BatchSession } from './session'
import { CycleRow, ImportPage } from './ImportPage'
import type { Group, Row } from './groups'
import { BatchQuestions, DateQuestion } from './BatchQuestions'
import { newPart, review } from './plan'
import { newRowKey } from '../../references'
import { BlockGrid } from '../../components/BlockGrid'
import { mapExercise, resizeWeeksForCount } from '../../mapping'
import { ExerciseIndex } from '../../exerciseIndex'
import { BatchQueue, type BatchApi } from './queue'
import type { ParsedFields } from '../../../../api/planImports'
import { S } from '../../../../i18n/strings'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
it('accepts up to 30 files, can explicitly type a matching name without binding it', async () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const start = vi.fn()
  await act(async () =>
    root.render(
      <BatchDialog
        students={[
          { id: '1', display_name: '甲' },
          { id: '2', display_name: '乙', bond_status: 'ended' },
        ]}
        onStart={start}
        onClose={() => {}}
      />,
    ),
  )
  const file = host.querySelector('input[type=file]')!
  Object.defineProperty(file, 'files', {
    value: Array.from({ length: 31 }, (_, i) => new File(['a'], '甲' + i + '.xls')),
  })
  await act(async () => {
    file.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(host.querySelector('[role=alert]')?.textContent).toContain('30')
  const click = async (text: string) =>
    act(async () => {
      ;[...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!.click()
    })
  await click('甲')
  expect(host.textContent).not.toContain('乙')
  const input = host.querySelector('input[aria-label="写个名字"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, ' 甲 ')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('好')
  await click('开始导入')
  const files = start.mock.calls[0][0]
  expect(files).toHaveLength(30)
  expect(files[0]).toMatchObject({ student_label: '甲', trainee_id: null })
  expect(files[1].trainee_id).toBe('1')
  await act(async () => root.unmount())
  host.remove()
})

it.each([
  ['queued', '排队'],
  ['reading', '识别中'],
  ['questions', '2 个问题'],
  ['date', '等日期'],
  ['failed', '重试'],
  ['history', '历史'],
  ['draft', '草稿'],
  ['duplicate', '仍要导入'],
  ['empty', '没有训练内容'],
] as const)('renders cycle state %s', async (state, label) => {
  const host = document.createElement('div'),
    root = createRoot(host)
  document.body.appendChild(host)
  const row: Row = {
    state,
    id: 'a',
    name: 'A',
    filename: 'F.xls',
    weeks: 2,
    pending: 2,
    estimated: true,
    start: '2026-11-02',
    error: '失败',
  }
  await act(async () =>
    root.render(<CycleRow row={row} multiple index={new ExerciseIndex([])} onRemove={() => {}} onOpen={() => {}} />),
  )
  expect(host.textContent).toContain(label)
  expect(host.textContent).toContain('F.xls')
  if (state === 'draft' || state === 'history') expect(host.textContent).toContain('看计划')
  await act(async () => root.unmount())
  host.remove()
})

it.each([
  ['2000-01-03', false, 'A'],
  ['2099-01-05', false, null],
  ['2099-01-05', true, 'A'],
] as const)(
  'only offers a missing name placeholder for editable blocks starting %s',
  async (start, editable, trainee_id) => {
    const api: BatchApi = {
      list: async () => [],
      parse: async () => [{ name: 'A', cells: [[1, 1, '4x8']] }],
      outline: async () => ({
        import_id: 'i',
        sheet: 'A',
        header_region: null,
        truncated_rows: 0,
        weeks: [{ index: 0, label: 'A', start_date: start, training_days: 1, region: { r1: 1, c1: 1, r2: 1, c2: 1 } }],
      }),
      read: async () => ({
        weeks: [
          {
            index: 0,
            start_date: start,
            days: [{ day_index: 1, weekday: 0, rest: false, exercises: [] }],
            unreadable: [
              {
                day_index: 1,
                weekday: 0,
                parsed: { sets: 4, reps: '8' } as ParsedFields,
                reason: 'MISSING_NAME',
                detail: {},
                source_cells: [[1, 1]],
              },
            ],
          },
        ],
      }),
      post: vi.fn(),
      exercise: vi.fn(),
      tempo: vi.fn(),
      assign: vi.fn(),
      remove: vi.fn(),
    }
    const index = new ExerciseIndex([])
    const q = new BatchQueue(api, { list: async () => [], save: async () => {}, remove: async () => {} }, () => index)
    await q.start()
    await q.add([{ file: new File(['a'], 'x.xls'), student_label: '甲', trainee_id }])
    await vi.waitFor(() => expect(q.groups[0].rows[0].state).toBe('questions'))
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <CycleRow
          row={q.groups[0].rows[0]}
          queue={q}
          index={index}
          multiple={false}
          onOpen={() => {}}
          onRemove={() => {}}
        />,
      ),
    )
    expect(host.textContent?.includes(S.importQuestions.blank)).toBe(editable)
    expect(host.textContent).toContain(S.importQuestions.skip)
    await act(async () => root.unmount())
    host.remove()
  },
)

it.each([
  ['2026-12-21', false],
  ['2026-12-22', true],
] as const)('judges by the furthest timezone whether a block from %s can hold a blank name', async (start, editable) => {
  // Tokyo has already reached the 28th, so a plan ending on the 27th is history there.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T15:30:00Z') })
  const day = { day_index: 1, weekday: 0, rest: false, exercises: [] }
  const unreadable = { day_index: 1, weekday: 0, parsed: { sets: 4, reps: '8' } as ParsedFields, reason: 'MISSING_NAME' as const, detail: {}, source_cells: [[1, 1]] as [number, number][] }
  const region = { r1: 1, c1: 1, r2: 1, c2: 1 }
  const block = { id: 'b', label: 'B', sheets: ['A'], header_region_by_sheet: {}, weeks: [{ index: 0, label: 'A', start_date: start, training_days: 1, region }] }
  const part = newPart({ name: 'B', block, indexes: [0] }, newRowKey(), 0)
  part.results = [{ index: 0, start_date: start, days: [day], unreadable: [unreadable] }]
  const detail = review(part, [{ name: 'A', cells: [[1, 1, '4x8']] }])
  const row = { id: part.id, bound: true, start, weeks: 1, pending: 1, state: 'questions', part, detail } as unknown as Row
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<BatchQuestions row={row} queue={{} as BatchQueue} index={new ExerciseIndex([])} />))
  expect(host.textContent!.includes(S.importQuestions.blank)).toBe(editable)
  await act(async () => root.unmount())
  vi.useRealTimers()
})

it.each([
  ['2026-12-21', false],
  ['2026-12-22', true],
] as const)('offers to leave an unread day of a block from %s blank only while it can stay a draft', async (start, editable) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T15:30:00Z') })
  const region = { r1: 1, c1: 1, r2: 1, c2: 1 }
  const block = { id: 'b', label: 'B', sheets: ['A'], header_region_by_sheet: {}, weeks: [{ index: 0, label: 'A', start_date: start, training_days: 2, region }] }
  const part = newPart({ name: 'B', block, indexes: [0] }, newRowKey(), 0)
  const exercise = { name: 'X', sets: 1, reps: '5', note: '', source_cells: [], flags: [], family_guess: null, intensity_kind: null, intensity_values: [], weight_values: ['50'] }
  part.results = [{ index: 0, start_date: start, days: [
    { day_index: 1, weekday: 0, rest: false, exercises: [exercise] },
    { day_index: 2, weekday: 2, rest: false, exercises: [], failed: 'INCOMPLETE' },
  ] }]
  const detail = review(part, [{ name: 'A', cells: [[1, 1, 'x']] }])
  const row = { id: part.id, bound: true, start, weeks: 1, pending: 1, state: 'questions', part, detail } as unknown as Row
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<BatchQuestions row={row} queue={{} as BatchQueue} index={new ExerciseIndex([])} />))
  expect(host.textContent!.includes(S.importQuestions.blankDay(false))).toBe(editable)
  expect(host.textContent).toContain(S.importQuestions.skipDay(false))
  await act(async () => root.unmount())
  vi.useRealTimers()
})

it.each(['name', 'day'])('does not offer to leave a %s blank in a block that will be split', async (broken) => {
  const region = { r1: 1, c1: 1, r2: 1, c2: 1 }
  const weeks = Array.from({ length: 13 }, (_, index) => ({ index, label: 'A', start_date: new Date(Date.UTC(2099, 0, 5 + index * 7)).toISOString().slice(0, 10), training_days: 1, region }))
  const block = { id: 'b', label: 'B', sheets: ['A'], header_region_by_sheet: {}, weeks }
  const part = newPart({ name: 'B', block, indexes: weeks.map((w) => w.index) }, newRowKey(), 0)
  const exercise = { name: 'X', sets: 1, reps: '5', note: '', source_cells: [], flags: [], family_guess: null, intensity_kind: null, intensity_values: [], weight_values: ['50'] }
  part.results = weeks.map(({ index, start_date }) => ({ index, start_date, days: [{ day_index: 1, weekday: 0, rest: false, exercises: [exercise] }] }))
  // Only the last week is unclear, so what has been read so far would still fit one plan.
  const last = { index: 12, start_date: weeks[12].start_date }
  part.results[12] = broken === 'day'
    ? { ...last, days: [{ day_index: 1, weekday: 0, rest: false, exercises: [], failed: 'INCOMPLETE' }] }
    : { ...last, days: [], unreadable: [{ day_index: 1, weekday: 0, parsed: { sets: 4, reps: '8' } as ParsedFields, reason: 'MISSING_NAME', detail: {}, source_cells: [[1, 1]] }] }
  const detail = review(part, [{ name: 'A', cells: [[1, 1, 'x']] }])
  const row = { id: part.id, bound: true, start: weeks[0].start_date, weeks: 13, pending: 1, state: 'questions', part, detail } as unknown as Row
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<BatchQuestions row={row} queue={{} as BatchQueue} index={new ExerciseIndex([])} />))
  expect(host.textContent).not.toContain('先空着')
  expect(host.textContent).toContain(broken === 'day' ? S.importQuestions.skipDay(false) : S.importQuestions.skip)
  await act(async () => root.unmount())
})

it('lets the coach pick the latest cycle between two files with one name', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const dates = ['x', 'y'].map((id) => ({ id, fileId: id, name: '周期', filename: 'A.xlsx', weeks: 4, count: 1, days: [0] }))
  const date = vi.fn()
  await act(async () => root.render(<DateQuestion group={{ dates } as unknown as Group} queue={{ date } as unknown as BatchQueue} />))
  const select = host.querySelector('select')!
  expect(select.options).toHaveLength(2)
  const set = async (el: HTMLElement, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
      el.dispatchEvent(new Event(el === select ? 'change' : 'input', { bubbles: true }))
    })
  await set(select, 'x')
  await set(host.querySelector('input')!, '2026-01-05')
  await act(async () => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(date.mock.calls[0].slice(1)).toEqual(['x', '2026-01-05', [0]])
  await act(async () => root.unmount())
})

it.each([true, false])('shows the note instead of empty sets in a read-only grid (readOnly=%s)', async (readOnly) => {
  const saved = (id: string, notes: string | null) => mapExercise({ id, exercise_id: id, sort_order: 0, is_main_lift: false, target: null, notes, sets: [] } as unknown as Parameters<typeof mapExercise>[0], new Map([['a', { name: '平板支撑', custom: false }], ['b', { name: '髋部激活', custom: false }]]))
  const weeks = resizeWeeksForCount([], 1, '2026-01-05')
  weeks[0].days[0] = { ...weeks[0].days[0], rest: false, rows: [saved('a', '慢放 · 3×30s'), saved('b', null)] }
  const noop = () => {}
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<BlockGrid weeks={weeks} startDate="2026-01-05" layout="by-week" readOnly={readOnly} weekdays={[0]} extraWeekdays={[]}
    editing={null} selection={[]} selectedRows={new Set()} selectedDays={new Set()} videoGroups={new Map()} rowTier={() => 'aux'}
    renderCapacity={() => null} renderDay={() => null} canCopyWeekToNext={() => false} onLayout={noop} onOpenVideo={noop} onOpen={noop}
    onClose={noop} onSelectRow={noop} onReorderRow={noop} onRowDragState={noop} onSelectRectangle={noop} onInsert={noop} onFill={noop}
    onWeekday={noop} onCopyWeekToNext={noop} onContext={noop} />))
  const [plank, activation] = [...host.querySelectorAll('.block-brick code')].map((code) => code.textContent)
  expect(plank).toBe(readOnly ? '慢放 · 3×30s' : '—×—')
  expect(activation).toBe('—×—')
  await act(async () => root.unmount())
})

it('offers retry but no plan count or assignment on a file-only card', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const session = {
    students: [{ id: 's', display_name: 'S' }],
    name: () => 'A',
    groups: [
      {
        key: 'A',
        student_label: 'A',
        unbound: true,
        total: 0,
        pending: 1,
        dates: [],
        rows: [{ id: 'f', name: 'A.xlsx', state: 'failed', error: 'error' }],
      },
    ],
  } as unknown as BatchSession
  await act(async () =>
    root.render(<ImportPage session={session} catalog={new Map()} index={new ExerciseIndex([])} open={vi.fn()} />),
  )
  const card = host.querySelector('article')!
  expect(card.textContent).toContain(S.common.retry)
  expect(card.textContent).not.toContain(S.batch.assign)
  expect(card.textContent).not.toContain(S.batch.plans(0))
  await act(async () => root.unmount())
})

it('shows full progress and keeps the optional duplicate action out of question navigation', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const force = vi.fn()
  const session = {
    queue: { force },
    name: () => 'A',
    students: [],
    groups: [
      {
        key: 'A',
        student_label: 'A',
        total: 1,
        pending: 0,
        dates: [],
        rows: [
          { id: 'a', name: '甲', state: 'draft', item: {} },
          { id: 'b', name: '乙', state: 'duplicate', duplicate: 'A.xlsx' },
        ],
      },
    ],
  } as unknown as BatchSession
  await act(async () =>
    root.render(<ImportPage session={session} catalog={new Map()} index={new ExerciseIndex([])} open={vi.fn()} />),
  )
  expect(host.textContent).toContain(S.batch.progress(2, 2))
  expect(host.querySelector('progress')?.position).toBe(1)
  expect(host.querySelector('[data-answer]')).toBeNull()
  const duplicate = host.querySelector('[data-state=duplicate]')!
  expect(duplicate.textContent).toContain(S.batch.duplicate('A.xlsx'))
  const button = duplicate.querySelector('button')!
  expect(button.textContent).toBe(S.batch.force)
  await act(async () => button.click())
  expect(force).toHaveBeenCalledWith('b')
  await act(async () => root.unmount())
})

it('allows a spectator to view plans but not mutate them', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const session = {
    readOnly: true,
    students: [{ id: 's' }],
    name: () => 'A',
    groups: [
      {
        key: 'a',
        student_label: 'A',
        unbound: true,
        total: 1,
        pending: 0,
        dates: [],
        rows: [{ id: '1', name: 'A', item: {}, state: 'draft' }],
      },
    ],
  } as unknown as BatchSession
  await act(async () =>
    root.render(<ImportPage session={session} catalog={new Map()} index={new ExerciseIndex([])} open={vi.fn()} />),
  )
  expect(host.textContent).toContain('正在另一个标签页导入')
  expect(host.textContent).toContain(S.batch.view)
  expect(host.textContent).not.toContain(S.batch.assign)
  expect(host.querySelector('.bi-remove')).toBeNull()
  await act(async () => root.unmount())
})
it('rejects an oversized file at selection without rejecting its neighbor', async () => {
  const host = document.createElement('div'),
    root = createRoot(host)
  const start = vi.fn()
  await act(async () => root.render(<BatchDialog students={[]} onClose={vi.fn()} onStart={start} />))
  const input = host.querySelector('input[type=file]')!
  const big = new File(['x'], '大.xlsx')
  Object.defineProperty(big, 'size', { value: 10485761 })
  Object.defineProperty(input, 'files', { value: [big, new File(['y'], '小.xlsx')] })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(host.textContent).toContain('10 MB')
  expect(host.querySelectorAll('.batch-owner')).toHaveLength(1)
  await act(async () => root.unmount())
})
