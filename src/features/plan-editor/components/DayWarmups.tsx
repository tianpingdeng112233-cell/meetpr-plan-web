import { memo, useState } from 'react'
import { S } from '../../../i18n/strings'
import type { WarmupOverrides } from '../../../api/types'
import type { DayCol } from '../types'
import { effectiveWarmups, orderWarmups, toggleWarmup, validOverrides } from '../warmups'
import { useWarmupDays } from './WarmupProvider'
import { useWarmupSort } from './useWarmupSort'

function useDayWarmups(day: DayCol) {
  const library = useWarmupDays()
  const items = library?.items ?? []
  const exercise_families = !items.length ? [] : day.rows.flatMap(row => row.exerciseId
    ? [library?.index?.classificationById(row.exerciseId)?.mainLiftFamily ?? null] : [])
  const training = { is_rest: day.dayType === 'rest', is_placeholder: !exercise_families.length, exercise_families }
  const frozen = !library ? undefined : day.warmupFrozen ?? (day.completedAt || day.rows.some(r => r.hasLogs) ? { names: [], done: false } : undefined)
  const ids = frozen ? [] : effectiveWarmups(items, training, day.warmupOverrides)
  const names = frozen?.names ?? ids.map(id => library!.byId.get(id)!.name)
  return { items, training, ids, names, frozen, library }
}

export const WarmupSummary = memo(function WarmupSummary({ day }: { day: DayCol }) {
  const { library, names } = useDayWarmups(day)
  if (!library || !names.length) return null
  const text = names.join(' + ')
  return <div className="warmup-summary" title={text}>{S.warmup.title}<span>{text}</span></div>
})

export function DayWarmups({ day, change, readOnly, baseline }: {
  day: DayCol; baseline?: WarmupOverrides | null; change: (value: WarmupOverrides | null) => void; readOnly?: boolean
}) {
  const { items, training, ids, names, frozen, library } = useDayWarmups(day)
  const [overflow, setOverflow] = useState(false)
  function commit(next: WarmupOverrides | null) {
    const valid = validOverrides(next)
    setOverflow(!valid)
    if (valid) change(next)
  }
  const value = day.warmupOverrides
  const sort = useWarmupSort(ids, 'x', next => commit(orderWarmups(value, next,
    items.filter(t => ids.includes(t.id)).map(t => t.id), baseline)))
  if (!items.length || (frozen ? !names.length : training.is_rest || training.is_placeholder)) return null
  const auto = effectiveWarmups(items, training)
  const choices = [...ids, ...items.map(t => t.id).filter(id => !ids.includes(id))]
  return <section className="warmup-day" onClick={e => e.stopPropagation()}>
    <header><b>{S.warmup.title}</b>{frozen && <span data-done={frozen.done}>{frozen.done ? S.warmup.done : S.warmup.skipped}</span>}</header>
    <div>{frozen ? names.map((name,i) => <button type="button" key={i} className="warmup-chip" disabled
      aria-pressed title={name}><span>{name}</span></button>) : choices.map((id,i) => {
      const active = i < ids.length
      const name = library!.byId.get(id)!.name
      return <button type="button" key={id} className="warmup-chip" aria-pressed={active} disabled={readOnly}
        title={name} onClick={() => commit(toggleWarmup(value,id,auto,baseline))}
        {...(active && !readOnly ? { ...sort.grip(i), ...sort.destination(i) } : {})}>
        <span>{!active && '＋ '}{name}</span>{active && auto.includes(id) && <small>{S.warmup.automatic}</small>}
        {active && !readOnly && <i aria-hidden>×</i>}
      </button>
    })}</div>
    {overflow && <p role="alert">{S.warmup.adjustLimit}</p>}
  </section>
}
