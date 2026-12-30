import { expect, it } from 'vitest'
import { draftToOpen, priority, weeklySummary, weekCells } from './overviewWallModel'
import type { PlanWithChildren } from '../../api/types'
const today = '2026-12-11'
it.each([
  [undefined, null, 'missing'],
  [[], null, 'new'],
  [['2026-12-04'], null, 'gap'],
  [['2026-12-11'], null, 'gap'],
  [['2026-12-18'], null, 'gap'],
  [['2026-12-19'], '2026-12-10', 'service'],
  [['2026-12-19'], today, 'service'],
  [['2026-12-19'], '2026-12-18', 'service'],
  [['2026-12-19'], null, 'missing'],
  [['2026-12-19'], '2026-12-19', 'normal'],
] as const)('classifies %j with service %s', (dates, term, kind) => {
  expect(
    priority(
      dates?.map((end_date) => ({ status: 'published', end_date })),
      term,
      today,
    ).kind,
  ).toBe(kind)
})
it('places shifted training on its effective calendar date', () => {
  const plan = {
    start_date: '2026-12-07',
    days: [{ week_number: 1, day_of_week: 1, shifted_to_date: today }],
  } as PlanWithChildren
  expect(weekCells(plan, today).map((c) => c.state)).toEqual([
    'rest',
    'rest',
    'rest',
    'rest',
    'due',
    'rest',
    'rest',
  ])
})

it.each(['approved', 'pending', 'declined'] as const)('070 counts past, due and future days with skip status %s', status => {
  const plan = {
    start_date: '2026-12-07',
    days: [
      { day_of_week: 1, week_number: 1, completed_at: '2026-12-07' },
      ...[3, 5, 6].map(day_of_week => ({ day_of_week, week_number: 1, skip: { status } })),
    ],
  } as PlanWithChildren
  const states = weekCells(plan, today).map(c => c.state)
  if (status === 'approved') {
    expect(states).toEqual(['done', 'rest', 'rest', 'rest', 'rest', 'rest', 'rest'])
    expect(weeklySummary(states)).toEqual({ group: 'onTrack', done: 1, total: 1 })
  } else {
    expect(states).toEqual(['done', 'rest', 'miss', 'rest', 'due', 'plan', 'rest'])
    expect(weeklySummary(states)).toEqual({ group: 'behind', done: 1, total: 4 })
  }
})

import { wallModel } from './overviewWallModel'
import type { CoachStudent, PlanResponse, StudentOnboardingProfile } from '../../api/types'
it('orders gaps, terms and active plans, groups same-day meets and switches at three active students', () => {
  const roster = ['ready', 'expired', 'missing', 'new', 'gap', 'unknown'].map(
    (id) =>
      ({
        id,
        display_name: id,
        service_until: id === 'missing' ? null : id === 'expired' ? today : '2027-02-28',
      }) as CoachStudent,
  )
  const plans = Object.fromEntries(
    roster.map((s) => [
      s.id,
      s.id === 'new'
        ? []
        : [{ status: 'published', end_date: s.id === 'gap' ? '2026-12-15' : '2027-01-31' } as PlanResponse],
    ]),
  )
  const profile = { is_competing: true, competition_date: '2027-01-03' } as StudentOnboardingProfile
  const model = wallModel(roster, plans, { ready: { profile }, gap: { profile } }, today)
  expect(model.rows.map((r) => r.student.id)).toEqual(['new', 'gap', 'expired', 'missing', 'ready', 'unknown'])
  expect(model.meets.get('2027-01-03')?.map((p) => p.id)).toEqual(['gap', 'ready'])
  expect(wallModel(roster.slice(0, 3), {}, {}, today).stable).toBe(true)
  expect(wallModel([...roster.slice(0, 2), { ...roster[2], bond_status: 'ended' }], {}, {}, today).stable).toBe(
    false,
  )
})
it('places completions, missed days, future days, rest and placeholders on the Monday-based week', () => {
  const plan = {
    start_date: '2026-12-07',
    days: [
      { day_of_week: 1, week_number: 1, completed_at: today },
      { day_of_week: 2, week_number: 1 },
      { day_of_week: 3, week_number: 1, is_placeholder: true },
      { day_of_week: 4, week_number: 1, is_rest: true },
      { day_of_week: 6, week_number: 1 },
    ],
  } as PlanWithChildren
  expect(weekCells(plan, today).map((c) => c.state)).toEqual([
    'done',
    'miss',
    'rest',
    'rest',
    'rest',
    'plan',
    'rest',
  ])
})

import { todoModel, cycleTag, relativeDay } from './overviewWallModel'
it('keeps independent deadlines and meet prompts, orders categories and puts clear students first', () => {
  const students = ['2026-12-14', null, '2026-12-06', today, '2026-12-19', '2026-12-18'].map(
    (service_until, i) => ({ id: String(i), display_name: String(i), service_until }) as CoachStudent,
  )
  const plans = Object.fromEntries(
    students.map((s, i) => [
      s.id,
      i === 1 ? [] : [{ status: 'published', end_date: '2027-01-01' } as PlanResponse],
    ]),
  )
  const rows = wallModel(students, plans, {}, today).active
  const model = todoModel(
    rows,
    [],
    [{ student_id: '0', meet_date: today, meet_result_id: 'r', name: 'Meet' }],
    today,
  )
  expect(model.term.map((r) => r.reason)).toEqual(['过期 5 天', '今天到期', '剩 3 天', '剩 7 天'])
  expect(model.schedule[0].reason).toBe('没有计划')
  expect(model.missing[0].id).toBe('1')
  expect(model.result[0].reason).toBe('今天')
  expect(model.training[0].student.id).toBe('4')
  expect(relativeDay('2026-12-10', today)).toBe('昨天')
  expect(relativeDay('2026-12-08', today)).toBe('3 天前')
  expect(cycleTag({ name: '储备期' })).toBe('储备期 1/1')
  expect(cycleTag({ name: '储备期', group: { id: 'g', name: '春季', position: 1, size: 3 } })).toBe('储备期 1/3')
  expect(cycleTag(null)).toBe('')
})

it('sorts independent application and result dates, and orders plan gaps by urgency', () => {
  const roster = ['future', 'past', 'today', 'first'].map((id) => ({ id, display_name: id }) as CoachStudent)
  const end = ['2026-12-17', '2026-12-08', today]
  const plans = Object.fromEntries(
    roster.map(({ id }, i) => [id, end[i] ? [{ status: 'published', end_date: end[i] } as PlanResponse] : []]),
  )
  const rows = wallModel(roster, plans, {}, today).active
  const requestDates = ['2026-12-10', '2026-12-11'].map(
    (date, i) =>
      ({
        id: date,
        student_id: String(i),
        submitted_at: date + 'T12:00:00Z',
      }) as import('../../api/types').CoachBindRequest,
  )
  const prompts = roster
    .slice(0, 3)
    .map(({ id }, i) => ({
      student_id: id,
      meet_result_id: id,
      name: 'Meet',
      meet_date: ['2026-12-07', today, '2026-12-10'][i],
    }))
  const model = todoModel(rows, requestDates, prompts, today)
  expect(model.schedule.map((r) => r.reason)).toEqual(['没有计划', '已结束 3 天', '今天结束', '剩 6 天'])
  expect(model.request.map((r) => r.id)).toEqual(['2026-12-11', '2026-12-10'])
  expect(model.result.map((r) => r.reason)).toEqual(['今天', '昨天', '4 天前'])
  expect(model.missing.map((r) => r.id)).toEqual(model.training.map((r) => r.student.id))
  expect(todoModel(rows, [], [], today).result).toEqual([])
})

it('classifies weekly progress and excludes rest days from the denominator', () => {
  expect(weeklySummary(null)).toEqual({ group: 'noPlan', done: 0, total: 0 })
  expect(weeklySummary([])).toEqual({ group: 'onTrack', done: 0, total: 0 })
  expect(weeklySummary(['done','rest','due','plan'])).toEqual({ group: 'onTrack', done: 1, total: 3 })
  expect(weeklySummary(['done','miss'])).toEqual({ group: 'behind', done: 1, total: 2 })
})

const block = (id: string, status: PlanResponse['status'], start_date: string, end_date: string, imported_history = false) =>
  ({ id, status, start_date, end_date, imported_history })
it.each([
  ['nothing loaded', undefined, undefined],
  ['no draft', [block('p', 'published', '2026-11-16', '2026-12-13')], undefined],
  ['imported history is never a draft', [block('h', 'draft', '2026-10-05', '2026-10-25', true)], undefined],
  ['the earliest block still ahead', [
    block('late', 'draft', '2027-01-11', '2027-02-07'), block('next', 'draft', '2026-12-14', '2027-01-10'),
    block('old', 'draft', '2026-10-05', '2026-10-25')], 'next'],
  ['the latest when every draft has passed', [
    block('older', 'draft', '2026-09-07', '2026-10-04'), block('old', 'draft', '2026-10-05', '2026-10-25')], 'old'],
  ['a leftover behind the published block', [
    block('p', 'published', '2026-11-16', '2026-12-13'), block('old', 'draft', '2026-10-05', '2026-10-25')], undefined],
  ['the block after the published one', [
    block('p', 'published', '2026-11-16', '2026-12-13'), block('next', 'draft', '2026-12-14', '2027-01-10')], 'next'],
  ['a completed block does not hide a draft', [
    block('c', 'completed', '2026-11-02', '2026-11-29'), block('old', 'draft', '2026-10-05', '2026-10-25')], 'old'],
] as const)('picks the draft to open: %s', (_, plans, id) => {
  expect(draftToOpen(plans, today)?.id).toBe(id)
})
