import type { OverviewAlerts } from '../../api/overviewAlerts'
import type { CoachStudent } from '../../api/types'
import { getServiceTerm } from './serviceTerm'
export type AlertsState = { status: 'ready'; data: OverviewAlerts } | { status: 'loading' | 'failed' | 'unavailable' }
export function overviewItemKeys(
  requests: readonly { id: string }[],
  students: readonly CoachStudent[],
  reference = new Date(),
) {
  return new Set([
    ...requests.map((r) => 'request:' + r.id),
    ...students
      .filter((s) => s.bond_status !== 'ended' && getServiceTerm(s.service_until, reference)?.tone === 'red')
      .map((s) => 'service:' + s.id + ':' + s.service_until),
  ])
}
export function countNewOverviewItems(current: ReadonlySet<string>, seen: ReadonlySet<string> | null): number {
  if (!seen) return 0
  return [...current].filter((key) => !seen.has(key)).length
}
