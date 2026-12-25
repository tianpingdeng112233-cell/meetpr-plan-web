import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Tempo, TempoHistoryItem } from '../../../api/types'
import { getTempoPhases } from '../../../api/tempo'
import { S, fmt } from '../../../i18n/strings'
import { mapRows } from '../references'
import type { ExerciseIndex } from '../exerciseIndex'
import type { ExerciseRow, Week } from '../types'
import {
  changeTempo, deadliftChoices, localPhases, makeTempo, parseTempo, phasesFor, presetPhases, tempoDisplay,
  tempoAfterBinding, tempoFamily, tempoKind, tempoLabel, tempoMovement, tempoText, type TempoChange,
} from '../tempo'
import './tempo.css'

export function useTempoEditor(weeks: Week[], index: ExerciseIndex | null | undefined,
  update: (fn: (weeks: Week[]) => Week[], source: string) => void, enabled: boolean,
  completeBinding: (fn: (weeks: Week[]) => Week[]) => void) {
  const [remote, setRemote] = useState<TempoHistoryItem[]>([])
  // Only a fresh binding and its subsequent number edits can receive late phases.
  // Compare the array too so a paste, undo or linked phase change cannot inherit it.
  const pending = useRef<Map<string, { exerciseId: string; tempo?: Tempo }> | null>(null)
  const request = useRef(0)
  // Closing the card must not abandon the binding. Only unmount or a newer
  // history request supersedes this one.
  useEffect(() => () => { request.current++ }, [])
  useEffect(() => {
    if (!enabled) return
    pending.current ??= new Map()
    const generation = ++request.current
    void getTempoPhases().then(items => {
      if (request.current !== generation) return
      const bindings = pending.current
      pending.current = null
      if (items.length || remote.length) setRemote(items)
      if (!items.length || !bindings?.size) return
      completeBinding(current => mapRows(current, row => {
        const binding = bindings.get(row.id)
        if (!binding || binding.exerciseId !== row.exerciseId || row.hasLogs || !row.tempo
          || binding.tempo !== row.tempo || row.tempo.some(step => step.phase)) return row
        const phases = phasesFor(tempoMovement(row, index), row.tempo.length, items)
        return phases.some(Boolean) ? { ...row, tempo: makeTempo(row.tempo.map(step => step.seconds), phases) } : row
      }))
    })
  }, [enabled, completeBinding])
  return useMemo(() => {
    const history = [...localPhases(weeks,index), ...remote]
    return {
      index, history,
      bind(row: ExerciseRow, exercise: Parameters<typeof tempoAfterBinding>[1]) {
        const result = tempoAfterBinding(row, exercise, index, history)
        pending.current?.delete(row.id)
        if (tempoKind(exercise) && !result.tempo?.some(step => step.phase) && (!enabled || pending.current)) {
          pending.current ??= new Map()
          pending.current.set(row.id, { exerciseId: exercise.id, tempo: result.tempo })
        }
        return result
      },
      edit(row: ExerciseRow, change: TempoChange) {
        const binding = pending.current?.get(row.id)
        if (binding && binding.exerciseId === row.exerciseId && binding.tempo === row.tempo && change.kind === 'numbers') {
          binding.tempo = change.tempo
        } else pending.current?.delete(row.id)
        update(prev => changeTempo(prev, row, change), row.id)
      },
    }
  }, [weeks,index,remote,update,enabled])
}

export const TempoContext = createContext<ReturnType<typeof useTempoEditor> | null>(null)

export function TempoField({row, disabled}: {row:ExerciseRow; disabled:boolean}) {
  const editor = useContext(TempoContext)
  const exercise = tempoMovement(row,editor?.index)
  const kind = tempoKind(exercise)
  if (!editor || !kind || !row.exerciseId) return null
  return <Field key={row.exerciseId} row={row} disabled={disabled} exercise={exercise} kind={kind} editor={editor} />
}

type Props = {
  row: ExerciseRow
  disabled: boolean
  exercise: ReturnType<typeof tempoMovement>
  kind: NonNullable<ReturnType<typeof tempoKind>>
  editor: ReturnType<typeof useTempoEditor>
}

function compact(tempo?: Tempo) {
  if (!tempo) return ''
  return tempo.every(step => step.seconds < 10) ? tempo.map(step => step.seconds).join('') : tempoLabel(tempo)
}

function Field({row, exercise, kind, disabled, editor}: Props) {
  const t = S.editor.tempo
  const input = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open,setOpen] = useState(false)
  const [raw,setRaw] = useState<string | null>(null)
  const [editing,setEditing] = useState<{index:number; value:string} | null>(null)
  const initial = useRef<{ count:number; phases?: (string | null)[] }>({count:0})
  const focusPhase = useRef<number | null>(null)
  const { tempo, tempoRaw } = row
  // An empty panel cell contributes zero, but an explicit "0" still counts as input.
  const [panelNumbers, setPanelNumbers] = useState<{ tempo: Tempo; values: string[] } | null>(null)
  const single = kind !== 'tempo'
  const previous = editor.history.find(item => item.exercise_id === exercise.id)
  const count = tempo?.length ?? row.tempoDraft?.length ?? previous?.count ?? (single ? 1 : 3)
  const numbers = panelNumbers && panelNumbers.tempo === tempo ? panelNumbers.values
    : Array.from({ length: count }, (_, i) => tempo?.[i]?.seconds.toString() ?? '')
  const phases = tempo ? tempo.map(step => step.phase) : row.tempoDraft ?? phasesFor(exercise,count,editor.history)
  const preset = presetPhases(exercise,count)
  const examples = preset.length ? preset : single ? [t.below] : [t.floor,t.lockout,t.lower]
  const exampleNumbers = single && count === 1 ? ['2'] : ['3',preset.length ? '1' : '0','0']
  const preview = tempo && tempoText(tempo)
  const display = tempoRaw ?? (tempo ? tempoDisplay(tempo) : '')
  const phaseInput = (i:number) => panel.current?.querySelector<HTMLInputElement>(`[data-tempo-phase="${i}"]`)
  const choices = open && !previous && !row.tempoDraft && tempoFamily(exercise) === 'deadlift'
    ? deadliftChoices(editor.history, editor.index) : new Map<string, TempoHistoryItem>()

  useLayoutEffect(() => {
    if (!open || !panel.current || !input.current) return
    const trigger = input.current, popup = panel.current
    function position() {
      const box = trigger.getBoundingClientRect()
      const { width, height } = popup.getBoundingClientRect()
      const below = box.bottom + 6
      const top = below + height <= window.innerHeight - 8 ? below : box.top - height - 6
      popup.style.top = Math.max(8,Math.min(top,window.innerHeight-height-8)) + 'px'
      popup.style.left = Math.max(8,Math.min(box.left,window.innerWidth-width-8)) + 'px'
    }
    position()
    window.addEventListener('resize',position)
    window.addEventListener('scroll',position,true)
    return () => {
      window.removeEventListener('resize',position)
      window.removeEventListener('scroll',position,true)
    }
  },[open,count,preview,choices.size,display])
  useLayoutEffect(() => {
    if (focusPhase.current != null) {
      phaseInput(focusPhase.current)?.focus()
      focusPhase.current = null
    }
  })
  const focused = raw != null
  useLayoutEffect(() => { if (focused) input.current?.select() },[focused])

  function changeRaw(value:string) {
    setRaw(value)
    // A late history response can fill the focused sequence. Carry those labels
    // across the intermediate one- and two-digit states of a replacement.
    if (tempo?.length === initial.current.count) initial.current.phases = phases
    const numbers = parseTempo(value,initial.current.count)
    if (!numbers?.length) {
      editor.edit(row,{kind:'numbers',raw:numbers ? undefined : value})
      return
    }
    const labels = initial.current.phases?.length === numbers.length
      ? initial.current.phases : phasesFor(exercise,numbers.length,editor.history)
    editor.edit(row,{kind:'numbers',tempo:makeTempo(numbers,labels)})
  }

  function steps() {
    return tempo?.slice() ?? makeTempo(Array<number>(count).fill(0),phases)
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if ((e.metaKey || e.ctrlKey) && ['z','y'].includes(e.key.toLowerCase())) {
      // Leave native text undo to other inputs. Tempo edits share the plan history.
      ;(e.target as HTMLElement).blur()
      return
    }
    if (e.key !== 'Enter' && e.key !== 'Escape') return
    const target = e.target as HTMLElement
    if (target instanceof HTMLButtonElement && e.key === 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Enter') {
      const index = target.dataset.tempoPhase
      const next = target === input.current && !phases.some(Boolean) ? 0 : Number(index) + 1
      if (next < count) { phaseInput(next)?.focus(); return }
    }
    target.blur()
    setOpen(false)
  }
  const blur = (e:React.FocusEvent) => {
    setRaw(null)
    setEditing(null)
    if (e.relatedTarget !== input.current && !panel.current?.contains(e.relatedTarget)) setOpen(false)
  }
  const label = t.label + ' ' + fmt.exerciseName({name:row.name,name_en:row.nameEn,custom:row.custom})
  return <>
    <input className="tempo-box" aria-label={label} disabled={disabled} aria-expanded={open}
      aria-invalid={!!tempoRaw} title={tempoRaw ? t.invalid : preview ?? label}
      placeholder={single ? t.seconds : t.label} value={raw ?? display}
      style={{width:Math.max(58,(tempo?.length ?? 0)*16+8,tempo ? display.length*8+8 : 0)}}
      ref={input} onMouseDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onFocus={() => {
        initial.current = { count, phases: tempo || row.tempoDraft ? phases : undefined }
        setRaw(tempoRaw ?? compact(tempo))
        setOpen(true)
      }}
      onChange={event => changeRaw(event.target.value)} onKeyDown={handleKey} onBlur={blur} />
    {open && !disabled && createPortal(<div className="tempo-panel" data-popover="" role="group" aria-label={label} ref={panel}
      style={{width:count*112 + (count < 5 ? 52 : 16)}}
      onKeyDown={handleKey} onBlur={blur} onMouseDown={e => {
        e.stopPropagation()
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault()
      }} onClick={e => e.stopPropagation()}>
      <div className="tempo-columns">
        {Array.from({length:count},(_,i) =>
          <div className="tempo-column" key={i}>
            <input className="tempo-number" inputMode="numeric" maxLength={2} aria-label={t.numberAt(i+1)}
              placeholder={exampleNumbers[i] ?? '0'} value={numbers[i]}
              onFocus={e => e.target.select()} onChange={e => {
                const value = e.target.value.normalize('NFKC')
                if (!/^\d{0,2}$/.test(value) || Number(value) > 60) return
                const values = numbers.slice()
                values[i] = value
                const next = values.some(Boolean) ? makeTempo(values.map(Number), phases) : undefined
                setPanelNumbers(next ? { tempo: next, values } : null)
                editor.edit(row,{kind:'numbers',tempo:next})
              }} />
            <input data-tempo-phase={i} aria-label={t.phaseAt(i+1)} maxLength={24}
              placeholder={examples[i] ? t.example(examples[i]) : t.phase}
              value={editing?.index === i ? editing.value : phases[i] ?? ''}
              onChange={e => {
                const value = e.target.value.replace(/[\p{Cc}\p{Cs}]/gu,'')
                setEditing({index:i,value})
                const next = steps()
                next[i] = { ...next[i],phase:value.trim() || null }
                if (tempo) setPanelNumbers({ tempo: next, values: numbers })
                editor.edit(row,{kind:'rename',index:i,tempo:next})
              }} />
            {count > 1 && <button type="button" className="tempo-remove" aria-label={t.remove(i+1)}
              onClick={() => {
                const next = steps()
                next.splice(i,1)
                if (tempo) setPanelNumbers({ tempo: next, values: numbers.filter((_, j) => j !== i) })
                setEditing(null)
                setRaw(null)
                focusPhase.current = Math.min(i,next.length-1)
                editor.edit(row,{kind:'remove',tempo:next,index:i})
              }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>
              </svg>
            </button>}
          </div>)}
        {count < 5 && <button type="button" className="tempo-add" aria-label={t.add} onClick={() => {
          focusPhase.current = count
          const next = [...steps(),{seconds:0,phase:null}]
          if (tempo) setPanelNumbers({ tempo: next, values: [...numbers, ''] })
          editor.edit(row,{kind:'add',index:count,tempo:next})
        }}>＋</button>}
      </div>
      {preview && <div className="tempo-preview">{t.preview}{preview}</div>}
      {[...choices].map(([text,item]) => <button type="button" className="tempo-choice" key={text} onClick={() => {
        const numbers = tempo?.map(step => step.seconds) ?? Array<number>(item.count).fill(0)
        editor.edit(row,{kind:'reuse',tempo:makeTempo(numbers,item.phases)})
        focusPhase.current = 0
      }}>{text}</button>)}
    </div>,document.body)}
  </>
}
