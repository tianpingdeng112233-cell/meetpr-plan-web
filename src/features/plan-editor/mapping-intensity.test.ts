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
      intensity: { mode: 'weight_range', value: '165', high: '175' }, weightMode: 'uniform',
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
  it('offers one percentage and no RPE range for bodyweight and athlete-chosen weight', () => {
    for (const variant of [{ mode: 'bodyweight' as const, bodyweightIntensity: true }, { weightMode: 'free_weight' as const }]) {
      const special = { ...row, ...variant, intensity: { mode: 'pct' as const, value: '75', high: '' } }
      expect(cardIntensityOptions(special)).toEqual(['', 'pct', 'rpe', 'rir'])
      expect(cardIntensityOption(special)).toBe('pct')
    }
  })
})
