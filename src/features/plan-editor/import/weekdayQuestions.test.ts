import { expect, it } from 'vitest'
import type { AIWeek } from '../../../api/planImports'
import { applyWeekdayAnswers, weekdayQuestions } from './weekdayQuestions'

function week(index: number, weekdays: (number | null)[], label = 'DAY4 周末'): AIWeek {
  return { index, start_date: null, days: weekdays.map((weekday, i) => ({
    day_index: i + 1, weekday, rest: false, exercises: [],
    label: weekday === null ? { text: label, cell: [i + 1, 1] } : undefined,
  })) }
}

it('3 applies a trimmed label to the right day and its unreadable rows, leaving the source intact', () => {
  const a = week(0, [0, 1, 3, null])
  const b = week(1, [0, null, 2], ' DAY4 周末 ')
  b.unreadable = [1, 2].map(day_index => ({ day_index, weekday: day_index === 1 ? 0 : null,
    source_cells: [], parsed: { name: null, sets: null, reps: null, note: '', family_guess: null,
      flags: [], intensity_kind: null, intensity_values: [], weight_values: [] }, reason: 'OTHER', detail: {} }))
  const weeks = [a, b]
  const [q] = weekdayQuestions(weeks)
  expect(q.options).toEqual([5, 6, 4])
  const applied = applyWeekdayAnswers(weeks, weekdayQuestions(weeks, new Map([[q.key, 5]])))
  expect(applied.map(w => w.days.map(d => d.weekday))).toEqual([[0, 1, 3, 5], [0, 5, 2]])
  expect(applied[1].unreadable?.map(item => item.weekday)).toEqual([0, 5])
  expect(b.days[1].weekday).toBeNull()
  expect(b.unreadable[1].weekday).toBeNull()
})

it('4 follows the retained day, skipping occupied days, including when Sunday wraps', () => {
  const w = week(0, [3, 0, 4, null], 'DAY4 星期四')
  w.days[3].weekday_conflict = 1
  expect(weekdayQuestions([w])[0].options).toEqual([5, 1, 2, 6])
  w.days[0].weekday = 6
  expect(weekdayQuestions([w])[0].options).toEqual([1, 2, 3, 5])
})

it.each(['週末', 'Weekend'])('5 prioritizes both weekend days in %s and excludes only overlapping answers', label => {
  const a = week(0, [1, null, null], label)
  a.days[2].label!.text = 'Flexible'
  const b = week(1, [1, null], 'Other')
  const [q] = weekdayQuestions([a, b])
  expect(q.options).toEqual([5, 6, 0, 2, 3, 4])
  const [, sameWeek, otherWeek] = weekdayQuestions([a, b], new Map([[q.key, 5]]))
  expect(sameWeek.options).toEqual([6, 0, 2, 3, 4])
  expect(otherWeek.options).toContain(5)
})

it('10 splits a label with no common free day and applies independent answers', () => {
  const weeks = [week(0, [0, 1, 2, 3, null]), week(1, [4, 5, 6, null])]
  const qs = weekdayQuestions(weeks)
  expect(qs.map(q => q.options)).toEqual([[5, 6, 4], [0, 1, 2, 3]])
  const answers = new Map([[qs[0].key, 6], [qs[1].key, 0]])
  const resolved = applyWeekdayAnswers(weeks, weekdayQuestions(weeks, answers))
  expect(resolved.map(w => w.days.at(-1)?.weekday)).toEqual([6, 0])
})

it('keeps identical labels on different days of the same week distinct', () => {
  const weeks = [week(0, [1, null, null], '机动')]
  const qs = weekdayQuestions(weeks)
  expect(qs).toHaveLength(2)
  const next = weekdayQuestions(weeks, new Map([[qs[0].key, 0]]))
  expect(next[1].options).not.toContain(0)
})

it('merges unlabeled days by index without conflating numeric label text', () => {
  const weeks = [week(0, [2, null]), week(1, [4, null]), week(2, [1, null], '2')]
  delete weeks[0].days[1].label
  delete weeks[1].days[1].label
  expect(weekdayQuestions(weeks).map(q => q.members.length)).toEqual([2, 1])
})

it('splits after another answer takes the last shared day, even when answered out of order', () => {
  const a = week(0, [0, 1, 2, 3, null, null])
  a.days[5].label!.text = 'Flexible'
  const b = week(1, [0, 1, 4, 5, null])
  const [, other] = weekdayQuestions([a, b])
  const qs = weekdayQuestions([a, b], new Map([[other.key, 6]]))
  expect(qs.map(q => q.options)).toEqual([[5, 4], [6, 2, 3], []])
})

it('keeps answers on their own days when the first of two identical labels is recognized', () => {
  const w = week(0, [0, null, null], '机动')
  const [first, second] = weekdayQuestions([w])
  const answers = new Map([[first.key, 4], [second.key, 5]])
  w.days[1].weekday = 2
  expect(weekdayQuestions([w], answers).map(q => q.answer)).toEqual([5])
  delete w.days[1].label
  expect(weekdayQuestions([w], answers).map(q => q.answer)).toEqual([5])
})

it('rejoins split weeks when a single existing answer becomes available to both', () => {
  const weeks = [week(0, [0, 1, 2, 3, 4, 6, null]), week(1, [0, 1, 2, 3, 4, 5, null])]
  const [first, second] = weekdayQuestions(weeks)
  weeks[1].days[5].weekday = 6
  const joined = weekdayQuestions(weeks, new Map([[first.key, 5]]))
  expect(joined.map(q => q.answer)).toEqual([5])
  expect(applyWeekdayAnswers(weeks, joined).map(w => w.days.at(-1)?.weekday)).toEqual([5, 5])
  weeks[1].days.splice(5, 1)
  expect(weekdayQuestions(weeks, new Map([[first.key, 5], [second.key, 6]])).map(q => q.answer)).toEqual([5, 6])
})

it('preserves the answer that caused a split when a disjoint week chooses the same weekday', () => {
  const a = week(0, [0, 1, 2, 3, null, null])
  a.days[5].label!.text = 'Flexible'
  const b = week(1, [0, 1, 4, 5, null])
  const weeks = [a, b]
  const [, other] = weekdayQuestions(weeks)
  const answers = new Map([[other.key, 6]])
  const [, second] = weekdayQuestions(weeks, answers)
  answers.set(second.key, 6)
  expect(weekdayQuestions(weeks, answers).map(q => q.answer)).toEqual([undefined, 6, 6])
})

it('groups an identical conflict label even when the retained day uses different wording across weeks', () => {
  const a = week(0, [3, null], '周四')
  const b = week(1, [3, null], '周四')
  a.days[0].label = { text: '周四', cell: [1, 1] }
  b.days[0].label = { text: 'DAY1 周四', cell: [1, 1] }
  a.days[1].weekday_conflict = b.days[1].weekday_conflict = 1
  expect(weekdayQuestions([a, b]).map(q => q.members.length)).toEqual([2])
})
