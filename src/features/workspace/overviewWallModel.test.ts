import { expect, it } from 'vitest'
import { priority, weekCells } from './overviewWallModel'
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
  expect(weekCells(plan, today).map((c) => c.state)).toEqual(['rest', 'rest', 'rest', 'rest', 'due', 'rest', 'rest'])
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
  expect(wallModel([...roster.slice(0, 2), { ...roster[2], bond_status: 'ended' }], {}, {}, today).stable).toBe(false)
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
  expect(weekCells(plan, today).map((c) => c.state)).toEqual(['done', 'miss', 'rest', 'rest', 'rest', 'plan', 'rest'])
})
