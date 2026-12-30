import type { AlertState, OneRmSuggestion, OverviewAlerts, SkipRequest, TrainingAlert } from '../../api/overviewAlerts'
import { S } from '../../i18n/strings'
import { shiftISODate } from '../plan-editor/mapping'

type SetAlert = Exclude<TrainingAlert, { type: 'behind' }>

interface Card {
  alertKey: string
  studentId: string
  title: string
  at: string
}
export type SetAlertCard = Card & { kind: SetAlert['type']; items: SetAlert[] }
export type SkipCard = Card & { kind: 'skip'; request: SkipRequest }
export type SuggestionCard = Card & { kind: 'one_rm'; suggestion: OneRmSuggestion }
export type TrainingAlertCard = SuggestionCard | SkipCard | SetAlertCard | (Card & { kind: 'plan_ending'; dismissKey: string; endDate: string })

// These cards stay in the bell until the underlying request is resolved.
export const requiresDecision = (card: TrainingAlertCard) => card.kind === 'skip' || card.kind === 'one_rm'

export function deriveTrainingAlerts(data: OverviewAlerts, active: ReadonlySet<string>, today: string, previous: TrainingAlertCard[] = []): TrainingAlertCard[] {
  const copy = S.workspace.trainingAlerts
  const cards: TrainingAlertCard[] = []
  const prior = new Map(previous.map(card => [card.studentId + ':' + card.kind, card]))
  for (const suggestion of data.one_rm_suggestions ?? []) {
    const { student_id, lift, source_id, kg, at } = suggestion
    if (!active.has(student_id)) continue
    cards.push({ kind: 'one_rm', alertKey: `onerm:${student_id}:${lift}:${source_id}:${kg}`,
      studentId: student_id, title: copy.suggestionTitle, at, suggestion })
  }
  for (const request of data.skip_requests ?? []) {
    if (!active.has(request.student_id)) continue
    cards.push({ kind: 'skip', alertKey: 'skip:' + request.request_id, request,
      studentId: request.student_id, title: copy.skipTitle, at: request.requested_at })
  }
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
      // The API orders ties by prescription, not log time. Compare successive
      // polls without changing the order of details or the 043 jump target.
      const prefix = group.student_id + ':' + kind
      const key = (item: SetAlert) => `set:${prefix}:${item.date}:${item.plan_exercise_id}:${item.set_index}`
      const before = prior.get(prefix)
      const known = new Set(before && before.kind === kind ? before.items.map(key) : [])
      const arrivals = items.filter(item => !known.has(key(item)))
      const candidates = arrivals.length ? arrivals : items
      const latest = candidates.filter(item => item.date === candidates[0].date).at(-1)!
      const alertKey = !arrivals.length && before && items.some(item => key(item) === before.alertKey)
        ? before.alertKey : key(latest)
      // latest_at is per student. Older types only have a training date.
      const at = group.latest_at && (items.length === group.items.length || group.latest_at.startsWith(date)) ? group.latest_at : date
      cards.push({ alertKey, studentId: group.student_id, kind, items, at,
        title: kind === 'rpe_over' ? copy.rpe(items.length) : copy.failed(items.length) })
    }
  }
  for (const { student_id, plan_id, end_date, days_left } of data.plan_ending) {
    if (!active.has(student_id) || days_left > 3 || days_left < -14) continue
    const node = days_left > 0 ? 3 : 0
    const nodeDate = shiftISODate(end_date, -node)
    const dismissKey = `${plan_id}:${node}`
    cards.push({ alertKey: `ending:${dismissKey}`, kind: 'plan_ending', studentId: student_id, endDate: end_date,
      dismissKey, at: nodeDate > today ? today : nodeDate,
      title: days_left > 0 ? copy.remaining(days_left) : days_left === 0 ? copy.endsToday : copy.ended(-days_left) })
  }
  return cards.sort((a, b) => b.at.localeCompare(a.at))
}

export function pendingAlertKeys(cards: TrainingAlertCard[], states: AlertState[]): string[] {
  const recorded = new Set(states.filter(state => state.shown_at || state.dismissed_at).map(state => state.key))
  return cards.map(card => card.alertKey).filter(key => !recorded.has(key))
}
