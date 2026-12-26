import { describe, expect, it } from 'vitest'
import { blockRow, blockWeeks } from './blockGridTestUtils'
import { getBoundRowInputIssue } from './inputGuard'
import { rowToDesired } from './reconcile'
import { placeTemplate, templateEditorWeeks, templateContent, templateTrainingDays, toggleTemplateWeek } from './planTemplates'
import type { ExerciseRow } from './types'
import type { TemplateContent } from '../../api/types'

const empty = { val: '', empty: true }
const strength = (mode: NonNullable<ExerciseRow['intensity']>['mode']) => ({ mode, value: '8', high: '9' })
describe('save selected plan weeks as a template', () => {
  const cases: [string, Partial<ExerciseRow>, boolean, ('free_weight' | 'bodyweight')?][] = [
    ['kilograms', {}, true], ['per-set kg', { weightMode: 'per_set' }, true],
    ['weight range', { intensity: strength('weight_range') }, true],
    ['free weight', { weightMode: 'free_weight' }, false, 'free_weight'],
    ['bodyweight', { mode: 'bodyweight' }, false, 'bodyweight'], ['no load', { boxes: [empty] }, false],
    ['e1rm', { intensity: strength('pct'), pctAnchor: 'e1rm' }, true],
    ['top set', { intensity: strength('pct'), pctAnchor: 'top_set' }, true],
    ['RIR', { intensity: strength('rir') }, true], ['RPE range', { intensity: strength('rpe_range') }, true],
  ]
  it.each(cases)('%s strips load and private data', (_, data, review, mode) => {
    const weeks = blockWeeks([[0]])
    weeks[0].days[0].rows = [blockRow('lift', { note: 'private', ...data })]
    expect(templateContent(weeks, '2026-10-21')).toEqual({ weeks: [{ days: [{ day_of_week: 3, exercises: [{
      exercise_id: 'lift', is_main_lift: true, sort_order: 0, tempo: null, needs_review: review,
      sets: [{ set_number: 1, target_reps: 3, target_reps_max: null, set_type: 'working', load_mode: mode ?? null, target_pct: null, target_rpe: null }],
    }] }] }] })
  })
  it.each(['pct', 'rpe'] as const)('preserves per-set %s alongside discarded kilograms and unrelated import doubts', mode => {
    const weeks = blockWeeks([[0]])
    const values = mode === 'pct' ? ['80','85'] : ['7','8']
    weeks[0].days[0].rows = [blockRow('lift', { intensity: strength(mode), reps: '4+', boxes: [{val:'100',empty:false},{val:'105',empty:false}], importDoubts:['inferred'],
      intensityBoxes: values.map(val => ({ val, empty: false })) })]
    const ex = templateContent(weeks).weeks[0].days[0].exercises[0]
    expect(ex.needs_review).toBe(false)
    expect(ex.sets.map(set => [set.load_mode, set.target_pct ?? set.target_rpe, set.set_type])).toEqual([
      [mode, Number(values[0]), 'working'], [mode, Number(values[1]), 'amrap'],
    ])
  })
})
describe('place a template in a plan', () => {
  const content: TemplateContent = { weeks: [0, 1].map(() => ({ days: [{ day_of_week: 3, exercises: [{
    exercise_id: 'lift', sort_order: 0, is_main_lift: true, needs_review: true,
    target: 'squat', sets: [{ set_number: 1, target_reps: 4, target_reps_max: null, set_type: 'working', load_mode: null, target_pct: null, target_rpe: null }],
  }] }] })) }
  it('replaces every day, maps weekdays from a Wednesday start and reports extension', () => {
    const weeks = blockWeeks([[1], [2,3]])
    const result = placeTemplate(content, weeks, 2, { startDate: '2026-10-21', rowPrefix: 'copy' })
    expect(result.extraWeeks).toBe(1)
    expect(result.weeks[0]).toBe(weeks[0])
    expect(result.weeks[1].days.filter(d => d.rows.length).map(d => d.dow)).toEqual([0])
    expect(result.weeks[2].days[0].rows[0]).toMatchObject({ importDoubts: ['inferred'], boxes: [empty], serverRowId: null })
    expect(weeks[1].days[2].rows).toHaveLength(1)
    expect(result.weeks[2].days[0].rows[0]).not.toBe(result.weeks[1].days[0].rows[0])
  })
  it('creates missing weekdays in a sparse editor snapshot', () => {
    const weeks = blockWeeks([[0], [0]])
    weeks[0].days = [weeks[0].days[0]]
    const placed = placeTemplate(content, weeks, 1, {rowPrefix:'sparse'})
    expect(placed.weeks[0].days.map(day => day.dow)).toEqual([0,1,2,3,4,5,6])
    expect(placed.weeks[0].days[2].rows[0].planTarget).toBe('squat')
  })
  it.each(['logged','completed','student-added'])('rejects the whole span with a %s day in its second week', kind => {
    const weeks = blockWeeks([[1],[1]])
    const day = weeks[1].days[1]
    day.serverDayId = 'day'
    day.completedAt = kind === 'completed' ? 'yesterday' : null
    day.rows[0].hasLogs = kind === 'logged'
    const result = placeTemplate(content, weeks, 1, { rowPrefix: 'copy', hasRecords: d => kind === 'student-added' && d.serverDayId === 'day' })
    expect(result.blockedWeeks).toEqual([2])
    expect(result.weeks).toBe(weeks)
  })
  it('refuses overflow at week 53', () => {
    const weeks = blockWeeks(Array.from({length:52}, () => []))
    expect(placeTemplate(content, weeks, 52, {rowPrefix:'copy'}).weeks).toBe(weeks)
  })
})
it('extends, trims either end, truncates inside, and can reselect from empty', () => {
  expect(toggleTemplateWeek([2,4], 6)).toEqual([2,6])
  expect(toggleTemplateWeek([2,4], 1)).toEqual([1,4])
  expect(toggleTemplateWeek([2,4], 2)).toEqual([3,4])
  expect(toggleTemplateWeek([2,4], 4)).toEqual([2,3])
  expect(toggleTemplateWeek([2,5], 3)).toEqual([2,3])
  expect(toggleTemplateWeek([3,3], 3)).toBeNull()
  expect(toggleTemplateWeek(null, 4)).toEqual([4,4])
})

it('keeps template load choices when editing and supplies free weight only for unflagged blank plan sets', () => {
  const weeks = blockWeeks([[0]])
  weeks[0].days[0].rows = [
    blockRow('leg-raise', { reps: '12', boxes: [empty, empty, empty] }),
    blockRow('pull-up', { mode: 'bodyweight', boxes: [empty] }),
    blockRow('curl', { weightMode: 'free_weight', boxes: [empty] }),
    blockRow('review-kg'),
  ]
  const template = templateContent(weeks)
  expect(templateContent(templateEditorWeeks(template, new Map()), null, true)).toEqual(template)
  const rows = placeTemplate(template, weeks, 1, { rowPrefix: 'placed' }).weeks[0].days[0].rows
  expect(rows.slice(0, 3).map(getBoundRowInputIssue)).toEqual([null, null, null])
  expect(rows.map(row => rowToDesired(row)!.sets.map(set => set.load_mode ?? null))).toEqual([
    ['free_weight', 'free_weight', 'free_weight'], ['bodyweight'], ['free_weight'], [null],
  ])
  expect(rows[0].reps).toBe('12')
  expect(rows[3].importDoubts).toEqual(['inferred'])
  expect(getBoundRowInputIssue(rows[3])?.hasIncomplete).toBe(true)
})

it('keeps each set publishable when an exercise mixes a percentage and a blank set', () => {
  const weeks = blockWeeks([[0]])
  const template = templateContent(weeks)
  const exercise = template.weeks[0].days[0].exercises[0]
  exercise.needs_review = false
  const blank = exercise.sets[0]
  exercise.sets = [{...blank, load_mode:'pct', target_pct:80}, {...blank, set_number:2}]
  const row = placeTemplate(template, weeks, 1, {rowPrefix:'mixed'}).weeks[0].days[0].rows[0]
  expect(getBoundRowInputIssue(row)).toBeNull()
  expect(rowToDesired(row)?.sets.map(set => [set.load_mode, set.target_pct])).toEqual([['pct','80'], ['free_weight',null]])
})

it('omits placeholder training days and treats old empty template days as rest', () => {
  const weeks = blockWeeks([[0]])
  Object.assign(weeks[0].days[5], { dayType:'training', rest:false, serverDayId:'placeholder' })
  const content = templateContent(weeks)
  expect(content.weeks[0].days.map(day => day.day_of_week)).toEqual([1])

  content.weeks[0].days.push({day_of_week:6, exercises:[]})
  expect(templateTrainingDays(content)[0]).toEqual([true,false,false,false,false,false,false])
  const saturday = placeTemplate(content, weeks, 1, {rowPrefix:'old'}).weeks[0].days[5]
  expect(saturday.rest).toBe(true)
  expect(saturday.dayType).toBeUndefined()
})

it('058 carries top-set percentages and drops with RPE through editing and placement, flags RIR', () => {
  const weeks = blockWeeks([[0]])
  const lift = blockRow('lift', { intensity: strength('rpe'), backoffs: [
    { mode: 'kg', reps: '5', boxes: [empty], intensity: { mode: 'pct', value: '90', high: '' }, pctAnchor: 'top_set' },
    { mode: 'kg', reps: '4', boxes: [{ val: '7.5', empty: false }], topSetDrop: true, intensity: strength('rpe') },
  ] })
  weeks[0].days[0].rows = [lift]
  const template = templateContent(weeks)
  const ex = template.weeks[0].days[0].exercises[0]
  expect(ex.needs_review).toBe(false)
  expect(ex.sets).toMatchObject([
    { load_mode: 'rpe', target_rpe: 8 }, { load_mode: 'pct', target_pct: 90, pct_anchor: 'top_set' },
    { load_mode: 'free_weight', target_rpe: 8, top_set_drop_kg: 7.5 },
  ])
  expect(ex.sets[0]).not.toHaveProperty('target_weight')
  expect(templateContent(templateEditorWeeks(template, new Map()), null, true)).toEqual(template)
  const placed = placeTemplate(template, weeks, 1, { rowPrefix: 'copy' }).weeks[0].days[0].rows[0]
  expect(placed.backoffs).toMatchObject([{ pctAnchor: 'top_set' }, { topSetDrop: true, boxes: [{ val: '7.5' }] }])
  lift.backoffs![1].intensity = strength('rir')
  expect(templateContent(weeks).weeks[0].days[0].exercises[0]).toMatchObject({ needs_review: true })
})

it('060 templates keep lifts, rekey internal references twice and flag omitted sources', () => {
  const weeks = blockWeeks([[0],[0]])
  const pct = {intensity:{mode:'pct' as const,value:'75',high:''}, intensityBoxes:[{val:'75',empty:false}]}
  weeks[0].days[0].rows = [blockRow('sq',{...pct,rowKey:'a',pctLift:'squat'})]
  weeks[1].days[0].rows = [blockRow('pause',{...pct,rowKey:'b',pctAnchor:'top_set',reference:{rowKey:'a',setNumber:1}})]
  const saved = templateContent(weeks)
  const first = saved.weeks[0].days[0].exercises[0]
  expect(first.sets[0].pct_lift).toBe('squat')
  expect(first.row_key).toBeTruthy()
  expect(first.row_key).not.toBe('a')
  expect(saved.weeks[1].days[0].exercises[0].sets[0].ref_row_key).toBe(first.row_key)
  const placed = placeTemplate(saved, weeks, 1, {rowPrefix:'new'}).weeks
  const source = placed[0].days[0].rows[0]
  expect(source.rowKey).not.toBe(first.row_key)
  expect(rowToDesired(placed[1].days[0].rows[0])?.sets[0].ref_row_key).toBe(source.rowKey)
  const cropped = templateContent(weeks.slice(1))
  const omitted = cropped.weeks[0].days[0].exercises[0]
  expect(omitted.needs_review).toBe(true)
  expect(omitted.sets[0].ref_row_key).toBeUndefined()
  const isolated = placeTemplate(cropped, weeks, 1, {rowPrefix:'isolated'}).weeks[0].days[0].rows[0]
  expect(isolated.reference).toBeNull()
})

it('138 carries tempo through save, editing, placement and clearing without notes', () => {
  const weeks = blockWeeks([[0]])
  const tempo = [{seconds:2,phase:'底部暂停'}]
  weeks[0].days[0].rows = [blockRow('lift',{tempo,note:'私密'})]
  const saved = templateContent(weeks)
  expect(saved.weeks[0].days[0].exercises[0].tempo).toEqual(tempo)
  const placed = placeTemplate(saved,blockWeeks([[]]),1,{rowPrefix:'test'}).weeks
  expect(placed[0].days[0].rows[0]).toMatchObject({tempo,note:''})
  placed[0].days[0].rows[0].tempo = undefined
  expect(templateContent(placed).weeks[0].days[0].exercises[0].tempo).toBeNull()
})

it('139 计划模板不含热身，替换训练日后重新自动匹配', () => {
  const weeks = blockWeeks([[0]])
  weeks[0].days[0].warmupOverrides = {added:['manual'],removed:[],order:null}
  const content = templateContent(weeks)
  expect(JSON.stringify(content)).not.toContain('manual')
  expect(placeTemplate(content,weeks,1,{startDate:'2026-10-19',rowPrefix:'copy'}).weeks[0].days[0].warmupOverrides).toBeNull()
})
