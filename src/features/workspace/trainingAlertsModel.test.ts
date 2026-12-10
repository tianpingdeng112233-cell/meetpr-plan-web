import { expect, it } from 'vitest'
import type { OverviewAlerts, TrainingAlert } from '../../api/overviewAlerts'
import { deriveTrainingAlerts, visibleTrainingAlerts } from './trainingAlertsModel'

const row = { date: '2026-12-08', plan_day_id: 'day', plan_exercise_id: 'row', exercise_id: 'squat', set_index: 2 }
const rpe = { ...row, type: 'rpe_over', target_rpe: '8', actual_rpe: '9.5' } as const
const failed = { ...row, type: 'incomplete', reason: 'failed' } as const
const today = '2026-12-10'
const group = (student_id: string, items: TrainingAlert[]) => ({ student_id, latest_at: '2026-12-08T12:00:00Z', items })
const ending = (days_left: number) => ({ student_id: 'a', plan_id: 'p', plan_name: 'Winter', end_date: '2026-12-13', days_left })
const data: OverviewAlerts = { generated_at: '', training: [
  group('a', [failed, { ...rpe, date: '2026-12-07' }, rpe, { ...failed, reason: 'missing' }]),
  group('b', [failed]), group('ended', [rpe]),
], plan_ending: [ending(3)] }
const active = new Set(['a', 'b'])

it('groups active students by type, puts newer alerts first and folds the fourth card', () => {
  const cards = deriveTrainingAlerts(data, active, today)
  expect(cards.map(c => c.title)).toEqual(['计划还剩 3 天', '有 1 组没完成', 'RPE 超了 2 组', '有 1 组没完成'])
  const card = cards.find(c => c.kind === 'rpe_over')
  expect(card?.kind !== 'plan_ending' && card?.items[0].date).toBe('2026-12-08')
  const collapsed = visibleTrainingAlerts(cards, new Set(), false)
  expect(collapsed.cards).toEqual(cards.slice(0, 3))
  expect(collapsed.remaining).toBe(1)
  expect(visibleTrainingAlerts(cards, new Set(), true).cards).toEqual(cards)
})

it.each([
  [3, '计划还剩 3 天', 'p:3'], [1, '计划还剩 1 天', 'p:3'],
  [0, '计划今天结束', 'p:0'], [-2, '计划已结束 2 天', 'p:0'],
] as const)('uses the countdown node and title at %i days', (left, title, key) => {
  const cards = deriveTrainingAlerts({ ...data, training: [], plan_ending: [ending(left)] }, active, today)
  expect(cards[0]).toMatchObject({ title, dismissKey: key })
  expect(visibleTrainingAlerts(cards, new Set([key]), false).cards).toEqual([])
  expect(visibleTrainingAlerts(cards, new Set([key === 'p:3' ? 'p:0' : 'p:3']), false).cards).toEqual(cards)
})

it('orders a backdated log by the latest event time supplied for that student', () => {
  const cards = deriveTrainingAlerts({ ...data, plan_ending: [], training: [
    { ...group('a', [{ ...rpe, date: '2026-12-05' }]), latest_at: '2026-12-10T10:00:00Z' },
    { ...group('b', [failed]), latest_at: '2026-12-09T09:00:00Z' },
  ] }, active, today)
  expect(cards.map(c => [c.studentId, c.at])).toEqual([['a', '2026-12-10T10:00:00Z'], ['b', '2026-12-09T09:00:00Z']])
})
