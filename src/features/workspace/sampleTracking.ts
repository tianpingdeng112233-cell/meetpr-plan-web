import type { ExerciseStatsOverview, LiftFamily } from '../../api/types'
import { localDate } from './serviceTerm'

/** Seven local calendar weeks of illustrative data for the read-only tracking charts. */
export function sampleTracking(today = new Date()): ExerciseStatsOverview {
  const dates = Array.from({ length: 7 }, (_, week) => localDate(new Date(today.getFullYear(), today.getMonth(),
    today.getDate() - (today.getDay() + 6) % 7 + (week - 6) * 7)))
  const lifts = {
    squat: [178, 174, 180, 170, 178, 181, 180],
    bench: [120, 116, 123, 118, 125, 128, 127.5],
    deadlift: [222, 223, 222, 215, 225, 228, 229],
  }
  const series = (family: LiftFamily) => ({
    trend: 'up' as const, points: dates.map((date, i) => ({ date, value: String(lifts[family][i]) })),
  })
  const weekly = (base: number) => dates.map((week_start, i) => ({
    week_start, volume_kg: String(base * [1, 1.03, .74, 1.05, 1.02, 1.06, .96][i]),
    avg_rpe: String([7.4, 7.6, 7.2, 7.7, 7.5, 7.8, 8][i]), top_set_intensity: String([78, 80, 75, 80, 82, 83, 85][i]),
  }))
  const intensity = { lt70: 6, b70_80: 22, b80_90: 14, gte90: 2 }
  const reps = [{ reps: 3, count: 8 }, { reps: 4, count: 12 }, { reps: 5, count: 16 }, { reps: 8, count: 8 }]
  return {
    exercises: [], one_rm: { squat: null, bench: null, deadlift: null }, last_trained_at: dates[6],
    recent_4w: { trained_days: 14, total_planned_days: 16, completion_rate: .875 },
    e1rm_series: { squat: series('squat'), bench: series('bench'), deadlift: series('deadlift') },
    weekly_family_metrics: { squat: weekly(9600), bench: weekly(5900), deadlift: weekly(6500) },
    intensity_distribution: { squat: intensity, bench: intensity, deadlift: intensity },
    rep_distribution: { squat: reps, bench: reps, deadlift: reps },
  }
}
