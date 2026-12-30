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
  expect(card && 'items' in card && card.items[0].date).toBe('2026-12-08')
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

it('070 W1/W2 keeps one card per pending request, including two from the same student', () => {
  const request = { request_id: 'req', message_id: null, student_id: 'a', plan_id: 'p', plan_day_id: 'day',
    week_number: 3, day_number: 2, date: '2026-12-23', reason: '出差', requested_at: '2026-12-23T12:00:00Z',
    first_exercise_id: 'bench', exercise_count: 3 }
  const previous = deriveTrainingAlerts(data, active, today)
  expect(previous.some(c => c.kind === 'skip')).toBe(false)
  const cards = deriveTrainingAlerts({ ...data, skip_requests: [request,
    { ...request, request_id: 'new', plan_day_id: 'other', requested_at: '2026-12-24T12:00:00Z' },
  ] }, active, today, previous)
  expect(cards.slice(0, 2)).toMatchObject([
    { kind: 'skip', alertKey: 'skip:new', title: '申请跳过一天' },
    { kind: 'skip', alertKey: 'skip:req', request },
  ])
  expect(cards.slice(2)).toEqual(previous)
})

it('071 mixes suggestions for active students by time and uses the original decimal in shown keys', () => {
  const suggestion = { student_id: 'a', lift: 'squat', current_kg: '125.00', kg: '130.00', source: 'training',
    source_id: 'log', source_date: today, at: '2026-12-10T12:00:00Z', seen_through: '2026-12-10T12:30:00Z' } as const
  expect(deriveTrainingAlerts(data, active, today).some(c => c.kind === 'one_rm')).toBe(false)
  const cards = deriveTrainingAlerts({ ...data, training: [], one_rm_suggestions: [suggestion,
    { ...suggestion, student_id: 'ended' },
    { ...suggestion, lift: 'bench', source: 'meet', source_id: 'cup', at: '2026-12-09T12:00:00Z' },
  ] }, active, today)
  expect(cards).toMatchObject([
    { kind: 'one_rm', title: '训练 1RM 可更新', alertKey: 'onerm:a:squat:log:130.00', suggestion },
    { kind: 'plan_ending' },
    { kind: 'one_rm', alertKey: 'onerm:a:bench:cup:130.00' },
  ])
})
