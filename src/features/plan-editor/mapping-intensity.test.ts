import { rowToDesired } from './reconcile'
import { shorthand } from './prescriptionShorthand'
import { getBoundRowInputIssue } from './inputGuard'
import { describe, expect, it } from 'vitest'
import type { PlanExerciseResponse, PlanSetResponse, PlanWithChildren } from '../../api/types'
import { mapPlanToWeeks, type Catalog } from './mapping'
import { cardWeightMode, cardIntensityOption, cardIntensityOptions, selectCardIntensity, displayedRowIntensity, displayedWeightMode, rowIntensity } from './intensityModel'

function set(id: string, patch: Partial<PlanSetResponse>): PlanSetResponse {
  return {
    id,
    plan_exercise_id: 'pe',
    set_number: 1,
    target_reps: 5,
    target_reps_max: null,
    intensity_mode: 'weight',
    target_value: '100',
    set_type: 'working',
    rest_seconds: null,
    coach_note: null,
    created_at: '',
    ...patch,
  }
}

function exercise(id: string, sets: PlanSetResponse[]): PlanExerciseResponse {
  return {
    id: `pe-${id}`,
    plan_day_id: 'day',
    exercise_id: id,
    is_main_lift: false,
    sort_order: 0,
    target: null,
    notes: null,
    sets: sets.map((item, index) => ({ ...item, plan_exercise_id: `pe-${id}`, set_number: index + 1 })),
  }
}

function plan(exercises: PlanExerciseResponse[]): PlanWithChildren {
  return {
    id: 'plan', coach_id: 'coach', trainee_id: 'student', name: '计划',
    start_date: '2026-08-03', end_date: '2026-08-09', plan_weeks: 1,
    source: 'coach', source_template_id: null, status: 'draft', kind: 'regular',
    created_at: '', updated_at: '', total_shift_days: 0, latest_shift_created_at: null, latest_shift: null,
    days: [{
      id: 'day', plan_id: 'plan', day_of_week: 1, week_number: 1, sort_order: 0,
      shifted_to_date: null, exercises,
    }],
  }
}

describe('spec 034 plan read reconstruction', () => {
  it('rebuilds row-level intensity and infers uniform versus per-set weights', () => {
    const exercises = [
      exercise('dual', [
        set('dual-1', { load_mode: 'rpe', target_rpe: '8.0', target_weight: '170', target_value: '170' }),
        set('dual-2', { load_mode: 'rpe', target_rpe: '8.5', target_weight: '172.5', target_value: '172.5' }),
      ]),
      exercise('range', [
        set('range-1', { load_mode: 'weight_range', weight_low: '165', weight_high: '175', target_weight: null, target_value: '165' }),
        set('range-2', { load_mode: 'weight_range', weight_low: '165', weight_high: '175', target_weight: null, target_value: '165' }),
      ]),
      exercise('weight', [
        set('weight-1', { load_mode: null, target_weight: '100.0', target_value: '100' }),
        set('weight-2', { load_mode: null, target_weight: '100.0', target_value: '100' }),
      ]),
      exercise('fixed-wire', [
        set('fixed-1', { load_mode: 'fixed_weight', target_weight: '120', target_value: '120' }),
        set('fixed-2', { load_mode: 'fixed_weight', target_weight: '120', target_value: '120' }),
      ]),
      exercise('fixed-wire-per-set', [
        set('fixed-per-set-1', { load_mode: 'fixed_weight', target_weight: '170', target_value: '170' }),
        set('fixed-per-set-2', { load_mode: 'fixed_weight', target_weight: '172.5', target_value: '172.5' }),
      ]),
      exercise('legacy-weight-per-set', [
        set('legacy-weight-1', { load_mode: null, target_weight: null, target_value: '170' }),
        set('legacy-weight-2', { load_mode: null, target_weight: null, target_value: '172.5' }),
      ]),
    ]
    const catalog: Catalog = new Map(exercises.map((item) => [item.exercise_id, { name: item.exercise_id, custom: false }]))

    const rows = mapPlanToWeeks(plan(exercises), catalog)[0].days[0].rows
    expect(rows[0]).toMatchObject({
      mode: 'kg', intensity: { mode: 'rpe', value: '8', high: '' }, weightMode: 'per_set',
      intensityMode: 'per_set',
      intensityBoxes: [{ val: '8', empty: false }, { val: '8.5', empty: false }],
      boxes: [{ val: '170', empty: false }, { val: '172.5', empty: false }],
    })
    expect(rows[1]).toMatchObject({
      intensity: null, weightRange: { value: '165', high: '175' }, weightMode: 'uniform',
      boxes: [{ val: '', empty: true }, { val: '', empty: true }],
    })
    expect(rows[2]).toMatchObject({
      intensity: null, legacyWeightSource: true, weightMode: 'uniform',
      boxes: [{ val: '100', empty: false }, { val: '100', empty: false }],
    })
    expect(rowIntensity(rows[2])).toBeNull()
    expect(displayedRowIntensity(rows[2])).toBeNull()
    expect(displayedWeightMode(rows[1])).toBe('weight_range')
    expect(displayedWeightMode(rows[2])).toBe('fixed_weight')
    expect(rows[3]).toMatchObject({
      intensity: { mode: 'fixed_weight', value: '', high: '' },
      boxes: [{ val: '120', empty: false }, { val: '120', empty: false }],
    })
    expect(displayedRowIntensity(rows[3])).toBeNull()
    expect(displayedWeightMode(rows[3])).toBe('fixed_weight')
    expect(rows[4]).toMatchObject({
      intensity: { mode: 'fixed_weight', value: '', high: '' },
      weightMode: 'per_set',
      boxes: [{ val: '170', empty: false }, { val: '172.5', empty: false }],
    })
    expect(displayedWeightMode(rows[4])).toBe('per_set')
    expect(rows[5]).toMatchObject({
      legacyWeightSource: true,
      intensity: null,
      weightMode: 'per_set',
      boxes: [{ val: '170', empty: false }, { val: '172.5', empty: false }],
    })
    expect(displayedWeightMode(rows[5])).toBe('per_set')
  })

  it('keeps old load_mode-null RPE sets in the lossless compatibility shape', () => {
    const legacy = exercise('legacy-rpe', [
      set('legacy-1', { load_mode: null, intensity_mode: 'rpe', target_value: '7.5', target_weight: null }),
      set('legacy-2', { load_mode: null, intensity_mode: 'rpe', target_value: '8', target_weight: null }),
    ])
    const rows = mapPlanToWeeks(
      plan([legacy]),
      new Map([['legacy-rpe', { name: '旧 RPE', custom: false }]]),
    )[0].days[0].rows

    expect(rows[0]).toMatchObject({
      mode: 'rpe',
      intensityMode: 'per_set',
      intensityBoxes: [{ val: '7.5', empty: false }, { val: '8', empty: false }],
      boxes: [{ val: '', empty: true }, { val: '', empty: true }],
    })
    expect(rows[0].intensity).toBeUndefined()
    expect(rowIntensity(rows[0])).toEqual({ mode: 'rpe', value: '7.5', high: '' })
  })

  it('maps missing/null pct anchors to 1RM and preserves explicit anchors', () => {
    const exercises = [
      exercise('missing-anchor', [set('missing', { load_mode: 'pct', target_pct: '70' })]),
      exercise('null-anchor', [set('null', { load_mode: 'pct', target_pct: '72.5', pct_anchor: null })]),
      exercise('e1rm-anchor', [set('e1rm', { load_mode: 'pct', target_pct: '75', pct_anchor: 'e1rm' })]),
      exercise('top-anchor', [set('top', { load_mode: 'pct', target_pct: '80', pct_anchor: 'top_set' })]),
    ]
    const rows = mapPlanToWeeks(
      plan(exercises),
      new Map(exercises.map((item) => [item.exercise_id, { name: item.exercise_id, custom: false }])),
    )[0].days[0].rows

    expect(rows.map((row) => row.pctAnchor)).toEqual(['one_rm', 'one_rm', 'e1rm', 'top_set'])
  })

  it('aggregates a uniform legacy RPE row without losing its legacy wire provenance', () => {
    const legacy = exercise('uniform-legacy-rpe', [
      set('legacy-1', { load_mode: null, intensity_mode: 'rpe', target_value: '8', target_weight: null }),
      set('legacy-2', { load_mode: null, intensity_mode: 'rpe', target_value: '8.0', target_weight: null }),
    ])
    const row = mapPlanToWeeks(
      plan([legacy]),
      new Map([['uniform-legacy-rpe', { name: '旧统一 RPE', custom: false }]]),
    )[0].days[0].rows[0]

    expect(row).toMatchObject({
      mode: 'rpe',
      intensityMode: 'uniform',
      intensityBoxes: [{ val: '8', empty: false }, { val: '8', empty: false }],
      boxes: [{ val: '', empty: true }, { val: '', empty: true }],
    })
    expect(row.intensity).toBeUndefined()
    expect(rowIntensity(row)).toEqual({ mode: 'rpe', value: '8', high: '' })
  })
})


describe('056 formal load modes', () => {
  it.each(['bodyweight', 'free_weight'] as const)('reads %s ahead of legacy projections, with independent intensity', (loadMode) => {
    const rows = mapPlanToWeeks(plan([
      exercise('none', [set('none', { load_mode: loadMode, intensity_mode: 'rpe', target_value: '10', coach_note: '自重' })]),
      exercise('rpe', [set('rpe', { load_mode: loadMode, target_rpe: '8', coach_note: '自重' })]),
      exercise('rir', [set('rir', { load_mode: loadMode, rir_target: 2 })]),
      exercise('pct', [set('pct', { load_mode: loadMode, target_pct: '75' })]),
    ]), new Map())[0].days[0].rows
    expect(rows.map(displayedWeightMode)).toEqual([loadMode, loadMode, loadMode, loadMode])
    expect(rows.map(displayedRowIntensity)).toEqual([
      null, { mode: 'rpe', value: '8', high: '' },
      { mode: 'rir', value: '2', high: '' }, { mode: 'pct', value: '75', high: '' },
    ])
    expect(rows.every(row => row.boxes.every(box => box.empty))).toBe(true)
  })

  it('uses old bodyweight markers only if load_mode is absent', () => {
    const rows = mapPlanToWeeks(plan([
      exercise('old', [set('old', { load_mode: null, intensity_mode: 'rpe', target_value: '10', coach_note: 'bodyweight' })]),
      exercise('fixed', [set('fixed', { load_mode: 'fixed_weight', target_weight: '100', coach_note: '自重' })]),
    ]), new Map())[0].days[0].rows
    expect(rows.map(displayedWeightMode)).toEqual(['bodyweight', 'fixed_weight'])
  })
})

it('reads the 015 failure-reps placeholder as 力竭', () => {
  const row = mapPlanToWeeks(plan([exercise('pullup', [set('failed', {
    load_mode: 'bodyweight', target_reps: 1, set_type: 'failed',
  })])]), new Map())[0].days[0].rows[0]
  expect(row.reps).toBe('力竭')
})


it('requires the full legacy rpe/10 marker shape and keeps weighted or RPE-8 notes', () => {
  const rows = mapPlanToWeeks(plan([
    exercise('legacy', [set('legacy', { load_mode: null, intensity_mode: 'rpe', target_value: '10.00', coach_note: '自重' })]),
    exercise('weighted', [set('weighted', { load_mode: null, intensity_mode: 'weight', target_value: '60', coach_note: '自重' })]),
    exercise('rpe8', [set('rpe8', { load_mode: null, intensity_mode: 'rpe', target_value: '8', coach_note: '自重' })]),
    exercise('explicit', [set('explicit', { load_mode: 'rpe', intensity_mode: 'rpe', target_value: '10', target_rpe: '10', coach_note: '自重' })]),
  ]), new Map())[0].days[0].rows
  expect(rows.map(row => row.mode)).toEqual(['bodyweight', 'kg', 'rpe', 'kg'])
  expect(rows[0].boxes).toEqual([{ val: '', empty: true }])
  expect(rows[1].boxes).toEqual([{ val: '60', empty: false }])
  expect(rowIntensity(rows[2])).toEqual({ mode: 'rpe', value: '8', high: '' })
  expect(rows[1].opaqueSets?.[0].coach_note).toBe('自重')
})

describe('day card display modes', () => {
  const row = mapPlanToWeeks(plan([exercise('pct', [
    set('a', { load_mode: 'pct', target_pct: '75', target_weight: null, target_value: '75' }),
  ])]), new Map())[0].days[0].rows[0]
  it('only offers an empty weight input for an explicit editing choice', () => {
    const empty = { ...row, boxes: [{ empty: true, val: '' }] }
    expect(cardWeightMode(empty)).toBe('none')
    expect(cardWeightMode({ ...empty, weightMode: 'per_set' })).toBe('none')
    expect(cardWeightMode(empty, 'uniform')).toBe('fixed_weight')
  })
  it('round trips percentage references while preserving the per-set targets', () => {
    const pct = { ...row, intensity: { mode: 'pct' as const, value: '75', high: '' },
      intensityBoxes: [{ val: '75', empty: false }] }
    for (const anchor of ['one_rm', 'e1rm', 'top_set'] as const) {
      const updated = selectCardIntensity(pct, anchor)
      expect(updated).toMatchObject({ pctAnchor: anchor, intensity: pct.intensity, intensityBoxes: pct.intensityBoxes })
      expect(cardIntensityOption(updated)).toBe(anchor)
    }
    expect(selectCardIntensity(pct, 'rpe').intensityBoxes?.[0].val).toBe('')
  })
  it('offers all effort targets for bodyweight and keeps the free-weight gate', () => {
    expect(cardIntensityOptions({ ...row, mode: 'bodyweight', bodyweightIntensity: true })).toEqual(cardIntensityOptions(row))
    expect(cardIntensityOptions({ ...row, weightMode: 'free_weight' })).toEqual(['', 'pct', 'rpe', 'rir'])
  })
})

describe('independent targets after reopening and changing reps', () => {
  function read(sets: PlanSetResponse[]) {
    return mapPlanToWeeks(plan([exercise('sumo', sets)]), new Map())[0].days[0].rows[0]
  }
  const range = { load_mode: 'weight_range', weight_low: '190', weight_high: '195', target_weight: null } as const
  it('preserves both the RPE and the range in the collapsed card and the request', () => {
    const row = read([set('a', { ...range, target_rpe: '9.0' })])
    expect(shorthand(row)).toBe('1×5 @9 · 190–195')
    expect(rowToDesired({ ...row, reps: '4' })?.sets[0]).toMatchObject({ ...range, target_rpe: '9' })
  })
  it.each(['weight_range', 'bodyweight'] as const)('keeps an explicit reference with %s', load_mode => {
    const data = { load_mode, target_pct: '80', pct_anchor: 'e1rm' as const, target_weight: null }
    const row = read([set('a', { ...(load_mode === 'weight_range' ? range : {}), ...data })])
    expect(cardIntensityOption(row)).toBe('e1rm')
    expect(rowToDesired(row)?.sets[0]).toMatchObject(data)
    expect(rowToDesired({ ...row, reps: '4' })?.sets[0]).toMatchObject(data)
  })
  it('preserves sparse intensity including RIR 0', () => {
    const row = read([set('a', range), set('b', { ...range, rir_target: 0 })])
    expect(getBoundRowInputIssue(row)).toBeNull()
    expect(rowToDesired({ ...row, reps: '4' })?.sets.map(s => s.rir_target)).toEqual([null, '0'])
  })
  it('pairs the two ranges by set number', () => {
    const targets = [
      { ...range, weight_low: '180', weight_high: '185', rpe_low: '6.5', rpe_high: '7.5' },
      { ...range, rpe_low: '8', rpe_high: '9' },
    ]
    const row = read(targets.map((t, i) => set(String(i), t)))
    expect(shorthand(row)).toBe('2×5 @6.5–7.5/8–9 · 180–185/190–195')
    expect(rowToDesired({ ...row, reps: '4' })?.sets).toMatchObject(targets)
    expect(getBoundRowInputIssue(row)).toBeNull()
  })
})

it('omits the percentage reference on empty per-set efforts with an explicit kg interval', () => {
  const sets = [set('a', { load_mode: 'weight_range', weight_low: '190', weight_high: '195' }),
    set('b', { load_mode: 'weight_range', weight_low: '190', weight_high: '195', target_pct: '80', pct_anchor: 'top_set' })]
  const row = mapPlanToWeeks(plan([exercise('sumo', sets)]), new Map())[0].days[0].rows[0]
  const updated = rowToDesired({ ...row, reps: '4' })!.sets
  expect(updated[0].pct_anchor ?? null).toBeNull()
  expect(updated[1].pct_anchor).toBe('top_set')
})

describe('preserving independent targets through edits', () => {
  function read(...targets: Partial<PlanSetResponse>[]) {
    const sets = targets.map((t, i) => set(String(i), t))
    return mapPlanToWeeks(plan([exercise('pull', sets)]), new Map())[0].days[0].rows[0]
  }
  it('preserves unlike intensity types instead of treating RIR 2 as RPE 2', () => {
    const range = { load_mode: 'weight_range', weight_low: '190', weight_high: '195' } as const
    const row = read({ ...range, target_rpe: '8' }, { ...range, rir_target: 2 })
    expect(getBoundRowInputIssue(row)).toBeNull()
    const change = { reps: '4', weightRange: { value: '180', high: '185' } }
    // 058 now exposes each effort type separately. Editing the first leaves the second alone.
    expect(rowToDesired({ ...row, ...change })!.sets[1]).toMatchObject({ weight_low: '190', target_reps: 5 })
    const sets = rowToDesired({ ...row, ...change, backoffs: row.backoffs?.map(s => ({ ...s, ...change })) })!.sets
    expect(sets[0]).toMatchObject({ target_rpe: '8', weight_low: '180' })
    expect(sets[1]).toMatchObject({ rir_target: '2', target_rpe: null, weight_low: '180' })
  })
  it('keeps formal fields with a legacy bodyweight marker and only removes the first marker', () => {
    const legacy = { intensity_mode: 'rpe', target_value: '10', load_mode: null } as const
    const row = read({ ...legacy, coach_note: '自重 保留 自重 说明', target_rpe: '8' })
    expect(shorthand(row)).toContain('@8')
    for (const r of [row, { ...row, reps: '3' }]) {
      expect(rowToDesired(r)?.sets[0]).toMatchObject({ load_mode: 'bodyweight', target_rpe: '8', coach_note: '保留 自重 说明' })
    }
    expect(read({ ...legacy, coach_note: '非自重训练' }).mode).toBe('rpe')
  })
  it('lets bodyweight stand alone on one set and shows the selected anchor on the other', () => {
    const row = read({ load_mode: 'bodyweight' }, { load_mode: 'bodyweight', target_pct: '80', pct_anchor: 'e1rm' })
    expect(getBoundRowInputIssue(row)).toBeNull()
    expect(shorthand(row)).toContain('80%e1RM')
  })
})

it('058 groups adjacent like sets and splits on reps, effort, weight and top-set reference', () => {
  const top = set('top', { target_reps: 3, load_mode: 'rpe', target_rpe: '8' })
  const drop = (kg: string) => set(kg, { load_mode: 'free_weight', target_rpe: '7', top_set_drop_kg: kg,
    coach_note: '停顿\n顶组 -' + Number(kg) + ' kg' })
  const ex = exercise('sumo', [top, top, top, top, set('more', { load_mode: 'rpe', target_rpe: '8' }),
    set('fixed', { load_mode: 'rpe', target_rpe: '8', target_weight: '120' }),
    drop('10.0'), drop('15.0'), drop('20.0'), set('rir', { ...drop('5.0'), target_rpe: null, rir_target: 0 }),
    set('pct', { load_mode: 'pct', target_pct: '90' }),
    set('relative', { load_mode: 'pct', target_pct: '90', pct_anchor: 'top_set' })])
  ex.sets.reverse()
  const row = mapPlanToWeeks(plan([ex]), new Map())[0].days[0].rows[0]
  expect(row.boxes).toHaveLength(4)
  expect(row.backoffs).toMatchObject([
    { reps: '5', intensity: { mode: 'rpe' } }, { boxes: [{ val: '120' }] },
    { topSetDrop: true, weightMode: 'per_set', boxes: [{ val: '10' }, { val: '15' }, { val: '20' }] },
    { topSetDrop: true, intensity: { mode: 'rir', value: '0' } },
    { pctAnchor: 'one_rm' }, { pctAnchor: 'top_set' },
  ])
  expect(row.opaqueSets?.[6].coach_note).toBe('停顿')
})

it('058 expands edits and preserves real set notes, RIR zero, and numeric deductions on opaque writes', () => {
  const ex = exercise('sumo', [
    set('top', { target_reps: 3, load_mode: 'rpe', target_rpe: '8' }),
    ...[10, 15, 20].map(kg => set(String(kg), { load_mode: 'free_weight', top_set_drop_kg: kg + '.0',
      rest_seconds: 60, target_rpe: '7', coach_note: '停顿\n顶组 -' + kg + ' kg' })),
    set('last', { load_mode: 'free_weight', top_set_drop_kg: '0.5', rir_target: 0 }),
  ])
  const row = mapPlanToWeeks(plan([ex]), new Map())[0].days[0].rows[0]
  expect(rowToDesired(row)?.sets[1]).toMatchObject({ top_set_drop_kg: 10, coach_note: '停顿' })
  row.backoffs![0].boxes[1].val = '15.5'
  const sets = rowToDesired(row)!.sets
  expect(sets.map(s => [s.set_number, s.target_reps, s.load_mode, s.target_rpe, s.top_set_drop_kg])).toEqual([
    [1, 3, 'rpe', '8', undefined], [2, 5, 'free_weight', '7', 10], [3, 5, 'free_weight', '7', 15.5],
    [4, 5, 'free_weight', '7', 20], [5, 5, 'free_weight', null, 0.5],
  ])
  expect(sets[2]).toMatchObject({ target_weight: null, target_pct: null, rest_seconds: 60, coach_note: '停顿' })
  expect(sets[4].rir_target).toBe('0')
  expect(rowToDesired({ ...row, exerciseId: null })).toBeNull()
  row.backoffs![0].boxes[1].val = '15.25'
  expect(getBoundRowInputIssue(row)).not.toBeNull()
})

it('058 shorthand uses one line per prescription and never counts a drop as absolute kg', () => {
  const ex = exercise('sumo', [
    set('top', { target_reps: 3, load_mode: 'rpe', target_rpe: '8' }),
    ...[5, 7.5, 10].map(kg => set(String(kg), { load_mode: 'free_weight', top_set_drop_kg: String(kg), target_rpe: '7' })),
    set('last', { load_mode: 'free_weight', top_set_drop_kg: '10.0' }),
    set('pct', { load_mode: 'pct', target_pct: '90', pct_anchor: 'top_set' }),
  ])
  const row = mapPlanToWeeks(plan([ex]), new Map())[0].days[0].rows[0]
  expect(shorthand(row)).toBe('1×3 @8\n3×5 @7 顶组−5/7.5/10\n1×5 顶组−10\n1×5 90%顶组')
})

it('058 merges legacy and formal RPE values without losing either when editing reps', () => {
  const row = mapPlanToWeeks(plan([exercise('sumo', [
    set('legacy', { intensity_mode: 'rpe', target_value: '8', load_mode: null }),
    set('formal', { load_mode: 'rpe', target_rpe: '7' }),
  ])]), new Map())[0].days[0].rows[0]
  expect(shorthand(row)).toBe('2×5 @8/7')
  expect(rowToDesired({ ...row, reps: '4' })!.sets.map(s => s.target_rpe)).toEqual(['8', '7'])
})

it('060 preserves different reference sets and lifts across opaque and edited segments', () => {
  const pct = {load_mode: 'pct', target_pct: '92', pct_anchor: 'top_set', ref_row_key: 'source'} as const
  const ex = {...exercise('variation', [
    set('a', {...pct, ref_set_number: 1}),
    set('b', {...pct, ref_set_number: 2}),
    set('c', {load_mode:'pct', target_pct:'75', pct_lift:'squat'}),
    set('d', {load_mode:'free_weight', top_set_drop_kg:'10', ref_row_key:'source', ref_set_number:3}),
  ]), row_key:'mine'}
  const [row] = mapPlanToWeeks(plan([ex]), new Map())[0].days[0].rows
  expect(row.backoffs).toHaveLength(3)
  for (const input of [row, {...row, reps:'7'}]) {
    expect(rowToDesired(input)).toMatchObject({row_key:'mine', sets:[
      {ref_row_key:'source',ref_set_number:1}, {ref_row_key:'source',ref_set_number:2},
      {pct_lift:'squat'}, {ref_row_key:'source',ref_set_number:3,top_set_drop_kg:10},
    ]})
  }
})
