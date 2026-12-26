import { useMemo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useWarmups, WarmupShelf } from './WarmupProvider'
import { planTemplates } from '../../../api/planTemplates'
import type { PlanTemplate, PlanTemplateSummary } from '../../../api/types'
import { S } from '../../../i18n/strings'
import { locateRows } from '../references'
import { tempoDisplay, tempoText } from '../tempo'
import { shorthand } from '../prescriptionShorthand'
import { templateEditorWeeks, hasTemplateExercises, templateContent, templateTrainingDays, type WeekRange } from '../planTemplates'
import type { BlockLayout } from '../blockGridModel'
import type { Week } from '../types'
import './templates.css'

export type TemplateNotice = { text: string; detail?: string; undo?: () => void }
export type EditTemplate = (template: PlanTemplate, isNew?: boolean) => void
export interface TemplateShelfProps {
  coachId?: string
  onPick?: (template: PlanTemplate | null) => void
  demoTarget: (count: number) => { week: number; cell: HTMLElement } | null
  revision: number
  deleted: (snapshot: PlanTemplate) => void
  weeks: Week[]
  startDate: string | null
  layout: BlockLayout
  name: string
  selecting: boolean
  range: WeekRange | null
  begin: () => void
  cancel: () => void
  exerciseName: (id: string) => string
  onEdit: EditTemplate
  onNotice: (notice: TemplateNotice) => void
  weekAt: (x: number, y: number, count: number) => number | null
  onHover: (week: number | null, summary?: PlanTemplateSummary) => void
  onDrop: (week: number, template: PlanTemplate) => void
}

function Thumbnail({ days }: { days: boolean[][] }) {
  return <div aria-hidden="true" className="template-thumbnail">{days.map((week,w) =>
    <div key={w}>{week.map((training,d) => <i key={d} data-training={training || undefined} />)}</div>)}</div>
}

function Overview({ template, layout, exerciseName, close, edit, pick, rail }: {
  template: PlanTemplate; layout: BlockLayout; rail: HTMLElement; close: () => void; edit: () => void
  pick?: () => void
  exerciseName: TemplateShelfProps['exerciseName']
}) {
  const [bounds, setBounds] = useState(() => rail.getBoundingClientRect())
  useLayoutEffect(() => {
    const update = () => setBounds(rail.getBoundingClientRect())
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    observer?.observe(rail)
    window.addEventListener('resize', update)
    return () => { observer?.disconnect(); window.removeEventListener('resize', update) }
  }, [rail])
  const weeks = useMemo(() => templateEditorWeeks(template.content, new Map()), [template.content])
  const locations = useMemo(() => locateRows(weeks), [weeks])
  const trainingDays = templateTrainingDays(template.content)
  const active = S.common.weekdaysMondayFirst.map((_,d) => trainingDays.some(week => week[d]))
  const byDay = layout === 'by-day'
  const dayCell = (w: number, d: number) => <div className="template-overview-day" key={`${w}-${d}`}>
    {weeks[w].days[d].rows.map(row => {
      const display = shorthand(row, locations, target => exerciseName(target.exerciseId!))
      const name = exerciseName(row.exerciseId!)
      const title = [name,row.tempo && tempoText(row.tempo)].filter(Boolean).join(' · ')
      return <div className="template-overview-row" key={row.id}>
        <span title={title} className={row.tempo && 'tempo-name'}>{row.tempo
          ? <><span>{name}</span><small>{tempoDisplay(row.tempo)}</small></> : name}</span>
        <code title={display}>{display}</code>
      </div>
    })}
  </div>
  return createPortal(<section role="dialog" aria-label={S.block.templateOverview} className="template-overview"
    style={{right: window.innerWidth - bounds.left + 8, top: bounds.top + 44, maxWidth: Math.max(0,bounds.left - 16), maxHeight: Math.min(716, window.innerHeight-bounds.top-54)}}
    onKeyDown={e => { if (e.key === 'Escape') close() }}>
    <header><strong>{template.name}</strong><small>· {S.common.countWeeks(weeks.length)}</small>
      <button disabled={!pick} onClick={pick}>{S.block.templateAddToPlan}</button>
      <button className="template-primary" onClick={edit}>{S.common.edit}</button>
      <button aria-label={S.common.close} onClick={close}>×</button></header>
    <div className="template-overview-scroll"><div className="template-overview-grid" style={{
      gridTemplateColumns: byDay ? `32px repeat(${weeks.length},minmax(170px,1fr))` : '32px '+active.map(a => a ? 'minmax(0,1fr)' : '26px').join(' '),
      gridTemplateRows: byDay ? 'auto '+active.map(a => a ? 'auto' : '22px').join(' ') : undefined,
    }}>
      <span />{byDay ? weeks.map((_,w) => <b key={w}>W{w+1}</b>) : active.map((a,d) => <b key={d}>{a ? S.common.weekdaysMondayFirst[d] : S.common.weekdaysSundayFirstShort[(d+1)%7]}</b>)}
      {byDay ? active.flatMap((_,d) => [<b key={'day'+d}>{S.common.weekdaysMondayFirst[d]}</b>, ...weeks.map((_,w) => dayCell(w,d))])
        : weeks.flatMap((_,w) => [<b key={'week'+w}>W{w+1}</b>, ...active.map((_,d) => dayCell(w,d))])}
    </div></div>
  </section>, document.body)
}

// Animate a visual copy only. Real drags and click placement own the plan edit.
function playTemplateDemo(card: HTMLElement, cell: HTMLElement, highlight: () => void, finish: () => void) {
  const from = card.getBoundingClientRect()
  const to = cell.getBoundingClientRect()
  const shadow = card.cloneNode(true) as HTMLElement
  shadow.classList.add('template-ghost', 'template-demo')
  shadow.inert = true
  shadow.setAttribute('aria-hidden', 'true')
  shadow.style.left = from.left + 'px'
  shadow.style.top = from.top + 'px'
  shadow.style.width = from.width + 'px'
  shadow.style.setProperty('--demo-x', (to.left + 12 - from.left) + 'px')
  shadow.style.setProperty('--demo-y', (to.top + 8 - from.top) + 'px')
  document.body.append(shadow)

  const show = window.setTimeout(highlight, 1400)
  const end = window.setTimeout(finish, 2600)
  return () => {
    shadow.remove()
    window.clearTimeout(show)
    window.clearTimeout(end)
  }
}

export function TemplateShelf(props: TemplateShelfProps) {
  const library = useWarmups()
  const [warmup, setWarmup] = useState(false)
  useEffect(() => { if (props.selecting) setWarmup(false) }, [props.selecting])
  return <>
    {library && <div className="warmup-switch">
      <button aria-pressed={!warmup} onClick={async () => { if (await library.close()) setWarmup(false) }}>{S.warmup.plan}</button>
      <button aria-pressed={warmup} onClick={() => { props.cancel(); setWarmup(true) }}>{S.warmup.title}</button>
    </div>}
    {library && warmup ? <WarmupShelf library={library} /> : <PlanShelf {...props} />}
  </>
}

function PlanShelf(props: TemplateShelfProps) {
  const [items, setItems] = useState<PlanTemplateSummary[] | null>(null)
  const [demoItem, setDemoItem] = useState<PlanTemplateSummary | null>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<string | null>(null)
  const [opened, setOpened] = useState<PlanTemplate | null>(null)
  const [name, setName] = useState(props.name.slice(0,60))
  const [ghost, setGhost] = useState<{x:number; y:number; item:PlanTemplateSummary} | null>(null)
  const gesture = useRef<{ x:number; y:number; id:number; moved:boolean } | null>(null)
  const suppressClick = useRef(false)
  const host = useRef<HTMLDivElement>(null)
  const alive = useRef(false)
  const listVersion = useRef(0)
  const request = useRef(0)
  const locked = useRef(false)
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; request.current++; latest.current.onPick?.(null); latest.current.onHover(null) }
  }, [])
  useEffect(() => {
    const token = ++listVersion.current
    planTemplates.list().then(rows => {
      if (token !== listVersion.current) return
      setItems(rows)
      setDemoItem(first => first === undefined ? rows[0] ?? null : first)
      setError('')
    },
      () => { if (token === listVersion.current) setError(S.block.templateFailed) })
    return () => {listVersion.current++}
  }, [revision,props.revision])
  const demoPending = !!props.coachId && demoItem !== null
  useEffect(() => {
    if (!demoPending) return
    const dismiss = () => setDemoItem(null)
    window.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('keydown', dismiss, true)
    return () => {
      window.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('keydown', dismiss, true)
    }
  }, [demoPending])
  useEffect(() => {
    if (!props.coachId || !demoItem) return
    const key = `meetpr:template-drag-demo:${props.coachId}`
    const finish = () => setDemoItem(null)
    if (props.selecting || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return finish()
    const card = host.current?.querySelector<HTMLElement>('article.template-card')
    const target = props.demoTarget(demoItem.weeks_count)
    if (!card || !target) return
    try {
      if (window.localStorage.getItem(key)) return finish()
      window.localStorage.setItem(key, '1')
    } catch { return finish() }
    const stop = playTemplateDemo(card, target.cell, () => latest.current.onHover(target.week, demoItem), finish)
    return () => { stop(); latest.current.onHover(null) }
  }, [demoItem, props.coachId, props.selecting, props.demoTarget])
  useEffect(() => {
    if (props.selecting) {setOpened(null); request.current++; setName(props.name.slice(0,60))}
  }, [props.selecting, props.name])
  useEffect(() => {
    if (!menu) return
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest('.template-menu-wrap'))) setMenu(null)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [menu])
  const closeOverview = () => { request.current++; setOpened(null) }
  const run = async (action: () => Promise<void>) => {
    if (locked.current) return
    locked.current = true; setBusy(true); setMenu(null); setError('')
    try { await action() } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : S.block.templateFailed) }
    finally { locked.current = false; if (alive.current) setBusy(false) }
  }
  const load = async (id: string, use: (t: PlanTemplate) => void) => {
    const token = ++request.current
    try {
      const item = await planTemplates.get(id)
      if (!alive.current || token !== request.current) return
      const trainingDays = templateTrainingDays(item.content)
      setItems(list => list?.map(summary => summary.id === id && summary.updated_at === item.updated_at
        ? {...summary, training_days:trainingDays} : summary) ?? null)
      use(item)
    } catch { if (alive.current && token === request.current) setError(S.block.templateFailed) }
  }
  const upsert = (t: PlanTemplate) => {
    listVersion.current++
    if (!items) setRevision(r => r+1)
    const summary = {id:t.id, name:t.name, updated_at:t.updated_at, weeks_count:t.weeks_count, training_days:templateTrainingDays(t.content)}
    setItems(list => [summary,...(list ?? []).filter(old => old.id !== t.id)])
  }
  const selected = props.range ? props.weeks.filter(w => w.num >= props.range![0] && w.num <= props.range![1]) : []
  const first = props.startDate ? (new Date(props.startDate+'T12:00:00').getDay()+6)%7 : 0
  const selectedDays = selected.map(w => Array.from({length:7}, (_,d) => w.days.some(day => (first+day.dow)%7 === d && hasTemplateExercises(day))))
  const save = () => run(async () => {
    const content = templateContent(selected, props.startDate)
    const item = await planTemplates.create({name:name.trim(),content})
    if (!alive.current) return
    upsert(item); props.cancel()
    const count = content.weeks.flatMap(w => w.days.flatMap(d => d.exercises)).filter(ex => ex.needs_review).length
    props.onNotice({text:S.block.templateSaved(item.name, item.weeks_count), detail:count ? S.block.templateBlankIntensity(count) : undefined})
  })
  const remove = (id: string) => run(async () => {
    const saved = await planTemplates.get(id)
    await planTemplates.remove(id)
    props.deleted(saved)
    if (!alive.current) return
    listVersion.current++
    closeOverview(); setItems(list => list?.filter(t => t.id !== id) ?? [])
  })
  const stopDrag = () => { gesture.current = null; setGhost(null); props.onHover(null) }
  return <div className="template-shelf" ref={host} onKeyDown={e => { if (e.key === 'Escape') {setMenu(null); closeOverview(); stopDrag()} }}>
    <div className="template-menu-wrap template-create-actions">
      <button aria-expanded={menu === 'add'} disabled={busy} onClick={() => setMenu(menu === 'add' ? null : 'add')}>{S.block.templateCreate}</button>
      {menu === 'add' && <div role="menu" className="template-menu">
        <button onClick={() => void run(async () => {
          const item = await planTemplates.create({name:S.block.templateNew, content:{weeks:[{days:[]}]}})
          if (alive.current) {upsert(item); props.onEdit(item,true)}
        })}>{S.block.templateBlank}</button>
        <button disabled={!props.weeks.length} onClick={() => {setMenu(null); props.begin()}}>{S.block.templateFromPlan}</button>
      </div>}
    </div>
    {props.selecting && <section className="template-card template-draft">
      <header><strong>{S.block.templateSave}</strong><small>{props.range && `W${props.range[0]}–W${props.range[1]} · ${S.common.countWeeks(selected.length)}`}</small></header>
      <input aria-label={S.block.templateName} maxLength={60} value={name} onChange={e => setName(e.target.value)} />
      <Thumbnail days={selectedDays} /><footer><button disabled={busy} onClick={props.cancel}>{S.common.cancel}</button>
        <button className="template-primary" disabled={busy || !selected.length || !name.trim()} onClick={save}>{S.block.templateSave}</button></footer>
    </section>}
    {error && <p role="alert">{error} <button onClick={() => setRevision(r=>r+1)}>{S.common.retry}</button></p>}
    {!items && !error && <p>{S.common.loadingEllipsis}</p>}
    {items?.length === 0 && <p>{S.block.templateEmpty}</p>}
    {items?.map(item => <article key={item.id} className="template-card" data-open={opened?.id===item.id || undefined}>
      <button type="button" className="template-card-pick" aria-expanded={opened?.id === item.id} disabled={busy}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return
          gesture.current = {x:e.clientX,y:e.clientY,id:e.pointerId,moved:false}
          suppressClick.current = false
          e.currentTarget.setPointerCapture(e.pointerId)
        }} onPointerMove={e => {
          const g = gesture.current
          if (!g || g.id !== e.pointerId || (!g.moved && Math.hypot(e.clientX-g.x,e.clientY-g.y)<=6)) return
          if (!g.moved) {props.onPick?.(null); closeOverview(); setMenu(null)}
          g.moved = true; suppressClick.current = true
          setGhost({x:e.clientX+10,y:e.clientY+10,item})
          props.onHover(props.weekAt(e.clientX,e.clientY,item.weeks_count),item)
        }} onPointerUp={e => {
          if (gesture.current?.id !== e.pointerId) return
          if (gesture.current.moved) {
            const w = props.weekAt(e.clientX,e.clientY,item.weeks_count)
            if (w != null) void load(item.id,t => latest.current.onDrop(w,t))
          }
          stopDrag()
        }} onLostPointerCapture={stopDrag} onPointerCancel={stopDrag}
        onClick={() => {
          if (suppressClick.current) {suppressClick.current=false; return}
          props.onPick?.(null)
          if (opened?.id===item.id) closeOverview()
          else void load(item.id,setOpened)
        }}>
        <header><strong>{item.name}</strong><small>{S.common.countWeeks(item.weeks_count)}</small></header>
        <Thumbnail days={item.training_days} />
      </button>
      <div className="template-menu-wrap"><button aria-label={`${item.name} · ${S.block.templateMenu}`} onClick={() => setMenu(menu === item.id ? null : item.id)}>···</button>
        {menu===item.id && <div role="menu" className="template-menu">
          <button onClick={() => {setMenu(null); void load(item.id,t=>props.onEdit(t))}}>{S.common.edit}</button>
          <button onClick={() => void remove(item.id)}>{S.common.delete}</button>
        </div>}</div>
    </article>)}
    {opened && host.current?.closest('aside') && <Overview template={opened} layout={props.layout} rail={host.current.closest('aside')!}
      pick={props.onPick && (() => { closeOverview(); props.onPick?.(opened) })}
      exerciseName={props.exerciseName} close={closeOverview} edit={() => props.onEdit(opened)} />}
    {ghost && createPortal(<div className="template-card template-ghost" style={{left:ghost.x,top:ghost.y}}>
      <strong>{ghost.item.name}</strong><Thumbnail days={ghost.item.training_days}/></div>,document.body)}
  </div>
}
