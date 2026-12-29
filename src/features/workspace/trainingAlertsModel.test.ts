import { expect, it } from 'vitest'
import type { OverviewAlerts, TrainingAlert } from '../../api/overviewAlerts'
import { deriveTrainingAlerts, pendingAlertKeys } from './trainingAlertsModel'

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

it('groups active students by type, puts newer alerts first', () => {
  const cards = deriveTrainingAlerts(data, active, today)
  expect(cards.map(c => c.title)).toEqual(['计划还剩 3 天', '有 1 组没完成', 'RPE 超了 2 组', '有 1 组没完成'])
  const card = cards.find(c => c.kind === 'rpe_over')
  expect(card?.kind === 'rpe_over' && card.items[0].date).toBe('2026-12-08')
  expect(cards.map(c => c.alertKey)).toEqual([
    'ending:p:3', 'set:a:incomplete:2026-12-08:row:2', 'set:a:rpe_over:2026-12-08:row:2', 'set:b:incomplete:2026-12-08:row:2',
  ])
})

it('changes identity for another set on the same day and for a newer day', () => {
  const key = (items: TrainingAlert[]) => deriveTrainingAlerts({ ...data, plan_ending: [], training: [group('a', items)] }, active, today)[0].alertKey
  expect(key([rpe])).toBe('set:a:rpe_over:2026-12-08:row:2')
  expect(key([rpe, { ...rpe, set_index: 3 }])).toBe('set:a:rpe_over:2026-12-08:row:3')
  expect(key([{ ...rpe, date: today, plan_exercise_id: 'next' }, rpe])).toBe('set:a:rpe_over:2026-12-10:next:2')
})

it('offers only unshown, undismissed cards for banners, in display order', () => {
  const cards = deriveTrainingAlerts(data, active, today)
  expect(pendingAlertKeys(cards, [
    { key: 'ending:p:3', shown_at: null, dismissed_at: today },
    { key: 'set:a:rpe_over:2026-12-08:row:2', shown_at: today, dismissed_at: null },
    { key: 'set:b:incomplete:2026-12-08:row:2', shown_at: null, dismissed_at: null },
  ])).toEqual(['set:a:incomplete:2026-12-08:row:2', 'set:b:incomplete:2026-12-08:row:2'])
})

it.each([
  [3, '计划还剩 3 天', 'p:3'], [1, '计划还剩 1 天', 'p:3'],
  [0, '计划今天结束', 'p:0'], [-2, '计划已结束 2 天', 'p:0'],
] as const)('uses the countdown node and title at %i days', (left, title, key) => {
  const cards = deriveTrainingAlerts({ ...data, training: [], plan_ending: [ending(left)] }, active, today)
  expect(cards[0]).toMatchObject({ title, dismissKey: key, alertKey: 'ending:' + key })
})

it('orders a backdated log by the latest event time supplied for that student', () => {
  const cards = deriveTrainingAlerts({ ...data, plan_ending: [], training: [
    { ...group('a', [{ ...rpe, date: '2026-12-05' }]), latest_at: '2026-12-10T10:00:00Z' },
    { ...group('b', [failed]), latest_at: '2026-12-09T09:00:00Z' },
  ] }, active, today)
  expect(cards.map(c => [c.studentId, c.at])).toEqual([['a', '2026-12-10T10:00:00Z'], ['b', '2026-12-09T09:00:00Z']])
})

it('interleaves each active athlete’s training 1RM update by creation time, even for a past meet', () => {
  const update = { id: 'u1', student_id: 'a', lift: 'squat', from_kg: '152.50', to_kg: '155.00',
    source: 'meet', source_date: '2026-12-01', created_at: '2026-12-09T16:00:00Z' } as const
  const cards = deriveTrainingAlerts({ ...data, one_rm_updates: [
    update, { ...update, id: 'u2', source: 'training', created_at: '2026-12-10T18:00:00Z' },
    { ...update, id: 'u3', student_id: 'ended' },
  ] }, active, today)
  expect(cards.map(card => card.alertKey)).toEqual(['onerm:u2', 'ending:p:3', 'onerm:u1',
    'set:a:incomplete:2026-12-08:row:2', 'set:a:rpe_over:2026-12-08:row:2', 'set:b:incomplete:2026-12-08:row:2'])
  expect(cards[2]).toMatchObject({ kind: 'one_rm', title: '训练 1RM 更新', studentId: 'a', update })
  expect(deriveTrainingAlerts(data, active, today)).toEqual(deriveTrainingAlerts({ ...data, one_rm_updates: [] }, active, today))
})
