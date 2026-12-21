import { describe, expect, it } from 'vitest'
import {
  absoluteDayIndex,
  marqueeSelection, selectBrick,
  movePlanCell,
  applyPlanDayPlacements,
  planDayFromAbsoluteIndex,
  planDayKey,
  planDaysInRange,
  placePlanDayOffsets,
  resolvePlanCell,
} from './selectionModel'
import type { DayCol, ExerciseRow, Week } from './types'

function row(id: string, name: string): ExerciseRow {
  return {
    id,
    serverRowId: null,
    serverSortOrder: null,
    hasLogs: false,
    conflictMessage: null,
    exerciseId: id,
    name,
    ku: true,
    custom: false,
    isMain: true,

    aux: false,
    reps: '3',
    mode: 'kg',
    boxes: [{ val: '150', empty: false }],
    note: '',
  }
}

function week31(): Week {
  const rowsByDay = [[row('a1', '深蹲'), row('a2', '卧推')], [], [row('b1', '硬拉')]]
  const days: DayCol[] = Array.from({ length: 7 }, (_, dow) => ({
    dow,
    dowLabel: `周${dow + 1}`,
    dateLabel: `7/${27 + dow}`,
    rest: rowsByDay[dow] == null,
    rows: rowsByDay[dow] ?? [],
  }))
  return { num: 31, num2: '31', range: '7/27–8/2', isCurrent: true, vol: '', days }
}

describe('plan cell selection model', () => {
  it('moves by row within the same day and preserves the original cell at either boundary', () => {
    const week = week31()
    week.days[0].rows[1].name = ''
    const first = { weekNumber: 31, dow: 0, rowId: 'a1', field: 'sets' } as const
    const blank = { weekNumber: 31, dow: 0, rowId: 'a2', field: 'name' } as const
    const last = { weekNumber: 31, dow: 2, rowId: 'b1', field: 'weight', setIndex: 0 } as const
    expect(movePlanCell([week], first, 'nextRow')).toEqual(blank)
    expect(movePlanCell([week], blank, 'nextRow')).toEqual(blank)
    expect(movePlanCell([week], last, 'previousRow')).toEqual(last)
    expect(movePlanCell([week], blank, 'previousRow')).toEqual(first)
    expect(movePlanCell([week], last, 'nextRow')).toEqual(last)
    expect(movePlanCell([week], null, 'nextRow')).toBeNull()
  })

  it('keeps cell references positional while labels use continuous training-day ordinals', () => {
    const weeks = [week31()]
    expect(resolvePlanCell(weeks, {
      weekNumber: 31, dow: 0, rowId: 'a1', field: 'name',
    })?.reference).toBe('A1 · W31')
    expect(resolvePlanCell(weeks, {
      weekNumber: 31, dow: 2, rowId: 'b1', field: 'weight', setIndex: 0,
    })).toMatchObject({
      reference: 'C3 · W31',
      label: 'D2 · 周3 · 固定重量 · 硬拉',
      value: '150 kg',
    })
  })

  it('returns null for deleted rows and out-of-range set cells', () => {
    const weeks = [week31()]
    expect(resolvePlanCell(weeks, {
      weekNumber: 31, dow: 0, rowId: 'missing', field: 'name',
    })).toBeNull()
    expect(resolvePlanCell(weeks, {
      weekNumber: 31, dow: 0, rowId: 'a1', field: 'weight', setIndex: 4,
    })).toBeNull()
  })

  it('reports BW for bodyweight intensity cells backed by empty boxes', () => {
    const weeks = [week31()]
    const bodyweight = weeks[0].days[0].rows[0]
    bodyweight.mode = 'bodyweight'
    bodyweight.boxes = [{ val: '', empty: true }]

    expect(resolvePlanCell(weeks, {
      weekNumber: 31, dow: 0, rowId: 'a1', field: 'intensity', setIndex: 0,
    })?.value).toBe('BW')
  })
})

describe('plan day absolute order', () => {
  it('extends a four-week plan to five weeks for three weeks pasted at W3', () => {
    const weeks = Array.from({ length: 4 }, (_, i) => ({ ...week31(), num: i + 1 }))
    const result = placePlanDayOffsets([{ offset: 0 }, { offset: 7 }, { offset: 20 }], { wnum: 3, dow: 0 }, weeks)
    expect(result).toEqual({
      requiredWeeks: 5,
      inRange: [
        { source: { offset: 0 }, target: { wnum: 3, dow: 0 } },
        { source: { offset: 7 }, target: { wnum: 4, dow: 0 } },
        { source: { offset: 20 }, target: { wnum: 5, dow: 6 } },
      ],
      skipped: 0,
    })
  })
  it('uses Monday as zero and crosses week boundaries without a gap', () => {
    expect(absoluteDayIndex({ wnum: 1, dow: 0 })).toBe(0)
    expect(absoluteDayIndex({ wnum: 1, dow: 6 })).toBe(6)
    expect(absoluteDayIndex({ wnum: 2, dow: 0 })).toBe(7)
    expect(planDayFromAbsoluteIndex(9)).toEqual({ wnum: 2, dow: 2 })
  })

  it('caps extension at 52 weeks and skips only targets beyond the cap', () => {
    const weeks = Array.from({ length: 51 }, (_, i) => ({ ...week31(), num: i + 1 }))
    expect(placePlanDayOffsets([{ offset: 0 }, { offset: 7 }, { offset: 8 }], { wnum: 51, dow: 6 }, weeks))
      .toEqual({ requiredWeeks: 52, skipped: 1, inRange: [
        { source: { offset: 0 }, target: { wnum: 51, dow: 6 } },
        { source: { offset: 7 }, target: { wnum: 52, dow: 6 } },
      ] })
    expect(placePlanDayOffsets([], { wnum: 1, dow: 0 }, weeks))
      .toEqual({ requiredWeeks: 51, skipped: 0, inRange: [] })
  })

  it('keeps a negative absolute index outside W1 instead of wrapping into it', () => {
    expect(planDayFromAbsoluteIndex(-1)).toEqual({ wnum: 0, dow: 6 })
    expect(planDayKey(planDayFromAbsoluteIndex(-8))).toBe('-1:6')
  })

  it('skips negative targets and preserves state when every placement is out of range', () => {
    const plan = week31()
    plan.num = 1
    plan.num2 = '01'

    expect(placePlanDayOffsets([{ offset: -1 }, { offset: 0 }], { wnum: 1, dow: 0 }, [plan]))
      .toMatchObject({
        inRange: [{ source: { offset: 0 }, target: { wnum: 1, dow: 0 } }],
        skipped: 1,
      })
    const allOut = placePlanDayOffsets([{ offset: -8 }, { offset: -1 }], { wnum: 1, dow: 0 }, [plan])
    expect(allOut).toEqual({ requiredWeeks: 1, inRange: [], skipped: 2 })
    const weeks = [plan]
    expect(applyPlanDayPlacements(weeks, allOut.inRange, () => {
      throw new Error('an out-of-range placement must not update a day')
    })).toBe(weeks)
  })

  it('returns an inclusive Shift range across weeks in absolute order', () => {
    const first = week31()
    first.num = 1
    first.num2 = '01'
    const second = week31()
    second.num = 2
    second.num2 = '02'

    expect(planDaysInRange([first, second], { wnum: 1, dow: 5 }, { wnum: 2, dow: 1 })
      .map(planDayKey)).toEqual(['1:5', '1:6', '2:0', '2:1'])
  })
})

it('selects partial bricks, empty days and complete days independently, adding to the original selection', () => {
  const rect = (top: number, bottom: number) => ({ left: 10, right: 120, top, bottom })
  const cells = [
    { wnum: 1, dow: 0, rect: rect(0, 60), bricks: [{ id: 'a', rect: rect(10, 25) }, { id: 'b', rect: rect(30, 50) }] },
    { wnum: 1, dow: 1, rect: rect(70, 110), bricks: [] },
    { wnum: 2, dow: 0, rect: rect(120, 180), bricks: [{ id: 'c', rect: rect(130, 145) }] },
  ]
  const hit = marqueeSelection(rect(49, 135), cells)
  expect(hit).toEqual([{ wnum: 1, dow: 0, rowIds: ['b'] }, { wnum: 1, dow: 1 }, { wnum: 2, dow: 0 }])
  expect(marqueeSelection(rect(5, 20), cells, hit)).toEqual([{ wnum: 1, dow: 0 }, ...hit.slice(1)])
  const added = selectBrick(hit, { wnum: 3, dow: 0 }, ['d'], 'd', false)
  expect(selectBrick(added, cells[0], ['a', 'b'], 'b', true)).toEqual([...hit.slice(1), { wnum: 3, dow: 0, rowIds: ['d'] }])
  expect(selectBrick([{ wnum: 1, dow: 0 }], cells[0], ['a', 'b'], 'a', true)).toEqual([hit[0]])
})

it('resolves both endpoints for the selected set', () => {
  const week = week31()
  const row = week.days[0].rows[0]
  row.intensity = { mode: 'rpe_range', value: '7', high: '8', perSet: [{ value: '7', high: '8' }, { value: '8', high: '9' }] }
  row.weightRange = { value: '180', high: '185', perSet: [{ value: '180', high: '185' }, { value: '190', high: '195' }] }
  const cell = { weekNumber: 31, dow: 0, rowId: 'a1', setIndex: 1 }
  expect(resolvePlanCell([week], { ...cell, field: 'intensity' })?.value).toBe('RPE 8–9')
  expect(resolvePlanCell([week], { ...cell, field: 'weight' })?.value).toBe('190–195 kg')
})
