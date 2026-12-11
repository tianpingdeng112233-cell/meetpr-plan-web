import { addDays, isoDate } from '../plan-editor/mapping'
import { nearestWeekdayISO, weekdayIndex, planEndISO } from '../plan-editor/components/PlanCalendarControls'

export interface BlockRow { name: string; weeks: number }
interface Range { start_date: string; end_date: string }

export function afterPlan(end: string, first: number) {
  return nearestWeekdayISO(first, isoDate(addDays(end, 1)))
}

export function meetStart(meet: string, first: number, weeks: number) {
  const offset = (weekdayIndex(meet) - first + 7) % 7
  return isoDate(addDays(meet, -offset - (weeks - 1) * 7))
}

export function scheduleBlocks(start: string, rows: BlockRow[]) {
  if (!start) return []
  let next = start
  return rows.map(row => {
    const block = { name: row.name.trim(), plan_weeks: row.weeks, start_date: next, end_date: planEndISO(next, row.weeks), anchor_weekday: weekdayIndex(next) + 1 }
    next = isoDate(addDays(block.end_date, 1))
    return block
  })
}

export function overlapWeeks(a: Range, b: Range) {
  const days = (Math.min(Date.parse(a.end_date), Date.parse(b.end_date)) - Math.max(Date.parse(a.start_date), Date.parse(b.start_date))) / 86400000 + 1
  return Math.max(0, Math.ceil(days / 7))
}
