import { expect, it } from 'vitest'
import type { AIExercise, AIWeek, UnreadableExercise } from '../../../api/planImports'
import { importQuestions, type Answer } from './importQuestions'

const ex: AIExercise = { name: 'Press', reps: '5', sets: 4, weight_values: [], intensity_kind: null, intensity_values: [],
  source_cells: [[1,1]], flags: [], family_guess: null, note: 'Tempo' }
const source = { day_index: 1, weekday: 0, source_cells: ex.source_cells }
function week(unreadable: UnreadableExercise[], exercises: AIExercise[] = []): AIWeek {
  return { index: 0, start_date: null, unreadable, days: [{ day_index: 1, weekday: 0, rest: false, exercises }] }
}
function replay(w: AIWeek, ...choices: Answer[]) {
  const answers = new Map<string, Answer>()
  const resolve = () => importQuestions([w], answers, () => [[1,1,'Press']])
  for (const answer of choices) {
    const q = resolve().questions.find(q => !q.members[0].answer)!
    for (const m of q.members) answers.set(m.key, answer)
  }
  const { weeks, questions } = resolve()
  return { rows: weeks[0].days[0].exercises, open: questions.filter(q => !q.members[0].answer) }
}
it('groups by the exact original field and text across valid and partially read exercises', () => {
  const { open } = replay(week([
    { ...source, source_cells: [[2,1]], parsed: { ...ex, name: 'Lift' }, reason: 'INVALID_NUMBER', detail: { track: 'weight', value: 'X' } },
  ], [ { ...ex, unparsed: [{ field:'weight', text:'X' }] }, { ...ex, unparsed: [{ field:'intensity', text:'X' }] },
    { ...ex, unparsed: [{ field:'weight', text:'Y' }] } ]))
  expect(open.map(q => q.members.length)).toEqual([2,1,1])
})
it('separates different missing counts, exercises and effort modes', () => {
  const problem = (name: string, mode: 'rpe' | 'rir', values: string[]): UnreadableExercise => ({
    ...source, parsed: { ...ex, name, intensity_kind: mode, intensity_values: values }, reason: 'SETS_VALUES_MISMATCH',
    detail: { track: 'intensity', sets: 4, got: values.length },
  })
  expect(replay(week([problem('Press','rpe',['7','8']),problem('Press','rir',['1','2']),problem('Press','rpe',['7','7','8']),
    problem('Row','rpe',['7','8'])])).open).toHaveLength(4)
})
it('fills multiple missing values without mutating the original prescription', () => {
  const parsed = { ...ex, intensity_kind: 'rir' as const, intensity_values: ['2','3'] }
  const w = week([{ ...source, parsed, reason: 'SETS_VALUES_MISMATCH', detail: { track:'intensity', sets:4, got:2 } }])
  expect(replay(w,{ choice:'fill',value:'1/0' }).rows[0].intensity_values).toEqual(['2','3','1','0'])
  expect(replay(w,{ choice:'repeat' }).rows[0].intensity_values).toEqual(['2','3','3','3'])
  expect(parsed.intensity_values).toEqual(['2','3'])
})
it('asks about a missing second lift after separating merged rows', () => {
  const w = week([{ ...source, parsed: ex, reason: 'MERGED_ROWS', detail: {
    names:[{ text:'Press',cell:[1,1] },{ text:'Row',cell:[2,1] }], exercises:[ex,null],
  } }])
  const both: Answer = { choice:'both' }
  expect(replay(w,both).open[0].members[0]).toMatchObject({ name:'Row',prompt:{kind:'warmup'} })
  expect(replay(w,both,{choice:'fill',value:'3',reps:'8'}).rows[1]).toMatchObject({name:'Row',sets:3,reps:'8'})
})
it('keeps standalone weights and intensities in the note without inventing a set count', () => {
  const parsed = { ...ex, sets:null, weight_values:['51','53'], intensity_kind:'rpe' as const, intensity_values:['7','8'] }
  const { rows } = replay(week([{ ...source, parsed, reason:'MISSING_SETS', detail:{} }]), {choice:'blank'})
  expect(rows[0].sets).toBe(0)
  expect(rows[0].note).toContain('51/53')
  expect(rows[0].note).toContain('7/8')
})

it.each([
  ['60%top', '60'], ['65%top组', '65'], [' 62.5 ％ ToP Set ', '62.5'],
  ['0.25% 顶组', '0.25'], ['200%頂組', '200'],
])('060-B resolves the whole intensity %s for every set without changing weight', (text, pct) => {
  const row: AIExercise = { ...ex, sets: 2, weight_values: ['40', '45'], unparsed: [{ field: 'intensity', text }] }
  const { open, rows } = replay(week([], [row]))
  expect(open).toEqual([])
  expect(rows[0]).toMatchObject({ intensity_kind: 'pct', intensity_values: [pct, pct], weight_values: ['40', '45'] })
  expect(row.intensity_kind).toBeNull()
})

it('060-B removes only matching note parts and keeps the percentage when leaving another field blank', () => {
  const row: AIExercise = { ...ex, note: '60%top；Tempo · 60%top · keep 60%top here\n60%top',
    unparsed: [{ field: 'intensity', text: '60%top' }, { field: 'weight', text: 'TBD' }] }
  const w = week([], [row])
  expect(replay(w).open[0].members[0].prompt).toMatchObject({ field: 'weight' })
  const { rows } = replay(w, { choice: 'blank' })
  expect(rows[0]).toMatchObject({ leftBlank: true, intensity_kind: 'pct', intensity_values: ['60','60','60','60'],
    note: 'Tempo · keep 60%top here · TBD · Press' })
  expect(row.note).toContain('60%top；Tempo')
})

it.each(['0%top', '-1%top', '200.1%top', '60%top rpe8', '顶组减10', '约60%top', '60%'])(
  '060-B asks about the entire ambiguous intensity %s', text => {
    const { open } = replay(week([], [{ ...ex, unparsed: [{ field: 'intensity', text }] }]))
    expect(open[0].members[0].prompt).toEqual({ kind: 'field', field: 'intensity', text })
  },
)

it('060-B leaves note-only percentages and ordinary pct imports alone', () => {
  const row: AIExercise = { ...ex, intensity_kind: 'pct', intensity_values: ['70','75','80','85'], note: '60%top' }
  expect(replay(week([], [row]))).toEqual({ open: [], rows: [row] })
  const { open } = replay(week([], [{ ...row, unparsed: [{ field: 'weight', text: '60%top' }] }]))
  expect(open[0].members[0].prompt).toMatchObject({ field: 'weight', text: '60%top' })
})

it('060-B asks for sets, reps and weight and uses the final count for the percentage', () => {
  const w = week([], [{ ...ex, sets: 0, reps: '', intensity_kind: 'rpe', intensity_values: ['7'],
    unparsed: [{ field: 'intensity', text: '60%top' }, { field: 'weight', text: 'TBD' }, { field: 'reps', text: '?' }] }])
  const sets: Answer = { choice: 'fill', value: '3' }
  const reps: Answer = { choice: 'fill', value: '8' }
  expect(replay(w).open[0].members[0].prompt.kind).toBe('sets')
  expect(replay(w, sets).open[0].members[0].prompt).toMatchObject({ field: 'reps' })
  expect(replay(w, sets, reps).open[0].members[0].prompt).toMatchObject({ field: 'weight' })
  const { rows, open } = replay(w, sets, reps, { choice: 'fill', value: '50' })
  expect(open).toEqual([])
  expect(rows[0]).toMatchObject({ reps: '8', intensity_kind: 'pct', intensity_values: ['60','60','60'],
    weight_values: ['50','50','50'] })
})
