import { planTemplates } from '../../../api/planTemplates'
import { useCallback, useEffect, useRef, useState, type DOMAttributes, type RefObject } from 'react'
import type { PlanTemplate, PlanTemplateSummary } from '../../../api/types'
import { fmt, S } from '../../../i18n/strings'
import { type BlockLayout, isBlockTrainingDay } from '../blockGridModel'
import type { ExerciseIndex } from '../exerciseIndex'
import { countImportDoubts } from '../import/doubts'
import { placeTemplate, templatePlacement, toggleTemplateWeek, type WeekRange } from '../planTemplates'
import type { DayCol, Week } from '../types'
import type { EditTemplate, TemplateNotice, TemplateShelfProps } from './TemplateShelf'

export function useTemplatePlacement({weeks, startDate, readOnly, hasRecords, grid, index, layout, name, coachId,
  onEdit, commit, openRail}: {
  weeks: Week[]; startDate: string | null; readOnly: boolean; hasRecords: (day: DayCol) => boolean
  grid: RefObject<HTMLDivElement>; index?: ExerciseIndex | null; layout: BlockLayout; name: string; coachId?: string
  onEdit?: EditTemplate; commit: (next: Week[]) => () => void; openRail: () => void
}) {
  const [selecting, setSelecting] = useState(false)
  const [range, setRange] = useState<WeekRange | null>(null)
  const [preview, setPreview] = useState<{start:number; item:Pick<PlanTemplateSummary, 'weeks_count' | 'name'>} | null>(null)
  const [pick, setPick] = useState<PlanTemplate | null>(null)
  const [extend, setExtend] = useState<{start:number; item:PlanTemplate} | null>(null)
  const [notice, setNotice] = useState<TemplateNotice | null>(null)
  const [revision, setRevision] = useState(0)
  const serial = useRef(0)
  const [request, setRequest] = useState(0)
  const stopPick = () => { setPick(null); setPreview(null) }
  const begin = () => { stopPick(); setRange([1,weeks.length]); setSelecting(true); setRequest(n=>n+1); openRail() }
  const cancel = () => {setSelecting(false); setRange(null)}
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 10000)
    return () => clearTimeout(timer)
  }, [notice])
  const apply = (start: number, item:PlanTemplate, approvedEnd?: number) => {
    const placement = templatePlacement(weeks,item.weeks_count,start,hasRecords)
    setExtend(null)
    if (!placement.allowed || readOnly) return
    if (placement.extraWeeks && approvedEnd !== placement.end) {setExtend({start,item}); return}
    const catalog = {get: (id:string) => {
      const ex = index?.namesById(id)
      return ex ? {name:ex.name,nameEn:ex.name_en,custom:!!ex.created_by_coach_id} : undefined
    }}
    const result = placeTemplate(item.content,weeks,start,{catalog,startDate,hasRecords,rowPrefix:`placed-${Date.now()}-${++serial.current}`})
    const undo = commit(result.weeks)
    const old = weeks.slice(start-1, placement.end)
    const next = result.weeks.slice(start-1, placement.end)
    const counts = (span: Week[]) => [...new Set(span.map(w=>w.days.filter(isBlockTrainingDay).length))].join('/')
    const from = counts(old), to = counts(next), doubts = countImportDoubts(next)
    setNotice({text:S.block.templateReplaced(`W${start}–W${placement.end}`),
      detail:[from !== to && S.block.templateDaysChange(from,to), doubts > 0 && S.block.templateReview(doubts)].filter(Boolean).join(' · '),
      undo: () => {undo(); setNotice(null)},
    })
  }
  useEffect(() => {
    if (!pick) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      stopPick()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [pick])

  const weekSlot = (target: EventTarget | null) => {
    const slot = target instanceof Element ? target.closest<HTMLElement>('[data-week-slot]') : null
    return slot && grid.current?.contains(slot) ? slot : null
  }
  const canPlace = useCallback((start: number, count: number) =>
    !readOnly && templatePlacement(weeks, count, start, hasRecords).allowed, [weeks, hasRecords, readOnly])
  const demoTarget = useCallback((count: number) => {
    for (const slot of grid.current?.querySelectorAll<HTMLElement>('[data-week-slot]') ?? []) {
      const week = Number(slot.dataset.wnum)
      if (!canPlace(week, count)) continue
      const cell = slot.querySelector<HTMLElement>('.block-cell:not(.is-rest)') ?? slot.querySelector<HTMLElement>('.block-week-label')
      if (cell) return {week, cell}
    }
    return null
  }, [canPlace, grid])
  const pickEvents: DOMAttributes<HTMLDivElement> | undefined = pick ? {
    onPointerOverCapture: event => {
      const start = Number(weekSlot(event.target)?.dataset.wnum)
      setPreview(canPlace(start, pick.weeks_count) ? {start, item:pick} : null)
    },
    onPointerLeave: () => setPreview(null),
    onPointerDownCapture: event => { if (weekSlot(event.target)) event.stopPropagation() },
    onMouseDownCapture: event => { if (weekSlot(event.target)) event.stopPropagation() },
    onClickCapture: event => {
      const slot = weekSlot(event.target)
      if (!slot) return
      event.preventDefault()
      event.stopPropagation()
      const start = Number(slot.dataset.wnum)
      if (!canPlace(start, pick.weeks_count)) return
      stopPick()
      apply(start, pick)
    },
  } : undefined
  const shelf: TemplateShelfProps | undefined = onEdit && {
    name, weeks, layout, coachId, startDate, onEdit, onNotice:setNotice, begin, cancel, selecting, range, revision,
    deleted: snapshot => {
      setRevision(value => value + 1)
      let consumed = false
      const restore = async () => {
        if (consumed) return
        consumed = true
        try {
          const restored = await planTemplates.create(snapshot)
          setRevision(v => v+1)
          setNotice({text:S.block.templateSaved(restored.name,restored.weeks_count)})
        } catch {
          consumed = false
          setNotice({text:S.block.templateFailed, undo:restore})
        }
      }
      setNotice({text:S.block.templateDeleted(snapshot.name), undo:restore})
    },
    onPick: readOnly ? undefined : item => {
      setPreview(null)
      setPick(item)
      if (item) cancel()
    },
    demoTarget,
    exerciseName: id => {const ex = index?.namesById(id); return ex ? fmt.exerciseName(ex) : id},
    weekAt: (x,y,count) => {
      const slot = weekSlot(document.elementFromPoint(x,y))
      if (!slot) return null
      const w = Number(slot.dataset.wnum)
      return canPlace(w,count) ? w : null
    },
    onHover: (start,item) => setPreview(start != null && item ? {start,item} : null), onDrop:apply,
  }
  const end = extend && extend.start+extend.item.weeks_count-1
  const highlighted: WeekRange | null = preview && [preview.start, preview.start+preview.item.weeks_count-1]
  return { shelf, pickEvents, request, begin, cancel, range, highlighted,
    weekControl: selecting ? (w:Week) => <input type="checkbox" aria-label={`W${w.num}`}
      checked={!!range && w.num>=range[0] && w.num<=range[1]} onChange={() => setRange(r => toggleTemplateWeek(r,w.num))}/> : undefined,
    overlays: <>
      {(preview || pick) && <div className="template-placement-bar" role="status">
        {preview && highlighted ? S.block.templateReplacing(`W${highlighted[0]}–W${highlighted[1]}`,preview.item.name)
          : pick && S.block.templatePickWeek(pick.name)}
        {pick && <button onClick={stopPick}>{S.common.cancel}</button>}
      </div>}
      {extend && end && <div className="template-mask"><section role="dialog" aria-modal="true" aria-label={S.block.templateExtend(end-weeks.length)}>
        <strong>{S.block.templateExtend(end-weeks.length)}</strong>
        <div className="template-week-strip">{Array.from({length:end}, (_,i) => <span key={i} data-filled={i+1>=extend.start || undefined} data-new={i>=weeks.length || undefined}>W{i+1}</span>)}</div>
        <footer><button onClick={() => setExtend(null)}>{S.common.cancel}</button><button className="template-primary" onClick={() => apply(extend.start,extend.item,end)}>{S.block.templatePlace(end)}</button></footer>
      </section></div>}
      {notice && <div role="status" className="template-toast">{notice.text} <small>{notice.detail}</small>
        {notice.undo && <button onClick={notice.undo}>{S.block.templateUndo}</button>}</div>}
    </>,
  }
}
