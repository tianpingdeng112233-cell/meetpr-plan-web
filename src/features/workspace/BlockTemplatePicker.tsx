import { useEffect, useState } from 'react'
import { planTemplates } from '../../api/planTemplates'
import type { PlanTemplateSummary } from '../../api/types'
import { S } from '../../i18n/strings'
import './blockTemplates.css'

export function useBlockTemplates(open: boolean) {
  const [items, setItems] = useState<PlanTemplateSummary[]>([])
  useEffect(() => {
    if (!open) return
    let active = true
    setItems([])
    void planTemplates.list().then(list => {
      if (active) setItems([...list].sort((a,b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)))
    }).catch(() => {}) // An unavailable shelf must never block blank creation.
    return () => { active = false }
  }, [open])
  return items
}

export function BlockThumbnail({item, compact = false}: {item:PlanTemplateSummary; compact?:boolean}) {
  const days = compact ? item.training_days.slice(0,3) : item.training_days
  return <span aria-hidden className="block-thumb" style={{rowGap:days.length > 24 ? 0 : 1,
    gridTemplateRows:`repeat(${days.length},minmax(0,7px))`}}>
    {days.map((week,w) => <span key={w}>{week.map((on,d) => <i key={d} data-on={on || undefined}/>)}</span>)}
  </span>
}

export function BlockTemplatePicker({ items, selected, number, disabled, choose }: {
  items: PlanTemplateSummary[]
  selected?: string
  number?: number
  disabled: boolean
  choose: (item: PlanTemplateSummary | undefined) => void
}) {
  const copy = S.workspace.blocks
  return <fieldset disabled={disabled}>
    <legend>{copy.use}{number && <span className="block-target">{copy.target(number)}</span>}</legend>
    <div className="block-templates">
      {items.map(item => {
        const counts = item.training_days.map(days => days.filter(Boolean).length)
        const min = Math.min(...counts), max = Math.max(...counts)
        return <button key={item.id} type="button" aria-pressed={selected === item.id}
          onClick={() => choose(selected === item.id ? undefined : item)}>
          <BlockThumbnail item={item} />
          <b title={item.name}>{item.name}</b>
          <small>{S.common.countWeeks(item.weeks_count)} · {copy.frequency(min === max ? String(min) : `${min}–${max}`)}</small>
        </button>
      })}
    </div>
  </fieldset>
}
