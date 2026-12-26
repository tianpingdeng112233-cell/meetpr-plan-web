import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import { warmupTemplates } from '../../../api/warmups'
import type { WarmupFamily, WarmupTemplate } from '../../../api/types'
import { S } from '../../../i18n/strings'
import { newRowKey } from '../references'
import { templateRows, type WarmupRow } from '../warmups'
import { WarmupExercise, type PickerProps } from './WarmupExercise'
import { useWarmupSort } from './useWarmupSort'
import { useWarmupSave, type WarmupDraft } from './useWarmupSave'

const families: WarmupFamily[] = ['squat','bench','deadlift','all']
function rule(selected: WarmupFamily[]) {
  if (!selected.length) return S.warmup.manual
  if (selected.includes('all')) return S.warmup.every
  return S.warmup.match(selected.flatMap(f => f === 'all' ? [] : [S.warmup.lifts[f]]))
}

function blank(): WarmupRow {
  return { kind:'exercise', key:newRowKey(), exerciseId:null, name:'', volume:'', note:'' }
}

function Phone({ name, rows }: WarmupDraft) {
  let heading = name.trim() || S.warmup.untitled
  let count = 0
  const cards = rows.map(row => {
    if (row.kind === 'heading') { if (row.text.trim()) heading = row.text.trim(); return null }
    if (!row.exerciseId) return null
    const label = heading
    heading = ''
    return <div key={row.key}>
      {label && <h3>{label}</h3>}
      <div className="warmup-exercise"><i>{++count}</i><div><b>{row.name}</b>
        <p>{[row.volume.trim(),row.note.trim()].filter(Boolean).join(' · ')}</p></div></div>
    </div>
  })
  return <div className="warmup-preview"><small>{S.warmup.preview}</small>
    <div className="warmup-phone">
      <div><h2>{S.warmup.title}</h2><p>{S.warmup.reminder}<br/>{S.warmup.benefit}</p>
        {count ? cards : <div className="warmup-none">{S.warmup.noRows}</div>}
      </div>
      <footer><span>✓　{S.warmup.complete}</span></footer>
    </div>
  </div>
}

export type CloseWarmup = MutableRefObject<(() => Promise<boolean>) | null>
export function WarmupEditor({ template, rail, close, onSaved, onDone, picker }: {
  picker: PickerProps
  template: WarmupTemplate | null; rail: HTMLElement; close: CloseWarmup
  onSaved: (item: WarmupTemplate) => void; onDone: (message: string) => void
}) {
  const [draft,setDraft] = useState<WarmupDraft>(() => ({
    name:template?.name ?? '', families:template?.families ?? [],
    rows:template ? templateRows(template.content.items) : [blank()],
  }))
  const { id, status, changed, flush } = useWarmupSave(template, draft, onSaved)
  const [bounds,setBounds] = useState(() => rail.getBoundingClientRect())
  const [leaving,setLeaving] = useState(false)
  const [creating,setCreating] = useState(false)
  const finishing = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  const focusLast = useRef(false)
  const sort = useWarmupSort(draft.rows, 'y', rows => setDraft({ ...draft, rows }))
  useLayoutEffect(() => {
    const measure = () => setBounds(rail.getBoundingClientRect())
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(rail)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [rail])
  useLayoutEffect(() => {
    if (!focusLast.current) return
    focusLast.current = false
    list.current?.querySelector<HTMLInputElement>('.warmup-row:last-child input')?.focus()
  }, [draft.rows])

  const finish = async () => {
    if (creating || finishing.current) return false
    finishing.current = true
    setLeaving(true)
    if (!await flush()) {
      finishing.current = false
      setLeaving(false)
      return false
    }
    const messages: string[] = []
    const skipped = draft.rows.filter(r => r.kind === 'exercise' && !r.exerciseId && (r.name.trim() || r.volume.trim() || r.note.trim()))
    if (skipped.length) messages.push(S.warmup.unsaved(skipped.length))
    if (changed.current) {
      const usage = await warmupTemplates.usage(id).catch(() => null)
      if (usage?.days) messages.push(S.warmup.updated(usage.days))
    }
    onDone(messages.join(' · '))
    return true
  }
  useLayoutEffect(() => {
    close.current = finish
    return () => { close.current = null }
  })
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented
        || document.querySelector('.warmup-options')) return
      event.preventDefault()
      event.stopPropagation()
      void close.current?.()
    }
    window.addEventListener('keydown',escape,true)
    return () => window.removeEventListener('keydown',escape,true)
  }, [close])

  function toggle(family: WarmupFamily) {
    const current = draft.families
    const families = current.includes(family) ? current.filter(f => f !== family)
      : family === 'all' ? [family] : [...current.filter(f => f !== 'all'), family]
    setDraft({...draft,families})
  }
  function add(row: WarmupRow) {
    focusLast.current = true
    setDraft({...draft,rows:[...draft.rows,row]})
  }
  function replace(row: WarmupRow) {
    setDraft(prev => ({...prev, rows:prev.rows.map(r => r.key === row.key ? row : r)}))
  }
  let number = 0
  const left = bounds.left >= 620 ? Math.min(bounds.left,window.innerWidth) : window.innerWidth
  const top = Math.max(8, Math.min(bounds.top + 44, window.innerHeight - 380))
  const s = S.warmup
  return createPortal(<section className="warmup-editor" role="dialog" aria-label={s.editor}
    style={{ top, right: window.innerWidth - left + 8, maxWidth:left - 16, maxHeight:Math.min(716,window.innerHeight-top-10) }}
    {...(leaving || creating ? {inert:''} : {})}>
    <header>
      <input aria-label={S.block.templateName} placeholder={S.block.templateName} autoFocus={!template}
        maxLength={60} value={draft.name} onChange={e => setDraft({...draft,name:e.target.value})}/>
      <span>{s.applies}</span>
      {families.map(f => <button key={f} aria-pressed={draft.families.includes(f)} onClick={() => toggle(f)}>{s.labels[f]}</button>)}
      <div role="status">{status === 'conflict' ? s.conflict : status === 'limit' ? s.limit : status === 'failed'
        ? <button onClick={() => void flush()}>{S.block.templateRetry}</button>
        : status === 'saving' ? S.block.templateSaving : template || changed.current ? S.block.templateSynced : null}</div>
      <button className="warmup-finish" disabled={leaving} onClick={() => void finish()}>{S.common.done}</button>
    </header>
    <p>{rule(draft.families)}</p>
    <div className="warmup-body">
      <div className="warmup-rows">
        <div ref={list}>{draft.rows.map((row,i) => <div key={row.key} className={'warmup-row '+row.kind} {...sort.destination(i)}>
          <button className="warmup-grip" aria-label={s.reorder} title={s.reorder} {...sort.grip(i)}>{row.kind === 'heading' ? '⠿' : ++number}</button>
          {row.kind === 'heading' ? <input aria-label={s.heading} placeholder={s.heading} maxLength={40} value={row.text}
            onChange={e => replace({...row,text:e.target.value})}/> : <>
            <WarmupExercise {...picker} row={row} replace={replace} pending={setCreating}/>
            <input aria-label={s.volume} placeholder={s.volume} maxLength={40} value={row.volume}
              onChange={e => replace({...row,volume:e.target.value})}/>
            <input aria-label={s.note} placeholder={s.note} maxLength={120} value={row.note}
              onChange={e => replace({...row,note:e.target.value})}/>
          </>}
          <button className="warmup-delete" aria-label={S.common.delete}
            onClick={() => setDraft({...draft,rows:draft.rows.filter(r => r !== row)})}>×</button>
        </div>)}</div>
        <div className="warmup-add">
          <button disabled={draft.rows.length >= 60} onClick={() => add(blank())}>{s.addRow}</button>
          <button disabled={draft.rows.length >= 60} onClick={() => add({kind:'heading',key:newRowKey(),text:''})}>{s.addHeading}</button>
        </div>
      </div>
      <Phone {...draft}/>
    </div>
  </section>, document.body)
}
