import { memo, useMemo } from 'react'
import type { Week } from '../types'
import { compareWeekMetric, summarizeWeek, compactTonnage, type CatalogClassifier, type WeekSummary, type WeekTrend } from '../weeklySummary'
import { fmt, S } from '../../../i18n/strings'

interface Props {
  week: Week
  previous?: Week
  classify: CatalogClassifier
}

function exactKg(kg: number): string {
  return `${fmt.number(kg, 2)} kg`
}

function trendLabel(trend: WeekTrend): string {
  if (trend.direction === 'new') return S.editor.newTrend
  const arrow = trend.direction === 'up' ? '↑' : trend.direction === 'down' ? '↓' : '→'
  const percent = trend.percent ?? 0
  const value = Math.abs(percent) < 0.05 ? '0' : Math.abs(percent).toFixed(1)
  if (trend.direction === 'flat' && percent < -0.05) return `${arrow}−${value}%`
  if (trend.direction === 'flat' && percent > 0.05) return `${arrow}+${value}%`
  return `${arrow}${value}%`
}

function trendDetail(trend: WeekTrend | null): string {
  return trend ? S.editor.versusLastWeek(trendLabel(trend)) : ''
}

export const WeekCapacity = memo(function WeekCapacity({ week, previous, classify }: Props) {
  const weekNumber = week.num
  const summary = useMemo(() => summarizeWeek(week, classify), [week, classify])
  const prev = useMemo(() => previous && summarizeWeek(previous, classify), [previous, classify])
  const totalSetsTrend = prev ? compareWeekMetric(summary.totalSets, prev.totalSets) : null
  const tonnageTrend = prev ? compareWeekMetric(summary.tonnage, prev.tonnage) : null
  return <WeekCapacitySummary {...{ weekNumber, summary, totalSetsTrend, tonnageTrend }} />
})

export function WeekCapacitySummary({ weekNumber, summary, totalSetsTrend, tonnageTrend }: {
  weekNumber: number; summary: WeekSummary; totalSetsTrend: WeekTrend | null; tonnageTrend: WeekTrend | null
}) {
  const tooltipId = `week-capacity-tooltip-${weekNumber}`
  const mainSets = summary.squatSets + summary.benchSets + summary.deadliftSets + summary.otherMainSets
  return (
    <span className="week-capacity" tabIndex={0} aria-describedby={tooltipId} data-week-summary="">
      <span className="week-capacity-plain">{S.editor.capacityPlain(mainSets, summary.auxiliarySets, compactTonnage(summary.tonnage))}</span>
      <span id={tooltipId} className="week-capacity-tooltip" role="tooltip">
        <strong>{S.editor.capacityTitle(weekNumber)}</strong>
        <span>{S.editor.mainCapacity(summary.squatSets, summary.benchSets, summary.deadliftSets, summary.otherMainSets)}</span>
        <span>{S.editor.accessoryCapacity(summary.auxiliarySets)}</span>
        <span>{S.editor.totalSetsCapacity(summary.totalSets, trendDetail(totalSetsTrend))}</span>
        <span>{S.editor.tonnageCapacity(exactKg(summary.tonnage), trendDetail(tonnageTrend))}</span>
        <small>{S.editor.capacityMethod}</small>
      </span>
    </span>
  )
}
