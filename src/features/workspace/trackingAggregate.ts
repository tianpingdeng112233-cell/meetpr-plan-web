import type { TopSet, TrackingDaily, TrackingDay } from '../../api/types'
import { DAY_MS, normalizeRange, utcDate, type TrackingRange } from './trackingRanges'

const WEEK_MS = 7 * DAY_MS

function weekStartMs(date: string): number {
  const ms = Date.parse(date)
  return ms - (new Date(ms).getUTCDay() + 6) % 7 * DAY_MS
}

type WeeklyTop = TopSet & { backfilled: boolean }

function chooseTop(current: WeeklyTop | null, day: TrackingDay): WeeklyTop | null {
  const candidate = day.top_real ?? day.top_backfilled
  if (!candidate) return current
  const backfilled = !day.top_real
  if (!current || (current.backfilled && !backfilled)
    || (current.backfilled === backfilled && Number(candidate.weight_kg) > Number(current.weight_kg))) {
    return { ...candidate, backfilled }
  }
  return current
}

function aggregateLift(days: TrackingDay[], range: TrackingRange) {
  const first = weekStartMs(range.start)
  const length = 1 + (weekStartMs(range.end) - first) / WEEK_MS
  const weeks = Array.from({ length }, (_, slot) => ({
    date: utcDate(first + slot * WEEK_MS), real: 0, backfilled: 0,
    sum: 0, count: 0, top: null as WeeklyTop | null,
  }))
  const intensity = [0, 0, 0, 0]
  const reps = Array<number>(8).fill(0)
  const e1rm = []
  for (const day of days) {
    if (day.date < range.start) continue
    if (day.date > range.end) break
    const slot = (weekStartMs(day.date) - first) / WEEK_MS
    const week = weeks[slot]
    week.real += Number(day.volume_real_kg)
    week.backfilled += Number(day.volume_backfilled_kg)
    week.sum += Number(day.rpe_sum_real)
    week.count += day.rpe_count_real
    week.top = chooseTop(week.top, day)
    const buckets = day.intensity_buckets
    intensity[0] += buckets.lt70
    intensity[1] += buckets.b70_80
    intensity[2] += buckets.b80_90
    intensity[3] += buckets.gte90
    day.rep_buckets.forEach((count, index) => { reps[index] += count })
    if (day.e1rm) e1rm.push({ date: day.date, slot, value: Number(day.e1rm.value), backfilled: day.e1rm.backfilled })
  }
  return {
    e1rm, intensity, reps,
    volume: weeks.reduce((sum, week) => sum + week.real + week.backfilled, 0),
    weeks: weeks.map(({ sum, ...week }) => ({ ...week, avgRpe: week.count ? sum / week.count : null })),
  }
}

export function trackingAggregate(daily: TrackingDaily, input: TrackingRange, today: string) {
  const range = normalizeRange(input, today)
  // Clip only the effective range. A different student may have a longer history.
  const earliest = Object.values(daily).map(days => days[0]?.date).filter(Boolean).sort()[0]
  if (earliest && earliest <= today && range.start < earliest) {
    range.start = earliest
    if (range.end < earliest) range.end = earliest
  }
  const squat = aggregateLift(daily.squat, range)
  const bench = aggregateLift(daily.bench, range)
  const deadlift = aggregateLift(daily.deadlift, range)
  return { range, earliest, squat, bench, deadlift, totalVolume: squat.volume + bench.volume + deadlift.volume }
}

export type TrackingSummary = ReturnType<typeof trackingAggregate>
