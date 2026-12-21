import type { ExerciseStatsOverview, TrackingDay } from '../../api/types'
import { localDate } from './serviceTerm'

/** Local illustrative history for the read-only preview, including a mixed week. */
export function sampleTracking(today = new Date()): ExerciseStatsOverview {
  const dates = Array.from({ length: 7 }, (_, week) => localDate(new Date(today.getFullYear(), today.getMonth(),
    today.getDate() - (today.getDay() + 6) % 7 + (week - 6) * 7)))
  function series(base: number, lifts: number[]): TrackingDay[] {
    return dates.map((date, i) => {
      const backfilled = i < 4
      const volume = base * [1, 1.03, .74, 1.05, 1.02, 1.06, .96][i]
      const back = backfilled ? volume : i === 4 ? volume / 3 : 0
      const intensity = [78, 80, 75, 80, 82, 83, 85][i]
      const top = { weight_kg: String(Math.round(lifts[i] * intensity / 250) * 2.5), reps: 4, intensity: String(intensity) }
      return {
        date, e1rm: { value: String(lifts[i]), backfilled },
        volume_real_kg: String(volume - back), volume_backfilled_kg: String(back),
        rpe_sum_real: String(backfilled ? 0 : [0, 0, 0, 0, 75, 78, 80][i]), rpe_count_real: backfilled ? 0 : 10,
        top_real: backfilled ? null : top, top_backfilled: back ? top : null,
        intensity_buckets: { lt70: 2, b70_80: 10, b80_90: 6, gte90: 0 },
        rep_buckets: [0, 0, 3, 5, 6, 0, 0, 4],
      }
    })
  }
  return {
    exercises: [], one_rm: { squat: null, bench: null, deadlift: null }, last_trained_at: dates[6],
    recent_4w: { trained_days: 14, total_planned_days: 16, completion_rate: .875 },
    tracking_daily: {
      squat: series(9600, [178, 174, 180, 170, 178, 181, 180]),
      bench: series(5900, [120, 116, 123, 118, 125, 128, 127.5]),
      deadlift: series(6500, [222, 223, 222, 215, 225, 228, 229]),
    },
  }
}
