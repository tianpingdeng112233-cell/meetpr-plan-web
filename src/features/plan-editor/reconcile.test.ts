import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as plans from '../../api/plans'
import { ApiException } from '../../api/client'
import { LockedRowMutationError, ReconcileConflict, reconcileImportedPlan, reconcilePlan } from './reconcile'
import type { Week, ExerciseRow, DayCol } from './types'
import type { PlanDayResponse, PlanExerciseResponse, PlanWithChildren } from '../../api/types'
import { mapPlanToWeeks } from './mapping'
import { displayedWeightMode, materializeIntensityRow } from './intensityModel'
import { placeTemplate, templateContent } from './planTemplates'
import { reorderRowsInWeek } from './weekBandModel'

vi.mock('../../api/plans')

function row(partial: Partial<ExerciseRow>): ExerciseRow {
  return {
    id: 'r', serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
    exerciseId: null, name: '', ku: false, custom: false,
    isMain: false, aux: false, reps: '5', mode: 'kg', boxes: [], note: '',
    ...partial,
  }
}

// One training day (Mon) carrying `rows`; the other six days are rest.
function weekWithMondayRows(rows: ExerciseRow[]): Week {
  const days: DayCol[] = Array.from({ length: 7 }, (_, d) => ({
    dow: d, dowLabel: '', dateLabel: '', rest: d !== 0, rows: d === 0 ? rows : [],
  }))
  return { num: 1, num2: '01', range: '', isCurrent: true, vol: '', days }
}

function numberedWeekWithMondayRows(num: number, rows: ExerciseRow[]): Week {
  return { ...weekWithMondayRows(rows), num, num2: String(num).padStart(2, '0'), isCurrent: num === 1 }
}

function serverExercise(
  id: string, exerciseId: string, sortOrder: number, value = '100', hasLogs = false,
): PlanExerciseResponse {
  return {
    id, plan_day_id: 'day1', exercise_id: exerciseId, is_main_lift: false,
    sort_order: sortOrder, target: null, has_logs: hasLogs, notes: null,
    sets: [{
      id: `s-${id}`, plan_exercise_id: id, set_number: 1, target_reps: 5,
      target_reps_max: null, intensity_mode: 'weight', target_value: value,
      set_type: 'working', rest_seconds: null, coach_note: null, created_at: '',
    }],
  }
}

function richerPerSetExercise(): PlanExerciseResponse {
  return {
    ...serverExercise('pe1', 'ex1', 0),
    sets: [5, 4, 3].map((reps, index) => ({
      ...serverExercise('pe1', 'ex1', 0).sets[0],
      id: `set${index + 1}`,
      set_number: index + 1,
      target_reps: reps,
      set_type: index === 0 ? 'warmup' : 'working',
      coach_note: `第 ${index + 1} 组`,
      rest_seconds: 180,
    })),
  }
}

function legacyRpeExercise(id: string, exerciseId: string, values: string[], hasLogs = false): PlanExerciseResponse {
  return {
    ...serverExercise(id, exerciseId, 0, values[0], hasLogs),
    sets: values.map((value, index) => ({
      ...serverExercise(id, exerciseId, 0, value, hasLogs).sets[0],
      id: `s-${id}-${index + 1}`,
      set_number: index + 1,
      intensity_mode: 'rpe',
      target_value: value,
      load_mode: null,
      target_weight: null,
    })),
  }
}

function serverDay(exercises: PlanExerciseResponse[], id = 'day1'): PlanDayResponse {
  return { id, plan_id: 'p', day_of_week: 1, week_number: 1, sort_order: 0, shifted_to_date: null, exercises }
}

function serverPlan(days: PlanDayResponse[], status: 'draft' | 'published' = 'published'): PlanWithChildren {
  return {
    id: 'p', coach_id: 'c', trainee_id: 't', name: '计划', start_date: '2026-01-01',
    end_date: '2026-01-07', plan_weeks: 1, source: 'coach', source_template_id: null,
    status, kind: 'regular', created_at: '', updated_at: '',
    total_shift_days: 0, latest_shift_created_at: null, latest_shift: null, days,
  }
}

function serverDaysFromBatch(days: Parameters<typeof plans.batchDays>[1]['upsert_days']): PlanDayResponse[] {
  return days.map((day) => ({
      id: `batch-day-${day.week_number}-${day.day_of_week}`,
      plan_id: 'p', day_of_week: day.day_of_week, week_number: day.week_number, sort_order: day.sort_order,
      shifted_to_date: null,
      exercises: day.exercises.map((exercise, exerciseIndex) => ({
        ...exercise,
        target: exercise.target ?? null,
        notes: exercise.notes ?? null,
        id: `batch-ex-${day.week_number}-${day.day_of_week}-${exerciseIndex}`,
        plan_day_id: `batch-day-${day.week_number}-${day.day_of_week}`,
        has_logs: false,
        sets: exercise.sets.map((set, setIndex) => ({
          ...set,
          top_set_drop_kg: set.top_set_drop_kg?.toFixed(1) ?? null,
          intensity_mode: set.intensity_mode ?? (set.target_weight != null ? 'weight' : 'rpe'),
          target_value: set.target_value ?? set.target_weight ?? set.target_rpe ?? set.rpe_low
            ?? set.weight_low ?? set.target_pct ?? set.rir_target ?? '1',
          rir_target: set.rir_target == null ? null : Number(set.rir_target),
          id: `batch-set-${day.week_number}-${day.day_of_week}-${exerciseIndex}-${setIndex}`,
          plan_exercise_id: `batch-ex-${day.week_number}-${day.day_of_week}-${exerciseIndex}`,
          created_at: '',
        })),
      })),
    }))
}

function mockBatchEcho(): void {
  vi.mocked(plans.batchDays).mockImplementation(async (_planId, body) => (
    serverPlan(serverDaysFromBatch(body.upsert_days), 'draft')
  ))
}

function boundRow(id: string, serverId: string | null, exerciseId: string, value = '100', partial: Partial<ExerciseRow> = {}): ExerciseRow {
  return row({
    id, serverRowId: serverId, serverSortOrder: partial.serverSortOrder ?? null,
    exerciseId, name: exerciseId, ku: true, boxes: [{ val: value, empty: false }],
    ...partial,
  })
}

describe('reconcilePlan — opaque legacy set passthrough', () => {
  const catalog = new Map([
    ['saved-ex', { name: 'Saved exercise', custom: false }],
    ['edited-ex', { name: 'Edited exercise', custom: false }],
  ])
  const nullIntensity = {
    load_mode: null, pct_anchor: null, target_pct: null, target_rpe: null,
    rir_target: null, rpe_low: null, rpe_high: null,
    weight_low: null, weight_high: null, target_weight: null,
  }

  function legacySets(bodyweight: boolean) {
    return [
      {
        set_number: 1, target_reps: 5, target_reps_max: 7,
        intensity_mode: 'rpe' as const, target_value: bodyweight ? '10.00' : '7.50',
        set_type: 'working' as const, rest_seconds: 90, coach_note: bodyweight ? '自重' : null,
      },
      {
        set_number: 2, target_reps: 4, target_reps_max: null,
        intensity_mode: 'rpe' as const, target_value: bodyweight ? '10.00' : '7.50',
        set_type: 'amrap' as const, rest_seconds: 120, coach_note: bodyweight ? '自重' : null,
      },
    ]
  }

  function savedLegacyExercise(bodyweight: boolean): PlanExerciseResponse {
    const exercise = serverExercise('saved', 'saved-ex', 0)
    exercise.sets = legacySets(bodyweight).map((set) => ({
      ...exercise.sets[0], ...nullIntensity, ...set, id: `saved-set-${set.set_number}`,
    }))
    return exercise
  }

  function expectCompatibleShape(sets: Parameters<typeof plans.batchDays>[1]['upsert_days'][number]['exercises'][number]['sets'], bodyweight: boolean) {
    if (bodyweight) {
      expect(sets).toHaveLength(2)
      expect(sets.map(set => [set.load_mode, set.target_reps, set.target_reps_max, set.set_type, set.rest_seconds, set.coach_note])).toEqual([
        ['bodyweight', 5, 7, 'working', 90, null], ['bodyweight', 4, null, 'amrap', 120, null],
      ])
      expect(sets.every(set => set.intensity_mode === undefined && set.target_value === undefined)).toBe(true)
      return
    }
    for (const set of sets) {
      for (const key of Object.keys(nullIntensity)) {
        expect(Object.prototype.hasOwnProperty.call(set, key), key).toBe(false)
      }
    }
    expect(sets).toStrictEqual(legacySets(bodyweight))
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockBatchEcho()
  })

  it.each([
    ['bodyweight', true], ['legacy RPE', false],
  ] as const)('preserves saved %s settings while using its compatible wire shape', async (_label, bodyweight) => {
    const fixed = serverExercise('edited', 'edited-ex', 1)
    fixed.sets[0] = { ...fixed.sets[0], ...nullIntensity, target_weight: '100.00' }
    const baseline = serverPlan([serverDay([savedLegacyExercise(bodyweight), fixed])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, catalog)
    expect(weeks[0].days[0].rows[0].mode).toBe(bodyweight ? 'bodyweight' : 'rpe')
    weeks[0].days[0].rows[1].boxes[0].val = '110'

    await expect(reconcilePlan('p', weeks)).resolves.toMatchObject({ changedDays: 1 })

    expect(plans.batchDays).toHaveBeenCalledTimes(1)
    const exercises = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises
    expect(exercises[1].sets[0].target_weight).toBe('110')
    expectCompatibleShape(exercises[0].sets, bodyweight)
  })

  it.each(['weight', 'rpe'] as const)('preserves a %s set mentioning 自重 through unchanged and edited saves', async mode => {
    const saved = serverExercise('saved', 'saved-ex', 0)
    saved.sets[0] = { ...saved.sets[0], load_mode: null, intensity_mode: mode,
      target_value: mode === 'weight' ? '60' : '8', coach_note: '自重', rest_seconds: 90 }
    const baseline = serverPlan([serverDay([saved, serverExercise('edited', 'edited-ex', 1)])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, catalog)
    weeks[0].days[0].rows[1].boxes[0].val = '110'
    await reconcilePlan('p', weeks)
    const untouched = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets[0]
    expect(untouched).toMatchObject({ intensity_mode: mode, target_value: mode === 'weight' ? '60' : '8', coach_note: '自重' })
    expect(untouched.load_mode).not.toBe('bodyweight')

    vi.mocked(plans.batchDays).mockClear()
    weeks[0].days[0].rows[0].reps = '6'
    await reconcilePlan('p', weeks)
    const edited = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets[0]
    expect(edited).toMatchObject({ target_reps: 6, coach_note: '自重', rest_seconds: 90 })
    expect(mode === 'weight' ? edited.target_weight : edited.target_value).toBe(mode === 'weight' ? '60' : '8')
  })

  it('copies legacy bodyweight with formal load mode and preserved per-set settings', async () => {
    const baseline = {
      ...serverPlan([serverDay([savedLegacyExercise(true)])], 'draft'),
      plan_weeks: 2, end_date: '2026-01-14',
    }
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, catalog)
    // Match PlanEditor.cloneRow: materialize, clear identity, retain opaque provenance.
    weeks[1].days[0] = {
      ...weeks[1].days[0], rest: false,
      rows: weeks[0].days[0].rows.map((row, index) => {
        const source = materializeIntensityRow(row)
        return {
          ...source, id: `copy-week-${index}`, serverRowId: null, serverSortOrder: null,
          hasLogs: false, conflictMessage: null,
          intensity: source.intensity ? { ...source.intensity } : source.intensity,
          intensityBoxes: source.intensityBoxes?.map((box) => ({ ...box })),
          boxes: source.boxes.map((box) => ({ ...box })),
        }
      }),
    }

    await expect(reconcilePlan('p', weeks)).resolves.toMatchObject({ changedDays: 1 })

    expect(plans.batchDays).toHaveBeenCalledTimes(1)
    const body = vi.mocked(plans.batchDays).mock.calls[0][1]
    expect(body.delete_day_ids).toEqual([])
    expect(body.upsert_days.map((day) => day.week_number)).toEqual([2])
    expectCompatibleShape(body.upsert_days[0].exercises[0].sets, true)
  })

  it.each([
    ['bodyweight', true], ['legacy RPE', false],
  ] as const)('opens saved %s sets without any writes', async (_label, bodyweight) => {
    const baseline = serverPlan([serverDay([savedLegacyExercise(bodyweight)])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)

    await expect(reconcilePlan('p', mapPlanToWeeks(baseline, catalog)))
      .resolves.toMatchObject({ changedDays: 0 })

    for (const write of [plans.batchDays, plans.patchPlan, plans.deleteDay,
      plans.createExercise, plans.deleteExercise, plans.createSet]) {
      expect(write).not.toHaveBeenCalled()
    }
  })

  it.each([
    ['legacy weight', { intensity_mode: 'weight', target_value: '100.00', target_weight: '100.00' }],
    ['new fixed weight', { intensity_mode: 'weight', target_value: '120.00', target_weight: '120.00' }],
    ['new RPE', { load_mode: 'rpe', intensity_mode: 'rpe', target_value: '7.00', target_rpe: '7.0' }],
    ['new pct', { load_mode: 'pct', intensity_mode: 'rpe', target_value: '7.00', target_pct: '75.00', pct_anchor: 'e1rm' }],
    ['new RIR', { load_mode: 'rir', intensity_mode: 'rpe', target_value: '8.00', rir_target: 2 }],
    ['new RPE range', { load_mode: 'rpe_range', intensity_mode: 'rpe', target_value: '7.00', rpe_low: '7.00', rpe_high: '8.00' }],
    ['new weight range', { load_mode: 'weight_range', intensity_mode: 'weight', target_value: '100.00', weight_low: '100.00', weight_high: '110.00' }],
  ] as const)('keeps %s passthrough fields unchanged', async (_label, intensity) => {
    const stored = serverExercise('saved', 'saved-ex', 0)
    stored.sets[0] = { ...stored.sets[0], ...nullIntensity, ...intensity }
    const baseline = serverPlan([serverDay([stored, serverExercise('edited', 'edited-ex', 1)])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, catalog)
    weeks[0].days[0].rows[1].boxes[0].val = '110'

    await reconcilePlan('p', weeks)

    const expected = {
      set_number: 1, target_reps: 5, target_reps_max: null,
      load_mode: null, target_pct: null, target_rpe: null, rir_target: null,
      rpe_low: null, rpe_high: null, weight_low: null, weight_high: null, target_weight: null,
      ...intensity,
      ...('rir_target' in intensity ? { rir_target: '2' } : {}),
      set_type: 'working', rest_seconds: null, coach_note: null,
    }
    expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets)
      .toStrictEqual([expected])
  })
})

describe('reconcilePlan — authoritative day schedule after save', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBatchEcho()
  })

  it('binds a newly saved training day to the returned backend identity', async () => {
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([], 'draft'))
    const result = await reconcilePlan('p', [weekWithMondayRows([boundRow('new', null, 'ex1')])])

    expect(result.weeks[0].days[0]).toMatchObject({
      serverDayId: 'batch-day-1-1', completedAt: null, shiftedToDate: null, dateLabel: '1/1',
    })
    expect(result.weeks[0].days[0].rows[0].serverRowId).toBe('batch-ex-1-1-0')
  })

  it.each(['locked', '409'] as const)('returns the live schedule with a %s save failure', async (failure) => {
    const exercise = serverExercise('pe1', 'ex1', 0, '100', failure === 'locked')
    const liveDay = {
      ...serverDay([exercise], 'live-day'), shifted_to_date: '2026-01-05',
      completed_at: '2026-01-05T08:00:00Z',
    }
    const fresh = serverPlan([liveDay])
    const local = [weekWithMondayRows([boundRow('r1', 'pe1', 'ex1', '110', {
      serverSortOrder: 0, hasLogs: failure === 'locked',
    })])]
    if (failure === 'locked') vi.mocked(plans.getPlan).mockResolvedValue(fresh)
    else {
      vi.mocked(plans.getPlan).mockResolvedValueOnce(serverPlan([serverDay([exercise])])).mockResolvedValueOnce(fresh)
      vi.mocked(plans.batchDays).mockRejectedValueOnce(new ApiException(409, 'PLAN_HISTORY_IMMUTABLE'))
    }

    const result = await reconcilePlan('p', local).catch(error => error)

    expect(result).toBeInstanceOf(failure === 'locked' ? LockedRowMutationError : ReconcileConflict)
    expect(result.weeks[0].days[0]).toMatchObject({
      serverDayId: 'live-day', completedAt: liveDay.completed_at, shiftedToDate: '2026-01-05',
      dateLabel: '1/5', shiftBadge: { originalDate: '2026-01-01', days: 4 },
    })
    expect(result.weeks[0].days[0].rows[0].boxes[0].val).toBe('110')
  })

  it('replaces obsolete day identity and schedule after delete and recreate', async () => {
    const original = {
      ...serverDay([serverExercise('pe1', 'ex1', 0)], 'old-day'),
      shifted_to_date: '2026-01-04', completed_at: '2026-01-04T08:00:00Z',
    }
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([original]))
    const edited = weekWithMondayRows([boundRow('r1', 'pe1', 'ex1', '110')])
    edited.days[0] = {
      ...edited.days[0], serverDayId: 'old-day', completedAt: original.completed_at,
      shiftedToDate: original.shifted_to_date, dateLabel: '1/4',
      shiftBadge: { originalDate: '2026-01-01', days: 3 },
    }
    vi.mocked(plans.batchDays).mockImplementation(async (_id, body) => serverPlan(
      serverDaysFromBatch(body.upsert_days).map(day => ({ ...day, shifted_to_date: '2026-01-05' })),
    ))

    const result = await reconcilePlan('p', [edited])

    expect(vi.mocked(plans.batchDays).mock.calls[0][1].delete_day_ids).toEqual(['old-day'])
    expect(result.weeks[0].days[0]).toMatchObject({
      serverDayId: 'batch-day-1-1', completedAt: null, shiftedToDate: '2026-01-05',
      dateLabel: '1/5', shiftBadge: { originalDate: '2026-01-01', days: 4 },
    })
    expect(result.weeks[0].days[0].rows[0].boxes[0].val).toBe('110')
  })
})

describe('reconcilePlan — week-local row order', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBatchEcho()
  })

  it('persists reordered sort_order only in the week that was changed', async () => {
    const firstServer = [
      serverExercise('w1-a', 'a', 0),
      serverExercise('w1-b', 'b', 1),
      serverExercise('w1-c', 'c', 2),
    ]
    const secondServer = [
      serverExercise('w2-a', 'a', 0),
      serverExercise('w2-c', 'c', 1),
      serverExercise('w2-b', 'b', 2),
    ]
    vi.mocked(plans.getPlan).mockResolvedValue({
      ...serverPlan([
        serverDay(firstServer, 'day-w1'),
        { ...serverDay(secondServer, 'day-w2'), week_number: 2 },
      ], 'draft'),
      plan_weeks: 2,
    })
    const weeks = [
      numberedWeekWithMondayRows(1, firstServer.map((item) => (
        boundRow(item.id, item.id, item.exercise_id, '100', { serverSortOrder: item.sort_order })
      ))),
      numberedWeekWithMondayRows(2, secondServer.map((item) => (
        boundRow(item.id, item.id, item.exercise_id, '100', { serverSortOrder: item.sort_order })
      ))),
    ]
    const reordered = reorderRowsInWeek(weeks, () => 'main', 2, 0, 'w2-a', 'w2-b', 'after')!

    await reconcilePlan('p', reordered)

    const persistedDays = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days
    expect(persistedDays.map((day) => day.week_number)).toEqual([2])
    expect(persistedDays[0].exercises.map((item) => [item.exercise_id, item.sort_order])).toEqual([
      ['c', 0], ['b', 1], ['a', 2],
    ])
    expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days
      .every((day) => day.exercises.every((exercise) => !Object.hasOwn(exercise, 'target')))).toBe(true)
  })
})

describe('reconcilePlan — skippedRows counts only contentful unbound rows', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(plans.getPlan).mockResolvedValue({ id: 'p', plan_weeks: 1, start_date: '2026-01-01', status: 'draft', days: [] } as never)
    mockBatchEcho()
    vi.mocked(plans.deleteExercise).mockResolvedValue(undefined as never)
    vi.mocked(plans.createExercise).mockImplementation(async (_dayId, body) => ({
      id: `new-${body.exercise_id}-${body.sort_order}`,
    } as never))
  })

  it('counts a named-but-unbound row and ignores empty placeholder rows', async () => {
    const rows = [
      row({ id: 'a', exerciseId: 'ex1', name: '深蹲', boxes: [{ val: '100', empty: false }] }), // bound
      row({ id: 'b', exerciseId: null, name: '卧推' }),                                          // named, unbound → counts
      row({ id: 'c', exerciseId: null, name: '', boxes: [] }),                                   // empty placeholder → ignored
    ]
    const res = await reconcilePlan('p', [weekWithMondayRows(rows)])
    expect(res.skippedRows).toBe(1)
  })

  it('counts an unbound row that carries set values but no name', async () => {
    const rows = [
      row({ id: 'a', exerciseId: 'ex1', name: '深蹲', boxes: [{ val: '100', empty: false }] }), // bound
      row({ id: 'b', exerciseId: null, name: '', boxes: [{ val: '80', empty: false }] }),        // values, unbound → counts
    ]
    const res = await reconcilePlan('p', [weekWithMondayRows(rows)])
    expect(res.skippedRows).toBe(1)
  })

  it('reports zero skipped when every row is either bound or an empty placeholder', async () => {
    const rows = [
      row({ id: 'a', exerciseId: 'ex1', name: '深蹲', boxes: [{ val: '100', empty: false }] }),
      row({ id: 'c', exerciseId: null, name: '', boxes: [] }),
    ]
    const res = await reconcilePlan('p', [weekWithMondayRows(rows)])
    expect(res.skippedRows).toBe(0)
  })

  it('degrades incomplete bound rows to zero-set placeholders without mixing them into skipped rows', async () => {
    const rows = [
      row({
        id: 'no-sets', exerciseId: 'ex-no-sets', name: '深蹲', isMain: true,
        boxes: [], note: '保留备注',
      }),
      row({
        id: 'half-filled', exerciseId: 'ex-half-filled', name: '卧推', reps: '12',
        boxes: Array.from({ length: 5 }, () => ({ val: '', empty: true })),
      }),
      row({ id: 'complete', exerciseId: 'ex-complete', name: '硬拉', boxes: [{ val: '100', empty: false }] }),
      row({ id: 'unbound', exerciseId: null, name: '待绑定动作' }),
    ]

    const result = await reconcilePlan('p', [weekWithMondayRows(rows)])

    expect(result).toMatchObject({ changedDays: 1, degradedRows: 2, skippedRows: 1 })
    expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises).toEqual([
      expect.objectContaining({
        exercise_id: 'ex-no-sets', is_main_lift: true, notes: '保留备注', sets: [],
      }),
      expect.objectContaining({ exercise_id: 'ex-half-filled', sets: [] }),
      expect.objectContaining({ exercise_id: 'ex-complete', sets: [expect.any(Object)] }),
    ])
  })

  it('keeps the structural refusal for published plans — degrade is draft-only (spec 039 §1.2)', async () => {
    const incomplete = row({
      id: 'no-sets', exerciseId: 'ex-no-sets', name: '深蹲', isMain: true, boxes: [],
    })

    await expect(
      reconcilePlan('p', [weekWithMondayRows([incomplete])], undefined, { published: true }),
    ).rejects.toMatchObject({ code: 'PLAN_SET_SPEC_INCOMPLETE' })
    expect(plans.batchDays).not.toHaveBeenCalled()
  })

  it('refuses to degrade when the fresh server tree is already published, even if the caller still says draft', async () => {
    // Cross-device race: this page loaded the plan as a draft, another device
    // published it since. The fresh getPlan status is the authority.
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([], 'published'))
    const incomplete = row({
      id: 'no-sets', exerciseId: 'ex-no-sets', name: '深蹲', isMain: true, boxes: [],
    })

    await expect(
      reconcilePlan('p', [weekWithMondayRows([incomplete])]),
    ).rejects.toMatchObject({ code: 'PLAN_SET_SPEC_INCOMPLETE' })
    expect(plans.batchDays).not.toHaveBeenCalled()
  })

  it.each([
    ['intensity-only', {
      intensity: { mode: 'rpe' as const, value: '8', high: '' },
      intensityMode: 'per_set' as const,
      intensityBoxes: [{ val: '8', empty: false }, { val: '8.5', empty: false }],
      boxes: [{ val: '', empty: true }, { val: '', empty: true }],
    }],
    ['weight-only', {
      intensity: null,
      boxes: [{ val: '170', empty: false }, { val: '172.5', empty: false }],
    }],
    ['sparse mixed per-set', {
      intensity: { mode: 'rpe' as const, value: '8', high: '' },
      intensityMode: 'per_set' as const,
      intensityBoxes: [
        { val: '8', empty: false },
        { val: '', empty: true },
        { val: '9', empty: false },
      ],
      boxes: [
        { val: '', empty: true },
        { val: '172.5', empty: false },
        { val: '', empty: true },
      ],
    }],
  ])('does not skip or reject a complete %s row', async (_label, partial) => {
    const res = await reconcilePlan('p', [weekWithMondayRows([
      row({ id: 'complete', exerciseId: 'ex', name: '深蹲', ...partial }),
    ])])

    expect(res).toMatchObject({ changedDays: 1, skippedRows: 0 })
    expect(vi.mocked(plans.batchDays)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets)
      .toHaveLength(partial.boxes.length)
  })

  it('writes rep ranges as target_reps_max and includes the max in diffing', async () => {
    const rows = [
      row({
        id: 'a',
        exerciseId: 'ex1',
        name: '帕洛夫推+旋转',
        reps: '10-12',
        boxes: [{ val: '9', empty: false }],
        mode: 'rpe',
      }),
    ]

    await reconcilePlan('p', [weekWithMondayRows(rows)])

    expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets[0]).toEqual({
      set_number: 1, target_reps: 10, target_reps_max: 12,
      intensity_mode: 'rpe', target_value: '9',
      set_type: 'working', rest_seconds: null, coach_note: null,
    })
  })

  it('opens a legacy per-set RPE row without autosave rewriting load_mode', async () => {
    const legacy = legacyRpeExercise('legacy', 'legacy-ex', ['7.5', '8'])
    const baseline = serverPlan([serverDay([legacy])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([['legacy-ex', { name: '旧 RPE', custom: false }]]))

    await expect(reconcilePlan('p', weeks)).resolves.toMatchObject({ changedDays: 0 })
    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(plans.createExercise).not.toHaveBeenCalled()
  })

  it('round-trips a server zero-set placeholder without creating a dirty write loop', async () => {
    const placeholder = { ...serverExercise('placeholder', 'placeholder-ex', 0), sets: [] }
    const baseline = serverPlan([serverDay([placeholder])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([
      ['placeholder-ex', { name: '待填全动作', custom: false }],
    ]))

    expect(weeks[0].days[0].rows[0]).toMatchObject({ exerciseId: 'placeholder-ex', boxes: [] })
    await expect(reconcilePlan('p', weeks)).resolves.toMatchObject({
      changedDays: 0, degradedRows: 0, skippedRows: 0,
    })
    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(plans.createExercise).not.toHaveBeenCalled()
    expect(plans.createSet).not.toHaveBeenCalled()
  })

  it('treats a legacy pct row without pct_anchor as the default and performs no writes', async () => {
    const stored = serverExercise('legacy-pct', 'pct-ex', 0, '75')
    stored.sets[0] = {
      ...stored.sets[0],
      load_mode: 'pct',
      target_pct: '75',
      target_weight: null,
    }
    const baseline = serverPlan([serverDay([stored])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([['pct-ex', { name: '百分比动作', custom: false }]]))

    expect(weeks[0].days[0].rows[0].pctAnchor).toBe('one_rm')
    await expect(reconcilePlan('p', weeks)).resolves.toMatchObject({ changedDays: 0, skippedRows: 0 })
    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(plans.createExercise).not.toHaveBeenCalled()
    expect(plans.createSet).not.toHaveBeenCalled()
  })

  it('presents a legacy pure-weight row without autosave migrating load_mode', async () => {
    const legacy = serverExercise('legacy-weight', 'legacy-ex', 0, '170')
    legacy.sets[0] = { ...legacy.sets[0], load_mode: null, target_weight: null }
    const baseline = serverPlan([serverDay([legacy])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([['legacy-ex', { name: '旧重量', custom: false }]]))

    expect(weeks[0].days[0].rows[0]).toMatchObject({
      legacyWeightSource: true,
      intensity: null,
      boxes: [{ val: '170', empty: false }],
    })
    await expect(reconcilePlan('p', weeks)).resolves.toMatchObject({ changedDays: 0, skippedRows: 0 })
    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(plans.createExercise).not.toHaveBeenCalled()
  })

  it('opens stored per-set fixed_weight values without folding or writing them', async () => {
    const stored = serverExercise('fixed-per-set', 'fixed-ex', 0, '170')
    stored.sets = ['170', '172.5'].map((targetWeight, index) => ({
      ...stored.sets[0],
      id: `fixed-set-${index + 1}`,
      set_number: index + 1,
      load_mode: 'fixed_weight',
      target_weight: targetWeight,
      target_value: targetWeight,
    }))
    const baseline = serverPlan([serverDay([stored])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([['fixed-ex', { name: '存量固定重量', custom: false }]]))
    const mapped = weeks[0].days[0].rows[0]

    expect(mapped.boxes).toEqual([
      { val: '170', empty: false },
      { val: '172.5', empty: false },
    ])
    expect(displayedWeightMode(mapped)).toBe('per_set')
    await expect(reconcilePlan('p', weeks)).resolves.toMatchObject({ changedDays: 0, skippedRows: 0 })
    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(plans.createExercise).not.toHaveBeenCalled()
  })

  it('converts a legacy RPE row to per-set load_mode only after an explicit row edit', async () => {
    const legacy = legacyRpeExercise('legacy', 'legacy-ex', ['7.5', '8'])
    const baseline = serverPlan([serverDay([legacy])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    mockBatchEcho()
    const weeks = mapPlanToWeeks(baseline, new Map([['legacy-ex', { name: '旧 RPE', custom: false }]]))
    weeks[0].days[0].rows[0] = { ...materializeIntensityRow(weeks[0].days[0].rows[0]), reps: '6' }

    await reconcilePlan('p', weeks)

    const sets = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets
    expect(sets).toEqual([
      expect.objectContaining({ target_reps: 6, load_mode: 'rpe', target_rpe: '7.5', target_weight: null }),
      expect.objectContaining({ target_reps: 6, load_mode: 'rpe', target_rpe: '8', target_weight: null }),
    ])
    expect(sets.every((set) => set.intensity_mode === undefined && set.target_value === undefined)).toBe(true)
  })

  it('writes strength modes and all four weight modes without changing backend compatibility', async () => {
    const modes: ExerciseRow[] = [
      row({ id: 'pct', exerciseId: 'pct', name: 'pct', intensity: { mode: 'pct', value: '72.5', high: '' }, pctAnchor: 'e1rm', intensityMode: 'per_set', intensityBoxes: [{ val: '72.5', empty: false }, { val: '75', empty: false }], boxes: [{ val: '170', empty: false }, { val: '', empty: true }] }),
      row({ id: 'pct-default', exerciseId: 'pct-default', name: 'pct-default', intensity: { mode: 'pct', value: '70', high: '' }, boxes: [{ val: '', empty: true }] }),
      row({ id: 'rpe', exerciseId: 'rpe', name: 'rpe', intensity: { mode: 'rpe', value: '8', high: '' }, boxes: [{ val: '', empty: true }, { val: '', empty: true }] }),
      row({ id: 'rir', exerciseId: 'rir', name: 'rir', intensity: { mode: 'rir', value: '2', high: '' }, boxes: [{ val: '', empty: true }] }),
      row({ id: 'wr', exerciseId: 'wr', name: 'wr', intensity: { mode: 'weight_range', value: '165', high: '175' }, boxes: [{ val: '', empty: true }] }),
      row({ id: 'rr', exerciseId: 'rr', name: 'rr', intensity: { mode: 'rpe_range', value: '7', high: '8.5' }, boxes: [{ val: '170', empty: false }] }),
      row({ id: 'fixed', exerciseId: 'fixed', name: 'fixed', intensity: null, boxes: [{ val: '170', empty: false }, { val: '170', empty: false }], weightMode: 'uniform' }),
      row({ id: 'per', exerciseId: 'per', name: 'per', intensity: null, boxes: [{ val: '170', empty: false }, { val: '172.5', empty: false }], weightMode: 'per_set' }),
      row({ id: 'fixed-wire', exerciseId: 'fixed-wire', name: 'fixed-wire', intensity: { mode: 'fixed_weight', value: '', high: '' }, boxes: [{ val: '180', empty: false }], weightMode: 'uniform' }),
    ]

    await reconcilePlan('p', [weekWithMondayRows(modes)])

    const exercises = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises
    const byId = new Map(exercises.map((exercise) => [exercise.exercise_id, exercise.sets]))
    expect(byId.get('pct')).toEqual([
      expect.objectContaining({ load_mode: 'pct', target_pct: '72.5', pct_anchor: 'e1rm', target_weight: '170' }),
      expect.objectContaining({ load_mode: 'pct', target_pct: '75', pct_anchor: 'e1rm', target_weight: null }),
    ])
    expect(byId.get('pct-default')?.[0]).toEqual(expect.objectContaining({ load_mode: 'pct', pct_anchor: null }))
    expect(byId.get('rpe')?.[0]).toEqual(expect.objectContaining({ load_mode: 'rpe', target_rpe: '8' }))
    expect(byId.get('rir')?.[0]).toEqual(expect.objectContaining({ load_mode: 'rir', rir_target: '2' }))
    expect(byId.get('wr')?.[0]).toEqual(expect.objectContaining({ load_mode: 'weight_range', weight_low: '165', weight_high: '175', target_weight: null }))
    expect(byId.get('rr')?.[0]).toEqual(expect.objectContaining({ load_mode: 'rpe_range', rpe_low: '7', rpe_high: '8.5', target_weight: '170' }))
    expect(byId.get('fixed')).toEqual([
      expect.objectContaining({ load_mode: null, target_weight: '170' }),
      expect.objectContaining({ load_mode: null, target_weight: '170' }),
    ])
    expect(byId.get('per')).toEqual([
      expect.objectContaining({ load_mode: null, target_weight: '170' }),
      expect.objectContaining({ load_mode: null, target_weight: '172.5' }),
    ])
    expect(byId.get('fixed-wire')?.[0]).toEqual(expect.objectContaining({ load_mode: 'fixed_weight', target_weight: '180' }))
    expect(exercises.filter((exercise) => !exercise.exercise_id.startsWith('pct'))
      .flatMap((exercise) => exercise.sets)
      .every((set) => !Object.hasOwn(set, 'pct_anchor'))).toBe(true)
    expect(exercises.flatMap((exercise) => exercise.sets).every((set) => (
      set.intensity_mode === undefined && set.target_value === undefined
    ))).toBe(true)
  })

  it('persists bodyweight rows without synthetic RPE or a bodyweight note', async () => {
    const rows = [
      row({
        id: 'a',
        exerciseId: 'ex1',
        name: '双杠臂屈伸',
        reps: '10-15',
        mode: 'bodyweight',
        boxes: Array.from({ length: 4 }, () => ({ val: '', empty: true })),
        note: '先自重',
      }),
    ]

    await reconcilePlan('p', [weekWithMondayRows(rows)])

    const sets = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets
    expect(sets).toHaveLength(4)
    expect(sets.every(set => set.intensity_mode === undefined && set.target_value === undefined && set.coach_note == null)).toBe(true)
    expect(sets[0]).toEqual(expect.objectContaining({
      target_reps: 10,
      target_reps_max: 15,
      load_mode: 'bodyweight',
      rest_seconds: null,
    }))
  })

  it.each([null, 'rpe', 'rir', 'pct'] as const)('writes free weight with optional %s intensity', async (mode) => {
    const value = mode === 'rpe' ? '8' : mode === 'rir' ? '2' : '75'
    await reconcilePlan('p', [weekWithMondayRows([row({
      exerciseId: 'ex1', reps: '15', weightMode: 'free_weight',
      intensity: mode ? { mode, value, high: '' } : null,
      boxes: Array.from({ length: 3 }, () => ({ val: '', empty: true })),
    })])])
    const sets = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets
    expect(sets).toHaveLength(3)
    expect(sets[0]).toMatchObject({
      load_mode: 'free_weight', target_reps: 15, target_weight: null,
      target_rpe: mode === 'rpe' ? '8' : null,
      rir_target: mode === 'rir' ? '2' : null,
      target_pct: mode === 'pct' ? '75' : null,
    })
    expect(sets[0].intensity_mode).toBeUndefined()
    expect(sets[0].target_value).toBeUndefined()
    expect(sets[0].coach_note).toBeNull()
    expect(sets[0].pct_anchor).toBeUndefined()
  })

  it('writes every failure-reps set using the existing 015 contract, independently of load', async () => {
    await reconcilePlan('p', [weekWithMondayRows([row({
      exerciseId: 'ex1', reps: '力竭', mode: 'bodyweight', intensity: null,
      boxes: Array.from({ length: 3 }, () => ({ val: '', empty: true })),
    })])])
    const sets = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets
    expect(sets).toHaveLength(3)
    expect(sets.map(set => [set.load_mode, set.target_reps, set.set_type])).toEqual([
      ['bodyweight', 1, 'failed'], ['bodyweight', 1, 'failed'], ['bodyweight', 1, 'failed'],
    ])
  })

  it.each(['rpe_range', 'weight_range', 'fixed_weight', 'rpe', 'rir', 'pct'] as const)('ignores hidden legacy %s fields in bodyweight drafts', async (mode) => {
    await reconcilePlan('p', [weekWithMondayRows([row({
      exerciseId: 'ex1', reps: '15', mode: 'bodyweight', intensity: { mode, value: '7', high: '8' },
      boxes: [{ val: '', empty: true }],
    })])])
    const sets = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets
    expect(sets).toHaveLength(1)
    expect(sets[0]).toMatchObject({ load_mode: 'bodyweight', rpe_low: null, rpe_high: null, weight_low: null, weight_high: null, target_rpe: null, target_pct: null, rir_target: null })
  })

  it('does not impose a client-side status gate on published plans', async () => {
    vi.mocked(plans.getPlan).mockResolvedValue({
      id: 'p', plan_weeks: 1, start_date: '2026-01-01', status: 'published', days: [],
    } as never)

    await expect(reconcilePlan('p', [weekWithMondayRows([
      row({ exerciseId: 'ex1', name: '深蹲', boxes: [{ val: '100', empty: false }] }),
    ])])).resolves.toMatchObject({ changedDays: 1 })
    expect(plans.batchDays).toHaveBeenCalledTimes(1)
  })

  it('saves an incomplete bound prescription as a zero-set placeholder', async () => {
    vi.mocked(plans.getPlan).mockResolvedValue({
      id: 'p',
      plan_weeks: 1,
      start_date: '2026-01-01',
      status: 'draft',
      days: [{ id: 'old-day', week_number: 1, day_of_week: 1, exercises: [] }],
    } as never)
    const incomplete = row({
      exerciseId: 'ex1',
      name: '深蹲',
      reps: '5',
      boxes: [{ val: '', empty: true }],
    })

    await expect(reconcilePlan('p', [weekWithMondayRows([incomplete])])).resolves.toMatchObject({
      changedDays: 1, degradedRows: 1, skippedRows: 0,
    })
    expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets).toEqual([])
  })

  it.each([
    ['out-of-range KG', { boxes: [{ val: '1000', empty: false }] }],
    ['off-step RPE', { mode: 'rpe' as const, boxes: [{ val: '7.3', empty: false }] }],
    ['out-of-range reps', { reps: '99', boxes: [{ val: '100', empty: false }] }],
  ])('degrades %s through the shared guard without sending invalid set values', async (_label, partial) => {
    vi.mocked(plans.getPlan).mockResolvedValue({
      id: 'p',
      plan_weeks: 1,
      start_date: '2026-01-01',
      status: 'draft',
      days: [{ id: 'old-day', week_number: 1, day_of_week: 1, exercises: [] }],
    } as never)

    await expect(reconcilePlan('p', [weekWithMondayRows([
      row({ exerciseId: 'ex1', name: '深蹲', ...partial }),
    ])])).resolves.toMatchObject({ changedDays: 1, degradedRows: 1, skippedRows: 0 })
    expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets).toEqual([])
  })

  it('passes through richer per-set fields when another row changes the day', async () => {
    const richer = richerPerSetExercise()
    const baseline = serverPlan([serverDay([richer])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([
      ['ex1', { name: '深蹲', custom: false }],
    ]))
    weeks[0].days[0].rows.push(boundRow('new-row', null, 'new-ex', '60'))

    await expect(reconcilePlan('p', weeks)).resolves.toMatchObject({ changedDays: 1 })

    expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets)
      .toEqual([
        expect.objectContaining({ target_reps: 5, set_type: 'warmup', coach_note: '第 1 组', rest_seconds: 180 }),
        expect.objectContaining({ target_reps: 4, set_type: 'working', coach_note: '第 2 组', rest_seconds: 180 }),
        expect.objectContaining({ target_reps: 3, set_type: 'working', coach_note: '第 3 组', rest_seconds: 180 }),
      ])
  })

  it('keeps opaque rest and notes by set index when only first segment reps and count change, then stays idempotent', async () => {
    const richer = richerPerSetExercise()
    const baseline = serverPlan([serverDay([richer])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([
      ['ex1', { name: '深蹲', custom: false }],
    ]))
    weeks[0].days[0].rows[0].reps = '6'
    weeks[0].days[0].rows[0].boxes.push({ val: '100', empty: false })

    const first = await reconcilePlan('p', weeks)

    const writtenSets = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets
    expect(writtenSets.map((set) => ({
      reps: set.target_reps,
      rest: set.rest_seconds,
      note: set.coach_note,
    }))).toEqual([
      { reps: 6, rest: 180, note: '第 1 组' },
      { reps: 6, rest: 180, note: '第 2 组' },
      { reps: 4, rest: 180, note: '第 3 组' },
      { reps: 3, rest: null, note: null },
    ])

    const saved = await vi.mocked(plans.batchDays).mock.results[0].value
    vi.mocked(plans.getPlan).mockResolvedValue(saved)
    vi.mocked(plans.batchDays).mockClear()

    await expect(reconcilePlan('p', first.weeks)).resolves.toMatchObject({ changedDays: 0 })
    expect(plans.batchDays).not.toHaveBeenCalled()
  })

  it('drops the old bodyweight marker when an edited row switches to kg', async () => {
    const bodyweight: PlanExerciseResponse = {
      ...serverExercise('pe1', 'ex1', 0),
      sets: [1, 2].map((n) => ({
        ...serverExercise('pe1', 'ex1', 0).sets[0],
        id: `set${n}`, set_number: n, intensity_mode: 'rpe', target_value: '10',
        coach_note: '自重', rest_seconds: 90,
      })),
    }
    const baseline = serverPlan([serverDay([bodyweight])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([['ex1', { name: '双杠臂屈伸', custom: false }]]))
    const mapped = weeks[0].days[0].rows[0]
    expect(mapped.mode).toBe('bodyweight')
    weeks[0].days[0].rows[0] = boundRow(mapped.id, 'pe1', 'ex1', '100', {
      serverSortOrder: 0, opaqueSets: mapped.opaqueSets, opaqueSetBaseline: mapped.opaqueSetBaseline,
    })

    await reconcilePlan('p', weeks)

    const written = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets
    expect(written.map((set) => ({ note: set.coach_note, rest: set.rest_seconds, w: set.target_weight })))
      .toEqual([{ note: null, rest: 90, w: '100' }])
  })

  it('preserves app notes when an edited row switches to formal bodyweight', async () => {
    const richer = richerPerSetExercise()
    const baseline = serverPlan([serverDay([richer])], 'draft')
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([['ex1', { name: '深蹲', custom: false }]]))
    const target = weeks[0].days[0].rows[0]
    target.mode = 'bodyweight'
    target.boxes = [{ val: '', empty: true }]
    target.backoffs = target.backoffs?.map(part => ({ ...part, mode: 'bodyweight', boxes: [{ val: '', empty: true }] }))

    await reconcilePlan('p', weeks)

    const written = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises[0].sets
    expect(written.map((set) => ({ note: set.coach_note, rest: set.rest_seconds })))
      .toEqual([
        { note: '第 1 组', rest: 180 },
        { note: '第 2 组', rest: 180 },
        { note: '第 3 组', rest: 180 },
      ])
  })
})

describe('reconcilePlan — derived rest-day authority', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBatchEcho()
  })

  it('keeps server actions intact when a legacy day is rest:true but still has rows', async () => {
    const stored = serverExercise('stored', 'squat', 0)
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay([stored])], 'draft'))
    const week = weekWithMondayRows([
      boundRow('local', 'stored', 'squat', '100', { serverSortOrder: 0 }),
    ])
    week.days[0] = { ...week.days[0], rest: true }

    const result = await reconcilePlan('p', [week])

    expect(result.changedDays).toBe(0)
    expect(result.weeks[0].days[0].rows[0]).toMatchObject({ serverRowId: 'stored' })
    expect(plans.deleteDay).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(plans.batchDays).not.toHaveBeenCalled()
  })
})

describe('reconcilePlan — exercise-granularity history locks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBatchEcho()
    vi.mocked(plans.deleteExercise).mockResolvedValue(undefined as never)
    vi.mocked(plans.createSet).mockResolvedValue(undefined as never)
    vi.mocked(plans.patchPlan).mockResolvedValue({} as never)
    vi.mocked(plans.createExercise).mockImplementation(async (_dayId, body) => ({
      id: `new-${body.exercise_id}-${body.sort_order}`,
    } as never))
  })

  it('keeps a mixed day out of whole-day delete/recreate and performs row CRUD only', async () => {
    const locked = serverExercise('locked', 'lock-ex', 0, '90', true)
    const changed = serverExercise('changed', 'change-ex', 1, '100')
    const removed = serverExercise('removed', 'remove-ex', 2, '70')
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay([locked, changed, removed])]))

    const result = await reconcilePlan('p', [weekWithMondayRows([
      boundRow('l', 'locked', 'lock-ex', '90', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('c', 'changed', 'change-ex', '105', { serverSortOrder: 1 }),
      boundRow('n', null, 'new-ex', '50', { serverSortOrder: 2 }),
    ])])

    expect(plans.deleteDay).not.toHaveBeenCalled()
    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(plans.deleteExercise).toHaveBeenCalledWith('changed')
    expect(plans.deleteExercise).toHaveBeenCalledWith('removed')
    expect(plans.deleteExercise).not.toHaveBeenCalledWith('locked')
    expect(plans.createExercise).toHaveBeenCalledTimes(2)
    expect(plans.createExercise).toHaveBeenCalledWith('day1', expect.objectContaining({ exercise_id: 'change-ex', sort_order: 1 }))
    expect(plans.createExercise).toHaveBeenCalledWith('day1', expect.objectContaining({ exercise_id: 'new-ex', sort_order: 2 }))
    expect(vi.mocked(plans.createExercise).mock.calls[1][1]).not.toHaveProperty('target')
    expect(result.changedDays).toBe(1)
  })

  it('uses the createSet path to send anchors only for pct rows and encodes 1RM as null', async () => {
    const locked = serverExercise('locked', 'lock-ex', 0, '90', true)
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay([locked])]))

    await reconcilePlan('p', [weekWithMondayRows([
      boundRow('locked-row', 'locked', 'lock-ex', '90', { hasLogs: true, serverSortOrder: 0 }),
      row({
        id: 'pct-e1rm', exerciseId: 'pct-e1rm', name: 'pct-e1rm',
        intensity: { mode: 'pct', value: '75', high: '' }, pctAnchor: 'e1rm',
        boxes: [{ val: '', empty: true }],
      }),
      row({
        id: 'pct-default', exerciseId: 'pct-default', name: 'pct-default',
        intensity: { mode: 'pct', value: '70', high: '' }, pctAnchor: 'one_rm',
        boxes: [{ val: '', empty: true }],
      }),
      row({
        id: 'rpe', exerciseId: 'rpe', name: 'rpe',
        intensity: { mode: 'rpe', value: '8', high: '' }, pctAnchor: 'top_set',
        boxes: [{ val: '', empty: true }],
      }),
    ])])

    const bodies = vi.mocked(plans.createSet).mock.calls.map(([, body]) => body)
    expect(bodies).toEqual([
      expect.objectContaining({ load_mode: 'pct', pct_anchor: 'e1rm' }),
      expect.objectContaining({ load_mode: 'pct', pct_anchor: null }),
      expect.objectContaining({ load_mode: 'rpe' }),
    ])
    expect(bodies[2]).not.toHaveProperty('pct_anchor')
    expect(plans.batchDays).not.toHaveBeenCalled()
  })

  it('sends zero writes for a locked row and blocks a local locked-row mutation before other writes', async () => {
    const locked = serverExercise('locked', 'lock-ex', 0, '90', true)
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay([locked])]))
    const weeks = [weekWithMondayRows([
      boundRow('l', 'locked', 'lock-ex', '95', { hasLogs: true, serverSortOrder: 0 }),
    ])]

    await expect(reconcilePlan('p', weeks)).rejects.toBeInstanceOf(LockedRowMutationError)
    expect(plans.deleteDay).not.toHaveBeenCalled()
    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(plans.createExercise).not.toHaveBeenCalled()
  })

  it('does not treat an untouched locked legacy per-set RPE row as a mutation', async () => {
    const locked = legacyRpeExercise('locked-legacy', 'legacy-ex', ['7.5', '8'], true)
    const baseline = serverPlan([serverDay([locked])])
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const weeks = mapPlanToWeeks(baseline, new Map([['legacy-ex', { name: '旧 RPE', custom: false }]]))

    await expect(reconcilePlan('p', weeks)).resolves.toMatchObject({ changedDays: 0 })
    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(plans.createExercise).not.toHaveBeenCalled()
  })

  it('routes a day without logs through whole-day batch upsert', async () => {
    const original = serverExercise('old', 'ex', 0, '100')
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay([original])], 'draft'))
    await reconcilePlan('p', [weekWithMondayRows([boundRow('r', 'old', 'ex', '105')])])
    expect(plans.batchDays).toHaveBeenCalledWith('p', expect.objectContaining({
      // The changed day's original must be deleted in the same batch:
      // upsert_days is pure INSERT, so keeping it would duplicate the day.
      delete_day_ids: ['day1'],
      upsert_days: [expect.objectContaining({ week_number: 1, day_of_week: 1 })],
    }))
    expect(plans.deleteDay).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
  })

  it('omits plan_patch when published duration is unchanged and rejects published import defensively', async () => {
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([], 'published'))
    await reconcilePlan('p', [weekWithMondayRows([])], undefined, { published: true })
    expect(plans.patchPlan).not.toHaveBeenCalled()
    expect(plans.batchDays).not.toHaveBeenCalled()
    await expect(reconcileImportedPlan('p', [weekWithMondayRows([])], '2026-01-01', undefined, { published: true }))
      .rejects.toMatchObject({ code: 'PUBLISHED_IMPORT_FORBIDDEN' })
    expect(plans.patchPlan).not.toHaveBeenCalled()
  })

  it.each(['draft', 'published'] as const)('extends a %s plan with history in the leading batch without changing its start or locked days', async (status) => {
    const locked = serverExercise('locked', 'locked-ex', 0, '90', true)
    const lockedDay = { ...serverDay([locked]), shifted_to_date: '2026-01-03' }
    const baseline = serverPlan([lockedDay], status)
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    vi.mocked(plans.batchDays).mockImplementation(async (_id, body) => ({
      ...baseline, ...body.plan_patch,
      days: [lockedDay, ...serverDaysFromBatch(body.upsert_days)],
    }))
    const weeks = [
      ...mapPlanToWeeks(baseline, new Map([['locked-ex', { name: 'locked-ex', custom: false }]])),
      numberedWeekWithMondayRows(2, [boundRow('new', null, 'new-ex')]),
    ]
    const result = await reconcilePlan('p', weeks, undefined, { published: status === 'published' })
    expect(plans.batchDays).toHaveBeenCalledOnce()
    expect(vi.mocked(plans.batchDays).mock.calls[0][1]).toEqual({
      plan_patch: { plan_weeks: 2, end_date: '2026-01-14' },
      delete_day_ids: [],
      upsert_days: [expect.objectContaining({ week_number: 2, day_of_week: 1 })],
    })
    expect(plans.patchPlan).not.toHaveBeenCalled()
    expect(plans.deleteDay).not.toHaveBeenCalled()
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(result).toMatchObject({ planWeeks: 2, planStartDate: '2026-01-01', planEndDate: '2026-01-14' })
    expect(result.weeks[0].days[0]).toMatchObject(weeks[0].days[0])
  })

  it('shrinks an autosaved draft extension and deletes its removed days together on undo', async () => {
    const originalDay = serverDay([serverExercise('original', 'ex', 0)])
    const pastedDay = { ...serverDay([serverExercise('pasted', 'ex', 0)], 'pasted-day'), week_number: 2 }
    let live = { ...serverPlan([originalDay, pastedDay], 'draft'), plan_weeks: 2, end_date: '2026-01-14' }
    vi.mocked(plans.getPlan).mockImplementation(async () => live)
    vi.mocked(plans.batchDays).mockImplementation(async (_id, body) => {
      live = { ...live, ...body.plan_patch, days: live.days.filter(day => !body.delete_day_ids.includes(day.id)) }
      return live
    })
    const catalog = new Map([['ex', { name: 'ex', custom: false }]])
    const beforePaste = mapPlanToWeeks(serverPlan([originalDay], 'draft'), catalog)
    const result = await reconcilePlan('p', beforePaste)
    expect(plans.batchDays).toHaveBeenCalledWith('p', {
      plan_patch: { plan_weeks: 1, end_date: '2026-01-07' },
      delete_day_ids: ['pasted-day'], upsert_days: [],
    })
    expect(result).toMatchObject({ planWeeks: 1, planEndDate: '2026-01-07' })
    expect(live.days).toEqual([originalDay])
    expect(mapPlanToWeeks(await plans.getPlan('p'), catalog)).toEqual(beforePaste)
  })

  it.each([
    { status: 'published' as const, hasLogs: false },
    { status: 'published' as const, hasLogs: true },
    { status: 'draft' as const, hasLogs: true },
  ])('keeps persisted weeks but deletes undone paste days for $status with history=$hasLogs', async ({ status, hasLogs }) => {
    const originalDay = serverDay([serverExercise('original', 'ex', 0, '100', hasLogs)])
    const pastedDay = { ...serverDay([serverExercise('pasted', 'ex', 0)], 'pasted-day'), week_number: 2 }
    let live = { ...serverPlan([originalDay, pastedDay], status), plan_weeks: 2, end_date: '2026-01-14' }
    vi.mocked(plans.getPlan).mockImplementation(async () => live)
    vi.mocked(plans.batchDays).mockImplementation(async (_id, body) => {
      live = { ...live, ...body.plan_patch, days: live.days.filter(day => !body.delete_day_ids.includes(day.id)) }
      return live
    })
    const catalog = new Map([['ex', { name: 'ex', custom: false }]])
    const beforePaste = mapPlanToWeeks(serverPlan([originalDay], status), catalog)
    const result = await reconcilePlan('p', beforePaste)
    expect(plans.batchDays).toHaveBeenCalledWith('p', { delete_day_ids: ['pasted-day'], upsert_days: [] })
    expect(plans.patchPlan).not.toHaveBeenCalled()
    expect(result).toMatchObject({ planWeeks: 2, planStartDate: '2026-01-01', planEndDate: '2026-01-14' })
    expect(result.weeks).toHaveLength(2)
    expect(result.weeks[1].days.every(day => day.rest && !day.rows.length)).toBe(true)
    expect(live.days).toEqual([originalDay])
    expect(result.weeks).toMatchObject(mapPlanToWeeks(await plans.getPlan('p'), catalog))
  })

  it('sends extension only in the first chunk and does not resend it on an unchanged retry', async () => {
    let live = serverPlan([], 'published')
    vi.mocked(plans.getPlan).mockImplementation(async () => live)
    vi.mocked(plans.batchDays).mockImplementation(async (_id, body) => {
      live = { ...live, ...body.plan_patch, days: [...live.days, ...serverDaysFromBatch(body.upsert_days)] }
      return live
    })
    const weeks = Array.from({ length: 16 }, (_, index) => ({
      ...numberedWeekWithMondayRows(index + 1, []),
      days: Array.from({ length: 7 }, (_, dow) => ({ dow, dowLabel: '', dateLabel: '', rest: false,
        rows: [boundRow(`r-${index}-${dow}`, null, 'ex')] })),
    }))
    const result = await reconcilePlan('p', weeks, undefined, { published: true })
    expect(plans.batchDays).toHaveBeenCalledTimes(2)
    expect(vi.mocked(plans.batchDays).mock.calls[0][1].plan_patch)
      .toEqual({ plan_weeks: 16, end_date: '2026-04-22' })
    expect(vi.mocked(plans.batchDays).mock.calls[1][1]).not.toHaveProperty('plan_patch')
    vi.mocked(plans.batchDays).mockClear()
    await reconcilePlan('p', result.weeks, undefined, { published: true })
    expect(plans.batchDays).not.toHaveBeenCalled()
  })

  it('persists an empty extension in a metadata-only batch', async () => {
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([], 'published'))
    vi.mocked(plans.batchDays).mockResolvedValue({ ...serverPlan([]), plan_weeks: 2, end_date: '2026-01-14' })
    await reconcilePlan('p', [weekWithMondayRows([]), numberedWeekWithMondayRows(2, [])], undefined, { published: true })
    expect(plans.batchDays).toHaveBeenCalledWith('p', {
      plan_patch: { plan_weeks: 2, end_date: '2026-01-14' }, delete_day_ids: [], upsert_days: [],
    })
  })

  it('acknowledges the extended server calendar on retry after a successful batch response is lost', async () => {
    let live = serverPlan([], 'published')
    vi.mocked(plans.getPlan).mockImplementation(async () => live)
    vi.mocked(plans.batchDays).mockImplementationOnce(async (_id, body) => {
      live = { ...live, ...body.plan_patch, days: serverDaysFromBatch(body.upsert_days) }
      throw new Error('response lost after commit')
    })
    const weeks = [weekWithMondayRows([]), numberedWeekWithMondayRows(2, [boundRow('new', null, 'ex')])]
    await expect(reconcilePlan('p', weeks, undefined, { published: true })).rejects.toThrow('response lost')
    const retried = await reconcilePlan('p', weeks, undefined, { published: true })
    expect(retried).toMatchObject({ changedDays: 0, planWeeks: 2, planStartDate: '2026-01-01', planEndDate: '2026-01-14' })
    expect(plans.batchDays).toHaveBeenCalledOnce()
  })

  it.each([1, 2])('does not patch published duration when local %s weeks do not exceed the server', async (count) => {
    vi.mocked(plans.getPlan).mockResolvedValue({ ...serverPlan([]), plan_weeks: 2, end_date: '2026-01-14' })
    const weeks = Array.from({ length: count }, (_, i) => numberedWeekWithMondayRows(i + 1, [boundRow(`r-${i}`, null, 'ex')]))
    await reconcilePlan('p', weeks, undefined, { published: true })
    expect(plans.batchDays).toHaveBeenCalledOnce()
    expect(vi.mocked(plans.batchDays).mock.calls[0][1]).not.toHaveProperty('plan_patch')
  })

  it('runs the unlocked batch before mixed-day row CRUD and reports both progress routes', async () => {
    const unlocked = serverExercise('unlocked', 'unlocked-ex', 0, '100')
    const locked = { ...serverExercise('locked', 'locked-ex', 0, '90', true), plan_day_id: 'mixed-day' }
    const mutable = { ...serverExercise('mutable', 'mutable-ex', 1, '80'), plan_day_id: 'mixed-day' }
    const mixedDay = { ...serverDay([locked, mutable], 'mixed-day'), day_of_week: 2 }
    const initial = serverPlan([serverDay([unlocked]), mixedDay])
    vi.mocked(plans.getPlan).mockResolvedValue(initial)
    vi.mocked(plans.batchDays).mockResolvedValue(initial)
    const week = weekWithMondayRows([boundRow('u', 'unlocked', 'unlocked-ex', '105')])
    week.days[1] = { ...week.days[1], rest: false, rows: [
      boundRow('l', 'locked', 'locked-ex', '90', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('m', 'mutable', 'mutable-ex', '85', { serverSortOrder: 1 }),
    ] }
    const progress = vi.fn()

    const result = await reconcilePlan('p', [week], progress)

    expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days).toEqual([
      expect.objectContaining({ week_number: 1, day_of_week: 1 }),
    ])
    expect(plans.deleteExercise).toHaveBeenCalledWith('mutable')
    expect(vi.mocked(plans.batchDays).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(plans.deleteExercise).mock.invocationCallOrder[0])
    expect(progress.mock.calls).toEqual([[1, 2], [2, 2]])
    expect(result.changedDays).toBe(2)
  })
})

describe('reconcilePlan — batch payload and errors', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBatchEcho()
  })

  it('upserts only changed non-empty days, deletes a cleared day, and preserves result counts', async () => {
    const changed = serverDay([serverExercise('changed', 'change-ex', 0, '100')], 'changed-day')
    const unchangedExercise = { ...serverExercise('same', 'same-ex', 0, '80'), plan_day_id: 'same-day' }
    const unchanged = { ...serverDay([unchangedExercise], 'same-day'), day_of_week: 2 }
    const clearedExercise = { ...serverExercise('clear', 'clear-ex', 0, '60'), plan_day_id: 'clear-day' }
    const cleared = { ...serverDay([clearedExercise], 'clear-day'), day_of_week: 3 }
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([changed, unchanged, cleared], 'draft'))
    const week = weekWithMondayRows([
      boundRow('changed-row', 'changed', 'change-ex', '105'),
      row({ id: 'unbound', name: '未绑定动作' }),
    ])
    week.days[1] = { ...week.days[1], rest: false, rows: [boundRow('same-row', 'same', 'same-ex', '80')] }

    const result = await reconcilePlan('p', [week])

    expect(plans.batchDays).toHaveBeenCalledTimes(1)
    expect(vi.mocked(plans.batchDays).mock.calls[0][1]).toEqual({
      delete_day_ids: ['changed-day', 'clear-day'],
      upsert_days: [{
        week_number: 1, day_of_week: 1, sort_order: 0,
        exercises: [{
          row_key: expect.stringMatching(/^[a-f0-9-]{36}$/), exercise_id: 'change-ex', is_main_lift: false, sort_order: 0, notes: null, tempo: null,
          sets: [{
            set_number: 1, target_reps: 5, target_reps_max: null, load_mode: null,
            target_pct: null, target_rpe: null, rir_target: null, rpe_low: null, rpe_high: null,
            weight_low: null, weight_high: null, target_weight: '105',
            set_type: 'working', rest_seconds: null, coach_note: null,
          }],
        }],
      }],
    })
    expect(result).toMatchObject({ changedDays: 2, skippedRows: 1 })
    expect(result.weeks[0].days[0].rows[0].serverRowId).toBe('batch-ex-1-1-0')
  })

  it('sends no batch request when the live baseline already matches', async () => {
    const same = { ...serverExercise('same', 'same-ex', 0, '80'), target: 'retired-value' }
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay([same])], 'draft'))

    const result = await reconcilePlan('p', [weekWithMondayRows([
      boundRow('same-row', 'same', 'same-ex', '80'),
    ])])

    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(result.changedDays).toBe(0)
    expect(result.weeks[0].days[0].rows[0].serverRowId).toBe('same')
  })

  it('propagates EXERCISE_NOT_FOUND_OR_HIDDEN without a 409 refetch/merge', async () => {
    const error = new ApiException(400, 'EXERCISE_NOT_FOUND_OR_HIDDEN')
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([], 'draft'))
    vi.mocked(plans.batchDays).mockRejectedValueOnce(error)

    await expect(reconcilePlan('p', [weekWithMondayRows([
      boundRow('new', null, 'hidden-ex', '50'),
    ])])).rejects.toBe(error)
    expect(plans.getPlan).toHaveBeenCalledTimes(1)
  })

  it('chunks more than 60 upserts sequentially and sends import patch/deletes only in the first chunk', async () => {
    let dayIndex = 0
    const weeks: Week[] = Array.from({ length: 9 }, (_, weekIndex) => ({
      num: weekIndex + 1,
      num2: String(weekIndex + 1).padStart(2, '0'),
      range: '', isCurrent: false, vol: '',
      days: Array.from({ length: 7 }, (_, dow) => {
        const index = dayIndex++
        return {
          dow, dowLabel: '', dateLabel: '', rest: index >= 61,
          rows: index < 61 ? [boundRow(`row-${index}`, null, `exercise-${index}`, '50')] : [],
        }
      }),
    }))
    const outside = { ...serverDay([], 'outside'), week_number: 10 }
    const baseline = { ...serverPlan([outside], 'draft'), plan_weeks: 10 }
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const liveDays = new Map<string, PlanDayResponse>([['outside', outside]])
    vi.mocked(plans.batchDays).mockImplementation(async (_planId, body) => {
      for (const id of body.delete_day_ids) liveDays.delete(id)
      for (const day of serverDaysFromBatch(body.upsert_days)) liveDays.set(day.id, day)
      return { ...baseline, days: [...liveDays.values()] }
    })
    const progress = vi.fn()

    const result = await reconcileImportedPlan('p', weeks, '2026-01-01', progress)

    expect(plans.batchDays).toHaveBeenCalledTimes(2)
    const first = vi.mocked(plans.batchDays).mock.calls[0][1]
    const second = vi.mocked(plans.batchDays).mock.calls[1][1]
    expect(first.plan_patch).toEqual({
      plan_weeks: 9, start_date: '2026-01-01', end_date: '2026-03-04',
    })
    expect(first.delete_day_ids).toEqual(['outside'])
    expect(first.upsert_days).toHaveLength(60)
    expect(second).not.toHaveProperty('plan_patch')
    expect(second.delete_day_ids).toEqual([])
    expect(second.upsert_days).toHaveLength(1)
    expect(progress.mock.calls).toEqual([[1, 2], [2, 2]])
    expect(result.changedDays).toBe(61)
    expect(result.weeks[0].days[0].rows[0].serverRowId).toBe('batch-ex-1-1-0')
    expect(result.weeks[8].days[4].rows[0].serverRowId).toBe('batch-ex-9-5-0')
  })
})

describe('reconcilePlan — partial success identity convergence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(plans.deleteExercise).mockResolvedValue(undefined as never)
    vi.mocked(plans.createSet).mockResolvedValue(undefined as never)
  })

  it('claims a new row whose POST succeeded but response was lost, without duplicating it on resave', async () => {
    const locked = serverExercise('locked', 'lock', 0, '90', true)
    const landed = serverExercise('landed', 'new', 1, '50')
    vi.mocked(plans.getPlan)
      .mockResolvedValueOnce(serverPlan([serverDay([locked])]))
      .mockResolvedValueOnce(serverPlan([serverDay([locked, landed])]))
    vi.mocked(plans.createExercise).mockRejectedValueOnce(new Error('response lost'))
    const weeks = [weekWithMondayRows([
      boundRow('l', 'locked', 'lock', '90', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('n', null, 'new', '50'),
    ])]

    await expect(reconcilePlan('p', weeks)).rejects.toThrow('response lost')
    const result = await reconcilePlan('p', weeks)
    expect(plans.createExercise).toHaveBeenCalledTimes(1)
    expect(result.weeks[0].days[0].rows[1].serverRowId).toBe('landed')
    expect(result.changedDays).toBe(0)
  })

  it('downgrades a row with a successful DELETE and failed recreate POST to a new row on resave', async () => {
    const locked = serverExercise('locked', 'lock', 0, '90', true)
    const old = serverExercise('old', 'edit', 1, '100')
    vi.mocked(plans.getPlan)
      .mockResolvedValueOnce(serverPlan([serverDay([locked, old])]))
      .mockResolvedValueOnce(serverPlan([serverDay([locked])]))
    vi.mocked(plans.createExercise)
      .mockRejectedValueOnce(new Error('post failed'))
      .mockResolvedValueOnce({ id: 'replacement' } as never)
    const weeks = [weekWithMondayRows([
      boundRow('l', 'locked', 'lock', '90', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('e', 'old', 'edit', '105', { serverSortOrder: 1 }),
    ])]

    await expect(reconcilePlan('p', weeks)).rejects.toThrow('post failed')
    const result = await reconcilePlan('p', weeks)
    expect(plans.deleteExercise).toHaveBeenCalledTimes(1)
    expect(plans.createExercise).toHaveBeenCalledTimes(2)
    expect(plans.createExercise).toHaveBeenLastCalledWith('day1', expect.objectContaining({ sort_order: 1 }))
    expect(result.weeks[0].days[0].rows[1].serverRowId).toBe('replacement')
  })

  it('gives a valid id first claim over an orphan when two rows have identical canon', async () => {
    const locked = serverExercise('locked', 'lock', 0, '90', true)
    const a = serverExercise('a', 'dup', 1, '100')
    const b = serverExercise('b', 'dup', 2, '100')
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay([locked, a, b])]))
    const result = await reconcilePlan('p', [weekWithMondayRows([
      boundRow('l', 'locked', 'lock', '90', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('valid', 'a', 'dup', '100', { serverSortOrder: 1 }),
      boundRow('orphan', 'gone', 'dup', '100', { serverSortOrder: 2 }),
    ])])

    const rows = result.weeks[0].days[0].rows
    expect(rows.find((item) => item.id === 'valid')?.serverRowId).toBe('a')
    expect(rows.find((item) => item.id === 'orphan')?.serverRowId).toBe('b')
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    expect(plans.createExercise).not.toHaveBeenCalled()
  })
})

describe('reconcilePlan — mixed-day sort_order invariants', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(plans.deleteExercise).mockResolvedValue(undefined as never)
    vi.mocked(plans.createSet).mockResolvedValue(undefined as never)
    vi.mocked(plans.createExercise).mockImplementation(async (_day, body) => ({ id: `new-${body.exercise_id}` } as never))
  })

  it.each([
    ['locked before', [serverExercise('lock', 'lock', 0, '90', true), serverExercise('edit', 'edit', 1)], 1],
    ['locked after', [serverExercise('edit', 'edit', 0), serverExercise('lock', 'lock', 1, '90', true)], 0],
  ])('reuses the edited row slot with %s and never writes the locked slot', async (_name, baseline, expectedSlot) => {
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay(baseline)]))
    const lock = baseline.find((exercise) => exercise.has_logs)!
    const edit = baseline.find((exercise) => !exercise.has_logs)!
    const result = await reconcilePlan('p', [weekWithMondayRows([
      boundRow('lock-row', lock.id, lock.exercise_id, '90', { hasLogs: true, serverSortOrder: lock.sort_order }),
      boundRow('edit-row', edit.id, edit.exercise_id, '105', { serverSortOrder: edit.sort_order }),
    ])])
    expect(plans.createExercise).toHaveBeenCalledWith('day1', expect.objectContaining({ sort_order: expectedSlot }))
    expect(plans.deleteExercise).not.toHaveBeenCalledWith(lock.id)
    const visible = result.weeks[0].days[0].rows.map((item) => item.serverSortOrder)
    expect(visible).toEqual([...visible].sort((a, b) => a! - b!))
  })

  it('reuses multiple replacement slots, fills released slots, then appends overflow at max+1', async () => {
    const baseline = [
      serverExercise('a', 'a', 0), serverExercise('b', 'b', 1),
      serverExercise('lock', 'lock', 2, '90', true), serverExercise('remove', 'remove', 3),
    ]
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay(baseline)]))
    const result = await reconcilePlan('p', [weekWithMondayRows([
      boundRow('a-row', 'a', 'a', '101', { serverSortOrder: 0 }),
      boundRow('b-row', 'b', 'b', '102', { serverSortOrder: 1 }),
      boundRow('lock-row', 'lock', 'lock', '90', { hasLogs: true, serverSortOrder: 2 }),
      boundRow('new-1', null, 'new-1', '50', { serverSortOrder: 3 }),
      boundRow('new-2', null, 'new-2', '60'),
    ])])
    const calls = vi.mocked(plans.createExercise).mock.calls.map(([, body]) => [body.exercise_id, body.sort_order])
    expect(calls).toEqual([['a', 0], ['b', 1], ['new-1', 3], ['new-2', 4]])
    expect(result.weeks[0].days[0].rows.map((item) => item.serverSortOrder)).toEqual([0, 1, 2, 3, 4])
  })

  it('puts a pure append after the current maximum sort_order', async () => {
    const baseline = [serverExercise('edit', 'edit', 2), serverExercise('lock', 'lock', 5, '90', true)]
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay(baseline)]))
    await reconcilePlan('p', [weekWithMondayRows([
      boundRow('edit-row', 'edit', 'edit', '100', { serverSortOrder: 2 }),
      boundRow('lock-row', 'lock', 'lock', '90', { hasLogs: true, serverSortOrder: 5 }),
      boundRow('new', null, 'new', '50'),
    ])])
    expect(plans.createExercise).toHaveBeenCalledWith('day1', expect.objectContaining({ exercise_id: 'new', sort_order: 6 }))
  })

  it('keeps a pure append at the tail instead of consuming an unrelated removed slot', async () => {
    const baseline = [
      serverExercise('lock', 'lock', 0, '90', true),
      serverExercise('remove', 'remove', 1),
      serverExercise('keep', 'keep', 2),
    ]
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay(baseline)]))
    await reconcilePlan('p', [weekWithMondayRows([
      boundRow('lock-row', 'lock', 'lock', '90', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('keep-row', 'keep', 'keep', '100', { serverSortOrder: 2 }),
      boundRow('new', null, 'new', '50'),
    ])])
    expect(plans.createExercise).toHaveBeenCalledWith('day1', expect.objectContaining({ exercise_id: 'new', sort_order: 3 }))
  })
})

describe('reconcilePlan — scoped 409 merge', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBatchEcho()
    vi.mocked(plans.createSet).mockResolvedValue(undefined as never)
    vi.mocked(plans.deleteExercise).mockResolvedValue(undefined as never)
    vi.mocked(plans.createExercise).mockResolvedValue({ id: 'new' } as never)
  })

  it.each(['bodyweight', 'free_weight'] as const)('restores formal %s and its independent RPE after a scoped 409', async loadMode => {
    const target = serverExercise('target', 'target', 0)
    target.sets[0] = { ...target.sets[0], load_mode: loadMode, intensity_mode: 'rpe', target_value: '10', target_rpe: '8' }
    const baseline = serverPlan([serverDay([target])])
    vi.mocked(plans.getPlan).mockResolvedValueOnce(baseline)
      .mockResolvedValueOnce(serverPlan([serverDay([{ ...target, has_logs: true }])]))
    vi.mocked(plans.batchDays).mockRejectedValueOnce(new ApiException(409, 'DAY_HISTORY_IMMUTABLE', {
      details: { day_id: 'day1' },
    }))
    const weeks = mapPlanToWeeks(baseline, new Map())
    weeks[0].days[0].rows[0].reps = '6'
    const conflict = await reconcilePlan('p', weeks).catch(error => error)
    expect(conflict).toBeInstanceOf(ReconcileConflict)
    const restored = conflict.weeks[0].days[0].rows[0]
    expect(displayedWeightMode(restored)).toBe(loadMode)
    expect(restored).toMatchObject({ hasLogs: true, reps: '5',
      intensity: { mode: 'rpe', value: '8', high: '' }, intensityBoxes: [{ val: '8', empty: false }] })
  })

  it('EXERCISE_HISTORY_IMMUTABLE restores and locks only the named row', async () => {
    const lock = serverExercise('existing-lock', 'lock', 0, '90', true)
    const target = serverExercise('target', 'target', 1, '100')
    const other = serverExercise('other', 'other', 2, '70')
    const freshTarget = { ...target, has_logs: true }
    vi.mocked(plans.getPlan)
      .mockResolvedValueOnce(serverPlan([serverDay([lock, target, other])]))
      .mockResolvedValueOnce(serverPlan([serverDay([lock, freshTarget, other])]))
    vi.mocked(plans.deleteExercise).mockRejectedValueOnce(new ApiException(409, 'EXERCISE_HISTORY_IMMUTABLE', {
      details: { exercise_ids: ['target'] },
    }))
    const weeks = [weekWithMondayRows([
      boundRow('l', 'existing-lock', 'lock', '90', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('t', 'target', 'target', '105', { serverSortOrder: 1 }),
      boundRow('o', 'other', 'other', '75', { serverSortOrder: 2 }),
    ])]

    const error = await reconcilePlan('p', weeks).catch((caught) => caught)
    expect(error).toBeInstanceOf(ReconcileConflict)
    const conflict = error as ReconcileConflict
    const rows = conflict.weeks[0].days[0].rows
    expect(rows.find((item) => item.id === 't')).toMatchObject({ hasLogs: true, boxes: [{ val: '100', empty: false }] })
    expect(rows.find((item) => item.id === 't')?.conflictMessage).toContain('已锁定并还原')
    expect(rows.find((item) => item.id === 'o')?.boxes[0].val).toBe('75')
  })

  it('DAY_HISTORY_IMMUTABLE reclassifies to mixed, restores only newly frozen rows, and resaves by row', async () => {
    const target = serverExercise('target', 'target', 0, '100')
    const other = serverExercise('other', 'other', 1, '70')
    const fresh = serverDay([{ ...target, has_logs: true }, other])
    vi.mocked(plans.getPlan)
      .mockResolvedValueOnce(serverPlan([serverDay([target, other])], 'published'))
      .mockResolvedValueOnce(serverPlan([fresh], 'published'))
      .mockResolvedValueOnce(serverPlan([fresh], 'published'))
    vi.mocked(plans.batchDays).mockRejectedValueOnce(new ApiException(409, 'DAY_HISTORY_IMMUTABLE', {
      details: { day_id: 'day1' },
    }))
    const local = [weekWithMondayRows([
      boundRow('t', 'target', 'target', '105', { serverSortOrder: 0 }),
      boundRow('o', 'other', 'other', '75', { serverSortOrder: 1 }),
    ])]
    const conflict = await reconcilePlan('p', local).catch((caught) => caught) as ReconcileConflict
    expect(conflict.weeks[0].days[0].rows[0]).toMatchObject({ hasLogs: true, boxes: [{ val: '100', empty: false }] })
    expect(conflict.weeks[0].days[0].rows[1].boxes[0].val).toBe('75')

    vi.mocked(plans.deleteExercise).mockResolvedValue(undefined as never)
    await reconcilePlan('p', conflict.weeks)
    expect(plans.batchDays).toHaveBeenCalledTimes(1)
    expect(plans.deleteExercise).toHaveBeenCalledWith('other')
    expect(plans.deleteExercise).not.toHaveBeenCalledWith('target')
  })

  it('DAY_HISTORY_IMMUTABLE scope is strict: named day restored, other newly frozen day keeps local edits', async () => {
    const t1 = serverExercise('t1', 't1-ex', 0, '100')
    const t2 = { ...serverExercise('t2', 't2-ex', 0, '80'), plan_day_id: 'day2' }
    const day2 = { ...serverDay([t2], 'day2'), day_of_week: 2 }
    const freshDay1 = serverDay([{ ...t1, has_logs: true }])
    const freshDay2 = { ...serverDay([{ ...t2, has_logs: true }], 'day2'), day_of_week: 2 }
    vi.mocked(plans.getPlan)
      .mockResolvedValueOnce(serverPlan([serverDay([t1]), day2], 'published'))
      .mockResolvedValueOnce(serverPlan([freshDay1, freshDay2], 'published'))
    vi.mocked(plans.batchDays).mockRejectedValueOnce(new ApiException(409, 'DAY_HISTORY_IMMUTABLE', {
      details: { day_ids: ['day1'] },
    }))
    const week = weekWithMondayRows([boundRow('a', 't1', 't1-ex', '105', { serverSortOrder: 0 })])
    week.days[1] = { ...week.days[1], rest: false, rows: [boundRow('b', 't2', 't2-ex', '85', { serverSortOrder: 0 })] }

    const conflict = await reconcilePlan('p', [week]).catch((caught) => caught) as ReconcileConflict
    expect(conflict).toBeInstanceOf(ReconcileConflict)
    expect(conflict.weeks[0].days[0].rows[0]).toMatchObject({ hasLogs: true, boxes: [{ val: '100', empty: false }] })
    // out-of-scope day: content stays local-wins; lock metadata still refreshes so the
    // next save surfaces a per-row conflict instead of another blind 409
    expect(conflict.weeks[0].days[1].rows[0]).toMatchObject({ hasLogs: true, boxes: [{ val: '85', empty: false }] })
  })

  it('missing 409 details never widens server-wins beyond newly frozen rows', async () => {
    const lock = serverExercise('existing-lock', 'lock', 0, '90', true)
    const target = serverExercise('target', 'target', 1, '100')
    const other = serverExercise('other', 'other', 2, '70')
    vi.mocked(plans.getPlan)
      .mockResolvedValueOnce(serverPlan([serverDay([lock, target, other])]))
      .mockResolvedValueOnce(serverPlan([serverDay([lock, { ...target, has_logs: true }, other])]))
    vi.mocked(plans.deleteExercise).mockRejectedValueOnce(new ApiException(409, 'EXERCISE_HISTORY_IMMUTABLE'))
    const weeks = [weekWithMondayRows([
      boundRow('l', 'existing-lock', 'lock', '90', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('t', 'target', 'target', '105', { serverSortOrder: 1 }),
      boundRow('o', 'other', 'other', '75', { serverSortOrder: 2 }),
    ])]

    const conflict = await reconcilePlan('p', weeks).catch((caught) => caught) as ReconcileConflict
    expect(conflict).toBeInstanceOf(ReconcileConflict)
    const rows = conflict.weeks[0].days[0].rows
    expect(rows.find((item) => item.id === 't')).toMatchObject({ hasLogs: true, boxes: [{ val: '100', empty: false }] })
    expect(rows.find((item) => item.id === 'o')).toMatchObject({ hasLogs: false, boxes: [{ val: '75', empty: false }] })
    expect(rows.find((item) => item.id === 'l')?.conflictMessage).toBeNull()
  })

  it('rebinds a successfully posted new row during 409 merge and locks the named row in the other day', async () => {
    const lock1 = serverExercise('lock1', 'l1', 0, '90', true)
    const lock2 = { ...serverExercise('lock2', 'l2', 0, '80', true), plan_day_id: 'day2' }
    const eOld = { ...serverExercise('e-old', 'e-ex', 1, '70'), plan_day_id: 'day2' }
    const day2 = { ...serverDay([lock2, eOld], 'day2'), day_of_week: 2 }
    const posted = serverExercise('new', 'new-ex', 1, '50')
    const freshDay1 = serverDay([lock1, posted])
    const freshDay2 = { ...serverDay([lock2, { ...eOld, has_logs: true }], 'day2'), day_of_week: 2 }
    vi.mocked(plans.getPlan)
      .mockResolvedValueOnce(serverPlan([serverDay([lock1]), day2], 'published'))
      .mockResolvedValueOnce(serverPlan([freshDay1, freshDay2], 'published'))
    vi.mocked(plans.deleteExercise).mockRejectedValueOnce(new ApiException(409, 'EXERCISE_HISTORY_IMMUTABLE', {
      details: { exercise_ids: ['e-old'] },
    }))
    const week = weekWithMondayRows([
      boundRow('k1', 'lock1', 'l1', '90', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('n', null, 'new-ex', '50'),
    ])
    week.days[1] = { ...week.days[1], rest: false, rows: [
      boundRow('k2', 'lock2', 'l2', '80', { hasLogs: true, serverSortOrder: 0 }),
      boundRow('e', 'e-old', 'e-ex', '78', { serverSortOrder: 1 }),
    ] }

    const conflict = await reconcilePlan('p', [week]).catch((caught) => caught) as ReconcileConflict
    expect(conflict).toBeInstanceOf(ReconcileConflict)
    const day1Rows = conflict.weeks[0].days[0].rows
    expect(day1Rows.find((item) => item.id === 'n')?.serverRowId).toBe('new')
    const day2Rows = conflict.weeks[0].days[1].rows
    expect(day2Rows.find((item) => item.id === 'e')).toMatchObject({ hasLogs: true, boxes: [{ val: '70', empty: false }] })
    expect(day2Rows.find((item) => item.id === 'k2')?.conflictMessage).toBeNull()
  })

  it('PLAN_HISTORY_IMMUTABLE refreshes has_logs but preserves all local row content', async () => {
    const target = serverExercise('target', 'target', 0, '100')
    vi.mocked(plans.getPlan)
      .mockResolvedValueOnce(serverPlan([serverDay([target])], 'published'))
      .mockResolvedValueOnce(serverPlan([serverDay([{ ...target, has_logs: true }])], 'published'))
    vi.mocked(plans.batchDays).mockRejectedValueOnce(new ApiException(409, 'PLAN_HISTORY_IMMUTABLE'))
    const local = [weekWithMondayRows([boundRow('t', 'target', 'target', '105', {
      serverSortOrder: 0, exerciseId: null, name: '本地未绑定改名', ku: false,
    })])]
    const conflict = await reconcilePlan('p', local).catch((caught) => caught) as ReconcileConflict
    expect(conflict.topMessage).toBe('计划已有训练记录,日历不可改')
    expect(conflict.weeks[0].days[0].rows[0]).toMatchObject({
      hasLogs: true, exerciseId: null, name: '本地未绑定改名', boxes: [{ val: '105', empty: false }],
    })
  })
})


describe('力竭 reps round trip', () => {
  it.each(['kg', 'bodyweight', 'rpe'] as const)('saves every %s set as failed and reads it back as 力竭', async mode => {
    vi.clearAllMocks()
    vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([], 'draft'))
    mockBatchEcho()
    const weeks = [weekWithMondayRows([boundRow('failure', null, 'ex1', '100', {
      reps: '力竭', mode, boxes: [1, 2].map(() => ({ val: mode === 'rpe' ? '8' : '100', empty: false })),
    })])]
    const saved = await reconcilePlan('p', weeks)
    const body = vi.mocked(plans.batchDays).mock.calls[0][1]
    expect(body.upsert_days[0].exercises[0].sets).toEqual([1, 2].map(set_number => expect.objectContaining({
      set_number, set_type: 'failed', target_reps: 1, target_reps_max: null,
    })))
    expect(saved.weeks[0].days[0].rows[0].reps).toBe('力竭')
    const reread = mapPlanToWeeks(serverPlan(serverDaysFromBatch(body.upsert_days)), new Map([['ex1', { name: 'Squat', custom: false }]]))
    expect(reread[0].days[0].rows[0].reps).toBe('力竭')
  })
})

it('saves a pure rest switch without replacing retained IDs or opaque sets', async () => {
  const original = { ...serverDay([richerPerSetExercise()]), is_rest: false }
  const server = { ...serverPlan([original]), rest_days_enabled: true }
  vi.mocked(plans.getPlan).mockResolvedValue(server)
  vi.mocked(plans.batchDays).mockResolvedValue({ ...server, days: [{ ...original, is_rest: true }] })
  const weeks = mapPlanToWeeks(server, new Map())
  weeks[0].days[0].dayType = 'rest'
  const result = await reconcilePlan('p', weeks)
  expect(plans.batchDays).toHaveBeenCalledWith('p', { delete_day_ids: [], upsert_days: [], day_types: [{ day_id: 'day1', is_rest: true }] })
  expect(result.weeks[0].days[0].rows[0].opaqueSets).toEqual(weeks[0].days[0].rows[0].opaqueSets)
  expect(result.weeks[0].days[0].serverDayId).toBe('day1')
})

it('bounds pure type changes to at most 100 per request for a long plan', async () => {
  vi.clearAllMocks()
  const days = Array.from({ length: 120 }, (_, index) => ({ ...serverDay([], `day-${index}`), is_rest: true, week_number: Math.floor(index / 7) + 1, day_of_week: index % 7 + 1 }))
  let live = { ...serverPlan(days, 'draft'), plan_weeks: 18, rest_days_enabled: true }
  vi.mocked(plans.getPlan).mockImplementation(async () => structuredClone(live))
  vi.mocked(plans.batchDays).mockImplementation(async (_id, body) => {
    expect(body.day_types!.length).toBeLessThanOrEqual(100)
    live = { ...live, days: live.days.map(day => ({ ...day, is_rest: body.day_types?.find(change => change.day_id === day.id)?.is_rest ?? day.is_rest })) }
    return structuredClone(live)
  })
  const weeks = mapPlanToWeeks(live, new Map())
  for (const week of weeks) for (const day of week.days) if (day.serverDayId) { day.dayType = 'training'; day.rest = false }
  await reconcilePlan('p', weeks)
  expect(plans.batchDays).toHaveBeenCalledTimes(2)
  expect(live.days.every(day => !day.is_rest)).toBe(true)
})


describe('template placement through the plan save and reload paths', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(['bench', null])('preserves a concurrent target change to %s on an existing plan row', async target => {
    const baseline = serverPlan([serverDay([{ ...serverExercise('old', 'squat', 0), target: 'squat' }])])
    const weeks = mapPlanToWeeks(baseline, new Map())
    baseline.days[0].exercises[0].target = target
    vi.mocked(plans.getPlan).mockResolvedValue(baseline)
    const saved = await reconcilePlan('p', weeks)
    expect(plans.batchDays).not.toHaveBeenCalled()
    expect(saved.weeks[0].days[0].rows[0].planTarget).toBe(target ?? undefined)
  })

  it('persists an independent four-week RPE copy in W3–W6 and preserves the earlier weeks', async () => {
    const start = '2026-01-05'
    let live = { ...serverPlan(Array.from({length: 6}, (_, i) => ({
      ...serverDay([serverExercise('old-' + i, 'squat', 0)], 'day-' + i), week_number: i + 1,
    })), 'draft'), start_date: start, end_date: '2026-02-15', plan_weeks: 6 }
    const catalog = new Map()
    const source = legacyRpeExercise('source', 'bench', ['7','8'])
    source.target = 'bench'
    const content = templateContent(mapPlanToWeeks({
      ...live, plan_weeks: 4, days: Array.from({length: 4}, (_, i) => ({
        ...serverDay([source]), week_number: i + 1, day_of_week: 3,
      })),
    }, catalog), start)
    const placed = placeTemplate(content, mapPlanToWeeks(live, catalog), 3, {rowPrefix:'copy',startDate:start,catalog})
    vi.mocked(plans.getPlan).mockImplementation(async () => live)
    vi.mocked(plans.batchDays).mockImplementation(async (_, body) => {
      live = {...live, days: [
        ...live.days.filter(day => !body.delete_day_ids.includes(day.id)),
        ...serverDaysFromBatch(body.upsert_days),
      ]}
      return live
    })
    await reconcilePlan('p', placed.weeks)
    const fresh = mapPlanToWeeks(await plans.getPlan('p'), catalog)
    expect(live.days.slice(0, 2).map(day => day.id)).toEqual(['day-0','day-1'])
    content.weeks[0].days[0].exercises[0].target = 'changed'
    for (const week of fresh.slice(2)) {
      expect(week.days.filter(day => day.rows.length).map(day => day.dow)).toEqual([2])
      const copied = templateContent([week], start).weeks[0].days[0].exercises[0]
      expect(copied.target).toBe('bench')
      expect(copied.sets.map(set => set.target_rpe)).toEqual([7,8])
    }
    expect(live.source_template_id).toBeNull()
    expect(live.source).toBe('coach')
  })
})

it('058 sends numeric drops in a single batch exercise and recognizes response-only hint lines on reload', async () => {
  vi.clearAllMocks()
  mockBatchEcho()
  vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([], 'draft'))
  const lift = boundRow('sumo', null, 'sumo', '200', { reps: '3', backoffs: [
    { mode: 'kg', reps: '5', topSetDrop: true, intensity: { mode: 'rpe', value: '7', high: '' },
      boxes: ['10', '15', '20'].map(val => ({ val, empty: false })) },
  ] })
  const first = await reconcilePlan('p', [weekWithMondayRows([lift])])
  const exercises = vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0].exercises
  expect(exercises).toHaveLength(1)
  expect(exercises[0].sets.map(s => s.top_set_drop_kg)).toEqual([undefined, 10, 15, 20])
  const saved = await vi.mocked(plans.batchDays).mock.results[0].value
  for (const set of saved.days[0].exercises[0].sets.slice(1)) {
    set.coach_note = '顶组 -' + Number(set.top_set_drop_kg) + ' kg'
  }
  vi.mocked(plans.getPlan).mockResolvedValue(saved)
  expect((await reconcilePlan('p', first.weeks)).changedDays).toBe(0)
})

it('060 adopts a content match before recreating the day and rewrites its dependants', async () => {
  const base = {...serverExercise('old','sq',0), row_key:'server-key'}
  vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay([base])]))
  mockBatchEcho()
  const source = boundRow('source',null,'sq','100',{rowKey:'local'})
  const target = boundRow('target',null,'pause','',{rowKey:'mine',
    intensity:{mode:'pct',value:'92',high:''}, pctAnchor:'top_set', reference:{rowKey:'local',setNumber:1}})
  const result = await reconcilePlan('p',[weekWithMondayRows([source,target])])
  const sent = vi.mocked(plans.batchDays).mock.lastCall![1].upsert_days[0].exercises
  expect(sent).toMatchObject([{row_key:'server-key'}, {row_key:'mine',sets:[{ref_row_key:'server-key', ref_set_number:1}]}])
  expect(result.weeks[0].days[0].rows[1].reference?.rowKey).toBe('server-key')
  expect(target.reference?.rowKey).toBe('local')
  vi.mocked(plans.getPlan).mockResolvedValue(serverPlan(serverDaysFromBatch(vi.mocked(plans.batchDays).mock.lastCall![1].upsert_days)))
  expect((await reconcilePlan('p',result.weeks)).changedDays).toBe(0)
})

it('060 preserves the identity of otherwise identical lifts when their order changes', async () => {
  vi.clearAllMocks()
  const baseline = ['a','b'].map((key,i) => ({...serverExercise(key,'sumo',i), row_key:key}))
  vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([serverDay(baseline)]))
  mockBatchEcho()
  const rows = baseline.map(ex => boundRow(ex.id,ex.id,'sumo','100'))
  const hydrated = await reconcilePlan('p',[weekWithMondayRows(rows)])
  expect(hydrated.changedDays).toBe(0)
  expect(plans.batchDays).not.toHaveBeenCalled()
  const reversed = [...hydrated.weeks[0].days[0].rows].reverse()
  await reconcilePlan('p',[weekWithMondayRows(reversed)])
  expect(plans.batchDays).toHaveBeenCalledOnce()
  expect(vi.mocked(plans.batchDays).mock.lastCall![1].upsert_days[0].exercises.map(row => row.row_key)).toEqual(['b','a'])
})

it('060 saves and rereads the middle sumo set as the source of the beltless deadlift', async () => {
  vi.clearAllMocks()
  vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([]))
  mockBatchEcho()
  const relative = {intensity:{mode:'pct' as const,value:'92',high:''}, pctAnchor:'top_set' as const}
  const rows = [
    boundRow('first',null,'sumo','190',{rowKey:'one', reps:'2'}),
    boundRow('second',null,'sumo','',{...relative,rowKey:'two', reference:{rowKey:'one',setNumber:1}}),
    boundRow('last',null,'beltless','',{...relative,rowKey:'three',reps:'6',reference:{rowKey:'two',setNumber:1},
      boxes:[{val:'',empty:true},{val:'',empty:true}]}),
  ]
  await reconcilePlan('p',[weekWithMondayRows(rows)])
  const saved = await vi.mocked(plans.batchDays).mock.results[0].value
  const reread = mapPlanToWeeks(saved, new Map())
  expect(reread[0].days[0].rows[2].reference).toEqual({rowKey:'two',setNumber:1})
  vi.mocked(plans.getPlan).mockResolvedValue(saved)
  expect((await reconcilePlan('p',reread)).changedDays).toBe(0)
})

describe('138 tempo round trip', () => {
  beforeEach(() => { vi.resetAllMocks(); mockBatchEcho() })
  const tempo = [{seconds:3,phase:'控制下降'}]
  it.each([false,true])('detects only tempo changes and clears explicitly (mixed %s)', async mixed => {
    const ex = {...richerPerSetExercise(),tempo}
    const plan = serverPlan([serverDay([ex,...(mixed ? [serverExercise('lock','other',1,'100',true)] : [])])])
    vi.mocked(plans.getPlan).mockResolvedValue(plan)
    vi.mocked(plans.createExercise).mockResolvedValue(ex)
    const weeks = mapPlanToWeeks(plan,new Map())
    const first = weeks[0].days[0].rows[0]
    expect(first.tempo).toEqual(tempo)
    expect((await reconcilePlan('p',weeks)).changedDays).toBe(0)
    for (const edit of [[{seconds:3,phase:'下降'}],undefined]) {
      first.tempo = edit
      expect((await reconcilePlan('p',weeks)).changedDays).toBe(1)
      if (mixed) expect(vi.mocked(plans.createExercise).mock.lastCall?.[1].tempo).toEqual(edit ?? null)
      else {
        const body = vi.mocked(plans.batchDays).mock.lastCall![1].upsert_days[0].exercises[0]
        expect(body.tempo).toEqual(edit ?? null)
        expect(body.sets.map(s => s.target_reps)).toEqual([5,4,3])
      }
    }
  })
  it('leaves pre-097 published history intact and sends null for invalid input on an edited row', async () => {
    const plan = serverPlan([serverDay([serverExercise('pe','e',0),serverExercise('lock','other',1,'100',true)])])
    vi.mocked(plans.getPlan).mockResolvedValue(plan)
    const weeks = mapPlanToWeeks(plan,new Map())
    expect((await reconcilePlan('p',weeks)).changedDays).toBe(0)
    expect(plans.deleteExercise).not.toHaveBeenCalled()
    const first = weeks[0].days[0].rows[0]
    first.tempoRaw = 'bad'
    first.note = 'edit'
    vi.mocked(plans.createExercise).mockResolvedValue(serverExercise('new','e',0))
    await reconcilePlan('p',weeks)
    expect(plans.createExercise).toHaveBeenCalledWith('day1',expect.objectContaining({tempo:null,notes:'edit'}))
  })
})

describe('139 训练日热身', () => {
  beforeEach(() => vi.clearAllMocks())
  const overrides = { added: ['m'], removed: [], order: ['m','g'] }
  const day = { ...serverDay([serverExercise('pe', 'ex', 0)]), warmup_overrides: overrides, warmup_frozen: false }
  const base = serverPlan([day])
  it.each([true,false])('139 未碰热身时保留另一页面新写的调整，处方改动 %s', async edited => {
    const weeks = mapPlanToWeeks(serverPlan([{...day,warmup_overrides:null}]), new Map())
    if (edited) weeks[0].days[0].rows[0].note = 'revised'
    vi.mocked(plans.getPlan).mockResolvedValue(base)
    vi.mocked(plans.batchDays).mockResolvedValue(base)
    const result = await reconcilePlan('p', weeks)
    expect(plans.batchDays).toHaveBeenCalledTimes(Number(edited))
    if (edited) expect(vi.mocked(plans.batchDays).mock.calls[0][1].upsert_days[0]).not.toHaveProperty('warmup_overrides')
    expect(result.weeks[0].days[0].warmupOverrides).toEqual(overrides)
  })
  it('只改热身只发 day_warmups，显式清空，保留动作和日 ID', async () => {
    const weeks = mapPlanToWeeks(base, new Map())
    weeks[0].days[0].warmupOverrides = null
    vi.mocked(plans.getPlan).mockResolvedValue(base)
    vi.mocked(plans.batchDays).mockResolvedValue(serverPlan([{...day,warmup_overrides:null}]))
    const result = await reconcilePlan('p', weeks, undefined, {published:true})
    expect(plans.batchDays).toHaveBeenCalledWith('p', {
      delete_day_ids: [], upsert_days: [], day_warmups: [{day_id:'day1', warmup_overrides:null}],
    })
    expect(result.changedDays).toBe(1)
    expect(result.weeks[0].days[0]).toMatchObject({serverDayId:'day1', rows:[{serverRowId:'pe'}]})
  })
})

it('139 同改处方走 upsert_days，重建与新增日都带调整，旧后端省略', async () => {
  vi.clearAllMocks()
  const day = { ...serverDay([serverExercise('pe', 'ex', 0)]), warmup_overrides: null }
  const server = {...serverPlan([day]), warmup_contents:{}}
  const weeks = mapPlanToWeeks(server, new Map())
  const overrides = { added: ['m'], removed: [], order: null }
  const monday = weeks[0].days[0]
  monday.warmupOverrides = overrides
  monday.rows[0].note = 'edited'
  weeks[0].days[1] = {...monday, dow:1, rows:[boundRow('new',null,'ex')]}
  vi.mocked(plans.getPlan).mockResolvedValueOnce(server).mockResolvedValueOnce(serverPlan([]))
  mockBatchEcho()
  await reconcilePlan('p', weeks)
  const first = vi.mocked(plans.batchDays).mock.calls[0][1]
  expect(first.day_warmups).toBeUndefined()
  expect(first.upsert_days.map(d => d.warmup_overrides)).toEqual([overrides,overrides])
  await reconcilePlan('p', weeks)
  expect(vi.mocked(plans.batchDays).mock.calls[1][1].upsert_days[0]).not.toHaveProperty('warmup_overrides')
})

it('139 学员保存前先练了，接受定格回包，不写调整', async () => {
  vi.clearAllMocks()
  const day = { ...serverDay([serverExercise('pe', 'ex', 0)]), warmup_overrides: null }
  const weeks = mapPlanToWeeks(serverPlan([day]), new Map())
  weeks[0].days[0].warmupOverrides = { added:['m'], removed:[], order:null }
  vi.mocked(plans.getPlan).mockResolvedValue(serverPlan([{...day,warmup_frozen:true}]))
  const result = await reconcilePlan('p', weeks)
  expect(plans.batchDays).not.toHaveBeenCalled()
  expect(result.weeks[0].days[0]).toMatchObject({ warmupFrozen:{ names:[], done:false }, warmupOverrides:null })
})
