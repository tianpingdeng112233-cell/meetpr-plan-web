import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ExerciseStatsOverview, LiftFamily } from '../../../api/types'
import { fmt, S } from '../../../i18n/strings'
import type { ActualSet } from '../actuals'
import { actualBodyweight } from '../actualShorthand'
import type { ExerciseIndex } from '../exerciseIndex'
import { liftChoice, referenceChoices, resolveReference, type Candidate, type RowLocations } from '../references'
import type { ExerciseRow, SetReference } from '../types'

interface GridData {
  locations: RowLocations
  index?: ExerciseIndex | null
  stats?: ExerciseStatsOverview | null
  template?: boolean
  actuals: (row: ExerciseRow) => ActualSet[] | null
  root: RefObject<HTMLDivElement>
}
type Field = 'intensity' | 'weight'
type Edit = (update: (row: ExerciseRow) => ExerciseRow) => void
interface Picker {
  source: string
  segment: number
  field: Field
  choices: Candidate[]
  at: number
  number: number
  edit: Edit
}

export const ReferenceContext = createContext<GridData | null>(null)
const OpenPicker = createContext<(state: Picker) => void>(() => {})
const ActivePicker = createContext<{picker: Picker; confirm: (state:Picker) => void} | null>(null)

function rowElement(root: Element | null, key: string) {
  if (/^[a-zA-Z0-9_-]+$/.test(key)) return root?.querySelector<HTMLElement>(`[data-row-key="${key}"]`)
  return [...root?.querySelectorAll<HTMLElement>('[data-row-key]') ?? []].find(el => el.dataset.rowKey === key)
}

function partElement(root: Element | null, key: string, segment: number) {
  return rowElement(root, key)?.querySelectorAll<HTMLElement>('.prescription-part')[segment]
}

function focusValue(root: Element | null, state: Pick<Picker,'source'|'segment'|'field'>) {
  partElement(root, state.source, state.segment)
    ?.querySelector<HTMLInputElement>(`input[data-guard-field="${state.field}"]`)?.focus({preventScroll:true})
}

export function highlightReferences(element: HTMLElement, keys: (string | undefined)[], on: boolean) {
  const grid = element.closest('.block-grid')
  if (!grid || (on && grid.classList.contains('picking-set'))) return
  for (const key of keys) if (key) rowElement(grid, key)?.classList.toggle('reference-linked', on)
}

function nameOf(row: ExerciseRow) {
  return fmt.exerciseName({name:row.name, name_en:row.nameEn, custom:row.custom})
}

function selected(picker: Picker): SetReference {
  return {rowKey:picker.choices[picker.at].target.row.rowKey!, setNumber:picker.number}
}

// Picker state belongs here, outside PlanEditor. Moving the cursor updates
// only the numbered buttons and the live label, leaving grid children intact.
export function ReferenceGrid({data, children}: {data: GridData; children: ReactNode}) {
  const [picker, setPicker] = useState<Picker | null>(null)
  const {root} = data
  const confirm = useCallback((state: Picker) => {
    setPicker(null)
    state.edit(row => ({...row, reference:selected(state)}))
    focusValue(root.current, state)
  }, [root])

  // Keyboard navigation can move the day, the outer grid and its scroll
  // ancestors. Capture once per pick, even if a save refreshes locations.
  useLayoutEffect(() => {
    if (!picker) return
    const part = partElement(root.current, picker.source, picker.segment)
    const positions: { element: HTMLElement; left: number; top: number }[] = []
    for (let element = part?.parentElement; element; element = element.parentElement) {
      positions.push({ element, left: element.scrollLeft, top: element.scrollTop })
    }
    return () => {
      for (const { element, left, top } of positions) {
        if (element.scrollLeft !== left) element.scrollLeft = left
        if (element.scrollTop !== top) element.scrollTop = top
      }
    }
  }, [picker?.source, picker?.segment, root])

  useLayoutEffect(() => {
    if (!picker) return
    const grid = root.current?.querySelector('.block-grid')
    const part = partElement(grid ?? null, picker.source, picker.segment)
    if (!grid || !part) { setPicker(null); return }
    grid.querySelectorAll('.reference-linked').forEach(el => el.classList.remove('reference-linked'))
    grid.classList.add('picking-set')
    part.classList.add('pick-source')
    return () => {
      grid.classList.remove('picking-set')
      part.classList.remove('pick-source')
    }
  }, [picker?.source, picker?.segment, root, data.locations])

  useLayoutEffect(() => {
    if (!picker) return
    const grid = root.current
    if (!grid) return
    const outside = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (grid.contains(target) && target.closest('.pick-hit,.pick-numbers,.pick-previous,.set-reference.live')) {
        if (event.type === 'mousedown') {
          event.stopPropagation()
          event.preventDefault()
        }
      } else if (event.type !== 'click' || !target.closest('select')) setPicker(null)
    }
    const key = (event: KeyboardEvent) => {
      const {choices, at, number} = picker
      if (event.key === 'Escape') setPicker(null)
      else if (event.key === 'Enter') confirm(picker)
      else if (event.key.startsWith('Arrow')) {
        const vertical = event.key === 'ArrowDown' || event.key === 'ArrowUp'
        const delta = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1
        const next = vertical ? Math.max(0, Math.min(choices.length - 1, at + delta)) : at
        const choice = choices[next]
        const n = vertical ? choice.last : Math.max(choice.first, Math.min(choice.last, number + delta))
        setPicker({...picker, at:next, number:n})
        grid.querySelector<HTMLElement>(`[data-candidate="${next}"] button[data-number="${n}"]`)
          ?.scrollIntoView?.({block:'nearest', inline:'nearest'})
      } else if (event.key === 'Tab') setPicker(null)
      else return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('mousedown', outside, true)
    window.addEventListener('click', outside, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('mousedown', outside, true)
      window.removeEventListener('click', outside, true)
    }
  }, [picker, root, confirm])

  return <ReferenceContext.Provider value={data}>
    <OpenPicker.Provider value={setPicker}>
      <ActivePicker.Provider value={picker && {picker,confirm}}>
        {children}
        {picker && picker.choices.map((choice,i) =>
          <PickTarget key={i} choice={choice} index={i} current={picker.at === i ? picker.number : 0}
            hover={number => setPicker({...picker,at:i,number})}
            choose={number => confirm({...picker,at:i,number})} />)}
      </ActivePicker.Provider>
    </OpenPicker.Provider>
  </ReferenceContext.Provider>
}

// The note's right edge stays fixed. Use the blank part of the prescription
// too, stopping before any value, reference, lift or logged set.
function sizeNumbers(host: HTMLElement, strip: HTMLElement) {
  const table = host.querySelector<HTMLElement>('.set-table')
  if (!table) return
  const bounds = table.getBoundingClientRect()
  let end = bounds.left
  for (const field of table.querySelectorAll('input,select,button,small,.actual-chip,.set-numbers > span')) {
    end = Math.max(end, field.getBoundingClientRect().right)
  }
  // Logged sets can overflow their own horizontally scrolling table.
  if (table.scrollWidth > table.clientWidth && table.querySelector('.actual-line')) end = bounds.right
  strip.style.maxWidth = Math.max(0, Math.floor(strip.getBoundingClientRect().right - end - 8)) + 'px'
}

// Keep initial selection local: scrollIntoView here would also move the
// editor to a previous training day that may be entirely off screen.
function revealNumber(strip: HTMLElement) {
  const button = strip.querySelector('[aria-pressed="true"]')
  if (!button) return
  const bounds = strip.getBoundingClientRect()
  const rect = button.getBoundingClientRect()
  if (rect.left < bounds.left) strip.scrollLeft -= Math.ceil(bounds.left - rect.left)
  else if (rect.right > bounds.right) strip.scrollLeft += Math.ceil(rect.right - bounds.right)
}

function PickTarget({choice, index, current, hover, choose}: {
  choice: Candidate; index: number; current: number
  hover: (n:number) => void; choose: (n:number) => void
}) {
  const {root, actuals} = useContext(ReferenceContext)!
  const {target:{row}, segment, first, last} = choice
  const previous = segment === null
  const host = previous ? rowElement(root.current, row.rowKey!) : partElement(root.current, row.rowKey!, segment)
  useLayoutEffect(() => {
    if (!host || !previous) return
    const click = (e: MouseEvent) => {
      if ((e.target as Element).closest('.pick-numbers')) return
      e.stopPropagation()
      choose(last)
    }
    const enter = () => hover(last)
    host.classList.add('pick-previous')
    host.addEventListener('mouseenter', enter)
    host.addEventListener('click', click, true)
    return () => {
      host.classList.remove('pick-previous')
      host.removeEventListener('mouseenter', enter)
      host.removeEventListener('click', click, true)
    }
  }, [host, previous, choose, hover, last])
  const numbers = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const strip = numbers.current
    if (!host || !strip) return
    if (!previous) sizeNumbers(host, strip)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!previous) sizeNumbers(host, strip)
      revealNumber(strip)
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [host, previous])
  useLayoutEffect(() => {
    if (current && numbers.current) revealNumber(numbers.current)
  }, [host, current])
  if (!host) return null
  const logs = previous ? actuals(row) : null
  return createPortal(<>
    {!previous && <div className={'pick-hit' + (current ? ' current' : '')}
      onMouseEnter={() => hover(last)} onClick={e => {e.stopPropagation(); choose(last)}} />}
    <div ref={numbers} className="pick-numbers" data-candidate={index}>
      {Array.from({length:last-first+1}, (_,i) => {
        const n = first + i
        const set = logs?.find(set => set.set_index === n-1)
        const load = set && actualBodyweight(row, set)
        return <button key={n} type="button" tabIndex={-1} aria-pressed={current === n} data-number={n}
          aria-label={nameOf(row)+' '+S.editor.referenceNumber(n)} onMouseEnter={() => hover(n)}
          onClick={e => { e.stopPropagation(); choose(n) }}>{load ?? (set?.weight_kg == null ? n : Number(set.weight_kg))}</button>
      })}
    </div>
  </>, host)
}

export function useReference(row: ExerciseRow | undefined, segment: number, edit?: Edit) {
  const grid = useContext(ReferenceContext)
  const open = useContext(OpenPicker)
  const choices = useMemo(() => grid && row ? referenceChoices(grid.locations,row,segment) : [], [grid,row,segment])
  function pick(field: Field, direct = false) {
    if (!grid || !row?.rowKey || !edit) return
    const source = row.rowKey
    if (direct) {
      requestAnimationFrame(() => focusValue(grid.root.current, {source, segment, field}))
      return
    }
    if (!choices.length) return
    const ref = row.reference
    const existing = ref ? choices.findIndex(c => c.target.row.rowKey === ref.rowKey
      && ref.setNumber >= c.first && ref.setNumber <= c.last) : -1
    const at = existing < 0 ? choices.length - 1 : existing
    open({source, segment, choices, at, edit, field, number:existing < 0 ? choices[at].last : ref!.setNumber})
  }
  return {pick, available:!!choices.length}
}

export type ReferenceControl = ReturnType<typeof useReference> & {segment:number; offset:number}

export function SetReferenceButton({row, control, disabled, field}: {
  row: ExerciseRow; control: ReferenceControl; disabled: boolean; field: Field
}) {
  const grid = useContext(ReferenceContext)
  const active = useContext(ActivePicker)
  const picker = active?.picker
  if (!grid) return null
  const live = picker && picker.source === row.rowKey && picker.segment === control.segment ? picker : null
  const ref = live ? selected(live) : row.reference
  const source = grid.locations.get(row.rowKey!)
  const target = resolveReference(grid.locations, row, control.offset, ref)
  const number = ref && S.editor.referenceNumber(ref.setNumber)
  const otherDay = target && (source?.week !== target.week || source.dow !== target.dow)
  const label = !target ? ref === undefined ? S.editor.legacyTop : ref ? S.editor.repickSet : S.editor.pickSet
    : source === target ? number : <>
      {otherDay && <small>W{target.week}·D{target.dx} </small>}
      <small>{target.index+1}</small>{' '}<span>{nameOf(target.row)}{target.count > 1 && ' · '+number}</span>
    </>
  return <button type="button" data-target-control="" disabled={disabled || !control.available}
    className={'set-reference' + (live ? ' live' : ref !== undefined && !target ? ' bad' : '')}
    onMouseEnter={e => highlightReferences(e.currentTarget,[target?.row.rowKey],true)}
    onMouseLeave={e => highlightReferences(e.currentTarget,[target?.row.rowKey],false)}
    onClick={e => {
      e.stopPropagation()
      if (live) active?.confirm(live)
      else control.pick(field)
    }}>
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M6.5 9.5l3-3M7 4.5l1.3-1.3a3 3 0 014.3 4.3L11.3 8.8M9 11.5l-1.3 1.3a3 3 0 01-4.3-4.3l1.3-1.3"/>
    </svg>{label}{live && <kbd>↵</kbd>}
  </button>
}

export function LiftSelect({row, edit, disabled}: {row: ExerciseRow; edit: Edit; disabled:boolean}) {
  const grid = useContext(ReferenceContext)
  const choice = liftChoice(grid?.index, row)
  if (!choice) return null
  const fixed = choice !== 'select'
  const lift = fixed ? choice : row.pctLift
  const stats = grid?.stats
  const format = (value?:string | null) => value == null ? '—' : Number(value)
  return <select className={'lift-select' + (lift ? '' : ' empty')} data-target-control=""
    aria-label={S.editor.liftBasis} disabled={disabled || fixed} value={lift ?? ''}
    onClick={event => event.stopPropagation()}
    onChange={event => {
      const pctLift = event.currentTarget.value as LiftFamily
      edit(current => ({...current,pctLift}))
      event.currentTarget.closest('.prescription-part')?.querySelector<HTMLInputElement>('input[data-guard-field=intensity]')?.focus({preventScroll:true})
    }}>
    {!lift && <option value="" disabled>{S.editor.pickLift}</option>}
    {(['squat','bench','deadlift'] as const).map(key => <option key={key} value={key}>
      {S.common.liftFamily[key]}{!grid?.template && ` · 1RM ${format(stats?.one_rm?.[key])} · e1RM ${format(stats?.e1rm?.[key]?.value)}`}
    </option>)}
  </select>
}
