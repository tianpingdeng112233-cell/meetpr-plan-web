import { describe, expect, it } from 'vitest'
import type { PlanWithChildren } from '../../api/types'
import { mapPlanToWeeks, projectWeekSchedule, syncPlanScheduleToWeeks, type Catalog } from './mapping'

function plan(hasLogs?: boolean): PlanWithChildren {
  return {
    id: 'p', coach_id: 'c', trainee_id: 't', name: 'p', start_date: '2026-01-01',
    end_date: '2026-01-07', plan_weeks: 1, source: 'coach', source_template_id: null,
    status: 'draft', kind: 'regular', created_at: '', updated_at: '',
    total_shift_days: 0, latest_shift_created_at: null, latest_shift: null,
    days: [{
      id: 'd', plan_id: 'p', day_of_week: 1, week_number: 1, sort_order: 0,
      shifted_to_date: null,
      exercises: [{
        id: 'pe', plan_day_id: 'd', exercise_id: 'ex', is_main_lift: false,
        sort_order: 4, target: 'retired-value', ...(hasLogs === undefined ? {} : { has_logs: hasLogs }), notes: null, sets: [],
      }],
    }],
  }
}

describe('mapPlanToWeeks history-lock wire compatibility', () => {
  const catalog: Catalog = new Map([['ex', { name: '深蹲', custom: false }]])

  it('injects plan_exercise id and sort_order into the row model', () => {
    expect(mapPlanToWeeks(plan(true), catalog)[0].days[0].rows[0]).toMatchObject({
      serverRowId: 'pe', serverSortOrder: 4, hasLogs: true,
    })
  })

  it('treats a missing pre-rollout has_logs field as false without crashing', () => {
    expect(mapPlanToWeeks(plan(), catalog)[0].days[0].rows[0].hasLogs).toBe(false)
  })

  it('ignores the dormant plan_exercises target on read', () => {
    expect(mapPlanToWeeks(plan(false), catalog)[0].days[0].rows[0]).not.toHaveProperty('target')
  })
})

it('138 reads tempo even on a zero-set placeholder without rewriting custom names or notes', () => {
  const source = plan()
  const ex = source.days[0].exercises[0]
  const catalog = new Map([['ex',{ name:'节奏卧推 310', custom:true }]])
  ex.notes = '节奏310'
  expect(mapPlanToWeeks(source,catalog)[0].days[0].rows[0].tempo).toBeUndefined()
  ex.tempo = [{ seconds:2, phase:'快推' }]
  expect(mapPlanToWeeks(source,catalog)[0].days[0].rows[0]).toMatchObject({name:'节奏卧推 310',note:'节奏310',tempo:ex.tempo})
})

it('139 读取手动调整和定格，撤销沿用服务端热身完成态', () => {
  const source = plan()
  const overrides = { added: ['m'], removed: [], order: null }
  source.days[0].warmup_overrides = overrides
  const old = mapPlanToWeeks(source, new Map())
  expect(old[0].days[0].warmupOverrides).toEqual(overrides)
  source.warmup_contents = { h: { name: '旧名字', items: [] } }
  Object.assign(source.days[0], { warmup_frozen: true, warmup: { keys: ['h'], done_at: 'now' } })
  const fresh = syncPlanScheduleToWeeks(old, source)
  expect(projectWeekSchedule(old, fresh)[0].days[0].warmupFrozen).toEqual({ names: ['旧名字'], done: true })
})
