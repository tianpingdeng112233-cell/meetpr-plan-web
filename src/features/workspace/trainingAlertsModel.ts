import type { OverviewAlerts, TrainingAlert } from '../../api/overviewAlerts'
import { S } from '../../i18n/strings'
import { shiftISODate } from '../plan-editor/mapping'

type SetAlert = Exclude<TrainingAlert, { type: 'behind' }>

interface Card {
  studentId: string
  title: string
  at: string
}
export type SetAlertCard = Card & { kind: SetAlert['type']; items: SetAlert[] }
export type TrainingAlertCard = SetAlertCard | (Card & { kind: 'plan_ending'; dismissKey: string; endDate: string })

export function deriveTrainingAlerts(data: OverviewAlerts, active: ReadonlySet<string>, today: string): TrainingAlertCard[] {
  const copy = S.workspace.trainingAlerts
  const cards: TrainingAlertCard[] = []
  for (const group of data.training) {
    if (!active.has(group.student_id)) continue
    const groups = new Map<SetAlert['type'], SetAlert[]>()
    for (const item of group.items) {
      if (item.type === 'behind' || (item.type === 'incomplete' && item.reason !== 'failed')) continue
      const items = groups.get(item.type)
      if (items) items.push(item)
      else groups.set(item.type, [item])
    }
    for (const [kind, items] of groups) {
      items.sort((a, b) => b.date.localeCompare(a.date))
      const date = items[0].date
      // latest_at is per student. Older types only have a training date.
      const at = group.latest_at && (items.length === group.items.length || group.latest_at.startsWith(date)) ? group.latest_at : date
      cards.push({ studentId: group.student_id, kind, items, at,
        title: kind === 'rpe_over' ? copy.rpe(items.length) : copy.failed(items.length) })
    }
  }
  for (const { student_id, plan_id, end_date, days_left } of data.plan_ending) {
    if (!active.has(student_id) || days_left > 3 || days_left < -14) continue
    const node = days_left > 0 ? 3 : 0
    const nodeDate = shiftISODate(end_date, -node)
    cards.push({ kind: 'plan_ending', studentId: student_id, endDate: end_date,
      dismissKey: `${plan_id}:${node}`, at: nodeDate > today ? today : nodeDate,
      title: days_left > 0 ? copy.remaining(days_left) : days_left === 0 ? copy.endsToday : copy.ended(-days_left) })
  }
  return cards.sort((a, b) => b.at.localeCompare(a.at))
}

export function visibleTrainingAlerts(cards: TrainingAlertCard[], dismissed: ReadonlySet<string>, expanded: boolean) {
  const visible = cards.filter(card => card.kind !== 'plan_ending' || !dismissed.has(card.dismissKey))
  return { cards: expanded ? visible : visible.slice(0, 3), remaining: expanded ? 0 : Math.max(0, visible.length - 3) }
}
