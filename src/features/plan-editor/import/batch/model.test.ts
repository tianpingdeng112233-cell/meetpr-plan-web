import { afterEach, expect, it, vi } from 'vitest'
import {
  guessStudent,
  nameBlocks,
  backdate,
  duplicateOf,
  mayHaveEnded,
  orderedParts,
  overviewRows,
  splitName,
  splitWeeks,
} from './model'
import type { ImportBlock } from '../../../../api/planImports'

it('matches the longest active alias or nickname and leaves stripped names unassigned', () => {
  const students = [
    { id: '1', alias: '甲', display_name: '乙' },
    { id: '2', display_name: '甲乙' },
    { id: '3', display_name: '甲乙丙', bond_status: 'ended' as const },
  ]
  expect(guessStudent('甲乙丙2026.xlsx', students)).toEqual({ student_label: '甲乙', trainee_id: '2' })
  expect(guessStudent('丙-2026年12月训练计划表最新版.xls', students)).toEqual({ student_label: '丙', trainee_id: null })
  expect(guessStudent('12.01-训练表.xlsx', students).student_label).toBe('')
})

function block(n: number, label = 'A'): ImportBlock {
  return {
    label,
    id: label,
    sheets: [label],
    header_region_by_sheet: {},
    weeks: Array.from({ length: n }, (_, index) => ({
      index,
      label: String(index),
      training_days: 3,
      start_date: null,
      region: { r1: 1, r2: 5, c1: 1, c2: 4 },
    })),
  }
}
it('reads a block as one cycle and balances its calendar weeks only when it is split', () => {
  const [part] = nameBlocks('file.xlsx', [block(14)])
  expect(part).toMatchObject({ name: 'file', indexes: Array.from({ length: 14 }, (_, i) => i) })
  expect([1, 12, 13, 14, 26].map(splitWeeks)).toEqual([[1], [12], [7, 6], [7, 7], [9, 9, 8]])
  expect([0, 1].map((i) => splitName(part.name, i, 2))).toEqual(['file（1）', 'file（2）'])
  expect(splitName('A', 0, 1)).toBe('A')
  expect(splitName('长'.repeat(60), 1, 2)).toBe('长'.repeat(57) + '（2）')
})
afterEach(() => void vi.useRealTimers())
it('treats a plan as possibly over once its last day has passed in any timezone', () => {
  // 00:30 on the 28th in Tokyo, still the 27th in Shanghai and London.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T15:30:00Z') })
  expect(mayHaveEnded('2026-12-21', 1)).toBe(true) // ends on the 27th
  expect(mayHaveEnded('2026-12-22', 1)).toBe(false) // ends on the 28th
})
const cycles = ['10', '2', '1'].map((id, i) => ({
  id,
  filename: i ? '2.xls' : '10.xls',
  name: 'B' + id,
  weeks: 2,
  count: i === 1 ? 2 : 3,
  days: [] as number[],
}))
it('orders files naturally, reverses descending blocks and anchors only undated plans', () => {
  const sorted = orderedParts(cycles)
  expect(sorted.map((p) => p.id)).toEqual(['1', '2', '10'])
  expect(backdate(sorted, '10', '2026-12-27', [0, 2, 4])).toEqual([
    { id: '1', start: '2026-11-30', estimated: true, days: [0, 2, 4] },
    { id: '2', start: '2026-12-14', estimated: true, days: [0, 3] },
    { id: '10', start: '2026-12-28', estimated: false, days: [0, 2, 4] },
  ])
  expect(backdate(sorted, '2', '2026-12-28', [1, 3]).at(-1)?.start).toBe('2026-12-29')
})
it('checks content and start date independently of the name', () => {
  const a = { start_date: '2026-01-01', plan_weeks: 2, content_hash: 'a', name: 'a' }
  expect(duplicateOf({ ...a, name: 'b' }, [a])).toBe(a)
  expect(duplicateOf({ ...a, content_hash: 'b' }, [a])).toBeUndefined()
  expect(duplicateOf({ ...a, start_date: '2026-01-15' }, [a])).toBeUndefined()
})
it('counts pending questions per person and unassigned plans separately', () => {
  expect(
    overviewRows([
      { key: 'a', pending: 2, unbound: true, total: 3 },
      { key: 'b', pending: 0, unbound: false, total: 4 },
    ]),
  ).toEqual({ unfinished: [{ key: 'a', count: 2 }], unbound: [{ key: 'a', count: 3 }] })
})

it('uses only the first remaining filename segment unless an active student matches', () => {
  const names = ['甲 全年.xlsx', '甲-备赛.xlsx', '乙 2026下半年.xlsx', '甲_冬.xls', '甲（春）.xlsx', '甲.秋.csv']
  expect(names.map((name) => guessStudent(name, []).student_label)).toEqual(['甲', '甲', '乙', '甲', '甲', '甲'])
  expect(guessStudent('训练 甲-备赛.xlsx', [{ id: '1', display_name: '甲-备赛' }]).trainee_id).toBe('1')
})

it('names one block from the remainder or its own label and preserves multi-block names', () => {
  const winter = block(1, '冬季力量')
  expect(nameBlocks('甲 全年.xlsx', [winter], '甲')[0].name).toBe('全年')
  expect(nameBlocks('乙（训练）.xlsx', [winter], '乙')[0].name).toBe('冬季力量')
  expect(nameBlocks('甲.xlsx', [winter], '甲')[0].name).toBe('冬季力量')
  expect(nameBlocks('甲-全年.xlsx', [winter, block(1, '秋')], '甲').map((p) => p.name)).toEqual(['冬季力量', '秋'])
})

it('only lists an unbound name with no cycles under unfinished work', () => {
  expect(overviewRows([{ key: 'empty', pending: 1, unbound: true, total: 0 }])).toEqual({
    unfinished: [{ key: 'empty', count: 1 }],
    unbound: [],
  })
})

it.each([
  '计划',
  '训练表最新版',
  '2026年12月28日 计划',
  '2026-12-28',
  '12.28',
  '003',
  '最新 訓練計劃',
  'Training Plan 2026',
])('falls back to the block label for a generic or date-only title %s', (title) => {
  const parts = nameBlocks('学员A ' + title + '.xlsx', [block(14, '冬季力量')], '学员A')
  expect(parts.map((p) => p.name)).toEqual(['冬季力量'])
})

it.each(['全年', '备赛', '2026下半年', '备赛第2期训练计划', '2026-12 备赛 5×5'])(
  'preserves the original meaningful title %s including its numbers',
  (title) => {
    expect(nameBlocks('甲-' + title + '.xlsx', [block(1, '冬季力量')], '甲')[0].name).toBe(title)
  },
)

it.each([
  ['2026年12月', '2026年11月'],
  ['2027年1月', '2026年12月'],
  ['12月', '9月'],
  ['第3周期', '第2周期'],
])('orders descending %s and %s chronologically', (a, b) => {
  expect(orderedParts([a, b].map((name) => ({ name, filename: 'a' }))).map((p) => p.name)).toEqual([b, a])
})
it('puts the selected block last and lays the others out before it', () => {
  const parts = ['a', 'b'].map((id) => ({ id, weeks: 14, count: 1, days: [0] }))
  expect(backdate(parts, 'a', '2026-12-28', [0])).toEqual([
    { id: 'b', start: '2026-09-21', estimated: true, days: [0] },
    { id: 'a', start: '2026-12-28', estimated: false, days: [0] },
  ])
})
it('keeps same-named files apart when ordering their cycles', () => {
  const parts = ['周期2', '周期1', '周期5', '周期4'].map((name, i) => ({ name, filename: 'a', fileId: i < 2 ? 'x' : 'y' }))
  expect(orderedParts(parts).map((p) => p.name)).toEqual(['周期1', '周期2', '周期4', '周期5'])
})
