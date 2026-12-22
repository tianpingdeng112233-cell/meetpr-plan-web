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
