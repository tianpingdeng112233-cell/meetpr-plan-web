import { getServiceTerm } from './serviceTerm'
import type { OverviewAlerts, TrainingAlert } from '../../api/overviewAlerts'
import { deriveRosterRows, isFailedRosterDatum, type RosterOverviewRow } from './rosterOverview'
import { completionRateTone } from './metricThresholds'
import { S } from '../../i18n/strings'

export type AlertsState = { status: 'ready'; data: OverviewAlerts } | { status: 'loading' | 'failed' | 'unavailable' }
export type OverviewTag = {
  kind: TrainingAlert['type'] | 'plan_ending' | 'completion' | 'chat' | 'videos' | 'service_term'
  tone: 'red' | 'yellow' | 'white' | 'gray'
  count: number
  at: string | null
  target?: TrainingAlert
  endDate?: string
  daysLeft?: number
}
export interface OverviewRow extends RosterOverviewRow { tags: OverviewTag[]; latestAt: number }
export interface OverviewBoard { attention: OverviewRow[]; normal: OverviewRow[]; redCount: number }

// Service terms deliberately differ from other yellow reminders (spec 024).
function isAttentionTag(tag: OverviewTag): boolean {
  return tag.kind === 'service_term' ? tag.tone === 'red' : tag.tone !== 'gray'
}

export function deriveOverviewBoard(input: Parameters<typeof deriveRosterRows>[0] & { alerts?: AlertsState; requestCount?: number }): OverviewBoard {
  const rows = deriveRosterRows(input).map((row): OverviewRow => {
    const id = row.student.id
    const tags: OverviewTag[] = []
    const service = row.student.bond_status === 'ended' ? null : getServiceTerm(row.student.service_until, input.reference)
    if (service) tags.push({ kind: 'service_term', tone: service.tone, count: 1, at: null, daysLeft: service.daysLeft, endDate: row.student.service_until! })
    if (input.alerts?.status === 'ready') {
      const training = input.alerts.data.training.find(item => item.student_id === id)
      for (const kind of ['rpe_over', 'incomplete', 'behind'] as const) {
        const items = training?.items.filter(item => item.type === kind && (item.type !== 'incomplete' || item.reason === 'failed')) ?? []
        if (items.length) tags.push({ kind, tone: kind === 'behind' ? 'gray' : 'red', count: items.length, at: training!.latest_at, target: items[0] })
      }
      const ending = input.alerts.data.plan_ending.find(item => item.student_id === id)
      if (ending) {
        // 054 supplies no occurrence timestamp for plan_ending. Use the start
        // of its three-day window, or the plan update if it entered later.
        const windowStart = Date.parse(`${ending.end_date}T00:00:00Z`) - 3 * 86_400_000
        const updatedAt = input.plansByStudent[id]?.find(plan => plan.id === ending.plan_id)?.updated_at
        const occurredAt = Math.max(windowStart, Date.parse(updatedAt ?? '') || 0)
        const sampledAt = Date.parse(input.alerts.data.generated_at) || occurredAt
        tags.push({ kind: 'plan_ending', tone: 'yellow', count: 1, at: new Date(Math.min(occurredAt, sampledAt)).toISOString(), endDate: ending.end_date, daysLeft: ending.days_left })
      }
    } else if (input.alerts?.status === 'unavailable' && row.pending) {
      const latest = input.plansByStudent[id]?.filter(plan => plan.status === 'published').sort((a, b) => b.end_date.localeCompare(a.end_date))[0]
      tags.push({ kind: 'plan_ending', tone: 'yellow', count: 1, at: latest?.updated_at ?? null, endDate: latest?.end_date })
    }
    if (completionRateTone(row.completionPercent) === 'bad') {
      const overview = row.data.overview
      tags.push({ kind: 'completion', tone: 'red', count: 1, at: overview && !isFailedRosterDatum(overview) ? overview.last_trained_at : null })
    }
    if (row.unreadCount > 0) tags.push({ kind: 'chat', tone: 'white', count: row.unreadCount, at: input.conversations?.find(item => item.other_party.id === id)?.last_message_at ?? null })
    if (row.pendingVideoCount) tags.push({ kind: 'videos', tone: 'white', count: row.pendingVideoCount, at: (input.videosByStudent?.[id] ?? []).filter(video => video.viewed_at == null).map(video => video.created_at).sort().at(-1) ?? null })
    // Behind is always last; it cannot promote a student or affect attention ordering.
    tags.sort((a, b) => Number(a.kind === 'behind') - Number(b.kind === 'behind'))
    return { ...row, tags, needsAttention: tags.some(isAttentionTag), latestAt: Math.max(0, ...tags.filter(isAttentionTag).map(tag => Date.parse(tag.at ?? '') || 0)) }
  })
  const attention = rows.filter(row => row.needsAttention).sort((a, b) => b.latestAt - a.latestAt || a.ordinal - b.ordinal)
  return { attention, normal: rows.filter(row => !row.needsAttention), redCount: attention.length + (input.requestCount ?? 0) }
}

// Keep the source alerts intact for grouping, navigation and the student rail.
export function splitOverviewTags(tags: readonly OverviewTag[]) {
  const actions = tags.filter(tag => tag.kind === 'chat' || tag.kind === 'videos')
  const priority = ['service_term', 'completion', 'rpe_over', 'incomplete', 'plan_ending'] as const
  const states = priority.flatMap(kind => {
    const tag = tags.find(item => item.kind === kind)
    if (!tag || (kind === 'service_term' && (tag.daysLeft ?? Infinity) > 7)) return []
    return [tag]
  })
  const [first, ...overflow] = states
  return { actions, first, overflow }
}

export function overviewTagLabel(tag: OverviewTag): string {
  const copy = S.workspace.overview
  switch (tag.kind) {
    case 'service_term': return tag.daysLeft! > 0 ? S.workspace.serviceTerm.remaining(tag.daysLeft!) : tag.daysLeft === 0 ? S.workspace.serviceTerm.today : S.workspace.serviceTerm.expired(-tag.daysLeft!)
    case 'rpe_over': return copy.rpeOver(tag.count)
    case 'incomplete': return copy.incomplete(tag.count)
    case 'behind': return copy.behind(tag.count)
    case 'chat': return copy.messages(tag.count)
    case 'videos': return copy.videos(tag.count)
    case 'completion': return S.stats.roster.completionLow
    case 'plan_ending': return tag.daysLeft == null ? copy.nextWeekMissing : tag.daysLeft < 0 ? copy.ended(-tag.daysLeft) : copy.remaining(tag.daysLeft)
  }
}
