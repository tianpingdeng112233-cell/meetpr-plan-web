import type { PlanStatus } from '../../../api/types'
import { S } from '../../../i18n/strings'
import { addDays, mdLabel } from '../mapping'

export function CycleHeading({ previous = false, readOnly = false, name, start, count, status, collapsed = false, importedHistory, estimated }: {
  previous?: boolean; readOnly?: boolean; name: string; start: string | null; count: number; status?: PlanStatus; collapsed?: boolean
  importedHistory?: boolean; estimated?: boolean
}) {
  const date = start ? (estimated ? S.batch.estimated : '') + mdLabel(addDays(start, 0)) : '—'
  const label = importedHistory ? S.batch.history : S.common[status ?? 'draft']
  return <div className="cycle-heading">
    <span className={`cycle-label${previous ? ' previous' : ''}`}>{previous ? S.block.previousCycle : S.block.currentCycle}</span>
    <strong>{name}</strong>
    <span className="cycle-meta">{S.block.cycleMeta(date, count, label)}{collapsed ? ` · ${S.block.cycleCollapsed}` : ''}</span>
    {previous && readOnly && <span className="cycle-readonly">{S.block.cycleReadOnly}</span>}
  </div>
}

export function CycleComparison({ enabled, layout, rows, children }: {
  enabled: boolean; layout: string; rows: number; children: React.ReactNode
}) {
  return enabled ? <div className="cycle-comparison" data-cycle-layout={layout}
    style={{ '--cycle-rows': rows + 2 } as React.CSSProperties}>{children}</div> : <>{children}</>
}
