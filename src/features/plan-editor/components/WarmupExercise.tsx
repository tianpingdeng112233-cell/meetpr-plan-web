import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmt, S } from '../../../i18n/strings'
import { normalizeLookupName, type ExerciseHit, type ExerciseIndex } from '../exerciseIndex'
import type { PlanEditorProps } from '../PlanEditor'
import type { WarmupRow } from '../warmups'

export interface PickerProps {
  index?: ExerciseIndex | null
  create?: PlanEditorProps['onCreateExercise']
  created: Map<string, ExerciseHit>
}

export function WarmupExercise({ row, replace, index, create, created, pending }: PickerProps & {
  row: Extract<WarmupRow, {kind:'exercise'}>; replace: (row: WarmupRow) => void
  pending: (value: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const saving = useRef(false)
  const focusAfterCreate = useRef<HTMLInputElement | null>(null)
  const [error, setError] = useState(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [position, setPosition] = useState({left:0,top:0,maxHeight:0})
  const menu = useRef<HTMLDivElement>(null)
  const query = row.name.trim()
  const visible = open && !row.exerciseId && !!query
  const hits = visible ? index?.search(query) ?? [] : []
  const key = normalizeLookupName(query)
  const mine = visible ? created.get(key) ?? index?.customByName(query) : null
  const exact = mine ?? hits.find(h => normalizeLookupName(h.name) === key || h.name_en?.toLowerCase() === query.toLowerCase())
  const choices = exact ? [exact, ...hits.filter(h => h.id !== exact.id)] : hits
  const canCreate = !!create && !exact
  const count = choices.length + Number(canCreate)

  useLayoutEffect(() => {
    if (!visible) return
    const measure = () => {
      const rect = input.current!.getBoundingClientRect()
      const height = Math.min(260, Math.max(1,count)*34+10)
      const below = window.innerHeight - rect.bottom - 12
      const above = rect.top - 12
      const up = below < height && above > below
      const maxHeight = Math.max(0,Math.min(height,up ? above : below))
      setPosition({ left:Math.max(8,Math.min(rect.left,window.innerWidth-256)),
        top:Math.max(8,up ? rect.top-maxHeight-4 : rect.bottom+4),maxHeight })
    }
    measure()
    window.addEventListener('scroll',measure,true)
    window.addEventListener('resize',measure)
    return () => { window.removeEventListener('scroll',measure,true); window.removeEventListener('resize',measure) }
  }, [visible,count])
  useLayoutEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({block:'nearest'})
  }, [active])

  // pending(false) only schedules removal of the editor's inert attribute.
  // Focus the original row once React has committed that change.
  useLayoutEffect(() => {
    const target = focusAfterCreate.current
    if (!target || target.closest('[inert]')) return
    focusAfterCreate.current = null
    target.focus()
  })

  async function pick(i: number) {
    if (saving.current || composing.current) return
    let hit: ExerciseHit | undefined = choices[i]
    const volume = input.current?.parentElement?.nextElementSibling
    if (!hit && canCreate && create) {
      saving.current = true
      pending(true)
      try {
        hit = { ...await create({name:query,exerciseType:'accessory',movementPattern:'warm_up'}), custom:true }
        created.set(key,hit)
        if (volume instanceof HTMLInputElement) focusAfterCreate.current = volume
      } catch {
        focusAfterCreate.current = input.current
        setError(true)
        return
      } finally {
        saving.current = false
        pending(false)
      }
    }
    if (!hit) return
    setOpen(false)
    setError(false)
    replace({...row,exerciseId:hit.id,name:fmt.exerciseName(hit)})
    if (!focusAfterCreate.current && volume instanceof HTMLInputElement) volume.focus()
  }
  return <div className="warmup-name">
    <input ref={input} aria-label={S.warmup.exercise} placeholder={S.warmup.exercise} autoComplete="off"
      role="combobox" aria-expanded={visible} aria-controls={visible ? row.key : undefined}
      aria-activedescendant={visible && count ? row.key+'-'+active : undefined}
      value={row.name} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
      onChange={e => {
        setOpen(true); setActive(0); setError(false)
        replace({...row,exerciseId:null,name:e.target.value})
      }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.keyCode === 229 || composing.current || !visible) return
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false) }
        if (!count) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + count) % count)
        }
        if (e.key === 'Enter') { e.preventDefault(); void pick(active) }
      }}/>
    {!row.exerciseId && (row.name || row.volume || row.note) && <small>{S.warmup.unbound}</small>}
    {error && <span role="alert">{S.warmup.createFailed}</span>}
    {visible && createPortal(<div className="warmup-options" role="listbox" id={row.key} ref={menu}
      onMouseDown={e => e.preventDefault()} style={position}>
      {Array.from({length:count}, (_,i) => {
        const hit = choices[i]
        return <button key={hit?.id ?? 'new'} id={row.key+'-'+i} role="option" aria-selected={i === active}
          onMouseEnter={() => setActive(i)} onClick={() => void pick(i)}>{hit ? fmt.exerciseName(hit) : S.warmup.create(query)}</button>
      })}
      {!count && S.editor.noMatchingExercise}
    </div>,document.body)}
  </div>
}
