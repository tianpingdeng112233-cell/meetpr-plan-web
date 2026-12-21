import { expect, it } from 'vitest'
import type { TrackingDay } from '../../api/types'
import { trackingAggregate } from './trackingAggregate'

function day(date: string, backfilled = false, weight = '100'): TrackingDay {
  const top = { weight_kg: weight, reps: 3, intensity: '80' }
  return {
    date, e1rm: null, top_real: backfilled ? null : top, top_backfilled: backfilled ? top : null,
    volume_real_kg: backfilled ? '0' : '4000', volume_backfilled_kg: backfilled ? '2000' : '0',
    rpe_sum_real: backfilled ? '0' : '31', rpe_count_real: backfilled ? 0 : 4,
    intensity_buckets: { lt70: 1, b70_80: 2, b80_90: 1, gte90: 0 },
    rep_buckets: [1, 0, 1, 0, 0, 0, 0, 2],
  }
}

const today = '2026-12-21'
const range = { start: '2026-12-14', end: today }

it('057 #2 stacks weekly volume and prefers the heaviest real top set', () => {
  const squat = [day('2026-12-14', true, '200'), day('2026-12-15', false, '99'), day('2026-12-16')]
  const result = trackingAggregate({ squat, bench: [], deadlift: [] }, range, today)
  expect(result.squat.weeks[0]).toMatchObject({
    real: 8000, backfilled: 2000, avgRpe: 7.75, count: 8,
    top: { weight_kg: '100', backfilled: false },
  })
})

it('057 #9 resets cleared dates, swaps reversed bounds and clamps future dates', () => {
  const bounds = (start: string, end: string) =>
    trackingAggregate({ squat: [], bench: [], deadlift: [] }, { start, end }, today).range
  expect(bounds('', '')).toEqual({ start: '2026-11-22', end: today })
  expect(bounds(today, '2026-12-14')).toEqual(range)
  expect(bounds('2026-12-14', '2027-01-01')).toEqual(range)
})

it('057 #4 counts both kinds in distribution buckets and volume share', () => {
  const squat = [day('2026-12-13'), day('2026-12-14'), day('2026-12-15', true)]
  const result = trackingAggregate({ squat, bench: [day(today, true)], deadlift: [] }, range, today)
  expect(result.squat.intensity).toEqual([2, 4, 2, 0])
  expect(result.squat.reps).toEqual([2, 0, 2, 0, 0, 0, 0, 4])
  expect(result.squat.volume).toBe(6000)
  expect(result.totalVolume).toBe(8000)
})

it('057 #10 clips Sunday and Tuesday, keeps empty weeks and weights RPE by set count', () => {
  const squat = [day('2026-11-28'), day('2026-11-29', true),
    day('2026-12-14'), { ...day('2026-12-15'), rpe_sum_real: '9', rpe_count_real: 1 }, day('2026-12-16')]
  const { weeks } = trackingAggregate({ squat, bench: [], deadlift: [] }, { start: '2026-11-29', end: '2026-12-15' }, today).squat
  expect(weeks).toMatchObject([
    { date: '2026-11-23', real: 0, backfilled: 2000, top: { backfilled: true } },
    { date: '2026-11-30', real: 0, avgRpe: null },
    { date: '2026-12-07', real: 0, avgRpe: null },
    { date: '2026-12-14', real: 8000, avgRpe: 8 },
  ])
})
