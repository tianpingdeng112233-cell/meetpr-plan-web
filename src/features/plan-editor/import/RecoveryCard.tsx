import { useState } from 'react'
import { utils } from 'xlsx'
import type { ImportBlock, SheetAxis, SourceCell } from '../../../api/planImports'
import { S } from '../../../i18n/strings'
import type { SheetCell, SheetRegion } from './sheets'
import { SheetSource } from './SheetSource'
import { scope } from './WeekdayQuestions.tsx'
import { dayName, sourceBounds, type Recovery, type RecoveryAction } from './weekRecovery'

export interface RecoveryState {
  questions: Recovery[]
  block: ImportBlock
  reading: Set<number>
  regions: Record<number, SheetRegion>
  limit: boolean
  noBlank?: boolean
  recover: (q: Recovery, action: RecoveryAction) => void
}

function coordinates(text: string, axis: SheetAxis, bounds: SheetRegion) {
  const parts = text.trim().toUpperCase().split(/\s*[/,，、]\s*|\s+/)
  const row = axis === 'row'
  if (!parts.every(v => row ? /^\d+$/.test(v) : /^[A-Z]+$/.test(v))) return []
  const numbers = parts.map(v => row ? Number(v) : utils.decode_col(v) + 1)
  return numbers.length <= 7 && numbers.every((v,i) =>
    v >= (row ? bounds.r1 : bounds.c1) && v <= (row ? bounds.r2 : bounds.c2) && (!i || v > numbers[i-1]))
    ? numbers : []
}

function RangeLocation({ indexes, block, file }: { indexes: number[]; block: ImportBlock; file: boolean }) {
  const ranges: { sheet: string; start: number; end: number; weeks: number[] }[] = []
  for (const i of indexes) {
    const { sheet, current } = sourceBounds(block, i)
    const last = ranges.at(-1)
    if (last && last.sheet === sheet && last.weeks.at(-1) === i && last.start < current.r1) {
      last.weeks.push(i+1)
      last.end = current.r2
    } else ranges.push({ sheet, start: current.r1, end: current.r2, weeks: [i+1] })
  }
  return <div className="weekday-location">{S.weekdayQuestions.location}
    {ranges.map(r => <span className="range-location" key={r.weeks[0]}>
      {file && <b>{S.weekdayQuestions.sheet(r.sheet)}</b>}
      <b>{scope(r.weeks)} · {r.start}–{r.end} {S.importQuestions.row}</b>
    </span>)}
  </div>
}

export function RecoveryCard({ q, state, cellsFor, fileBlock }: {
  q: Recovery
  state: RecoveryState
  cellsFor: (index: number, region?: SheetRegion) => SheetCell[]
  fileBlock?: ImportBlock
}) {
  const t = S.importQuestions
  const index = q.indexes[0]
  const bounds = sourceBounds(state.block, index)
  const current = state.regions[index] ?? bounds.current
  const [axis,setAxis] = useState(bounds.axis)
  const [start,setStart] = useState('')
  const [end,setEnd] = useState('')
  const region = q.reason === 'REGION_SUSPECT'
  const pick = region || q.reason === 'DAYS_UNCLEAR'
  const days = q.reason === 'days'
  const service = q.reason === 'SERVICE_UNAVAILABLE'
  const many = q.days.length > 1
  const blank = days ? t.blankDay(many) : t.blankWeek(q.indexes.length)
  const skip = days ? t.skipDay(many) : t.skipWeek(q.indexes.length)
  const week = q.indexes.map(i => 'W'+(i+1)).join(S.weekdayQuestions.separator)
  const names = q.days.map(dayName).join(S.weekdayQuestions.separator)
  const busy = q.indexes.some(i => state.reading.has(i))
  const answer = (a: RecoveryAction) => state.recover(q, a)
  if (q.decision || busy) return <div className="weekday-answer import-answer" aria-live="polite">
    <mark>{week} {names}</mark><span className="arrow">→</span>
    {busy ? <span>{t.reading}</span> : <><b>{q.decision === 'skip' ? skip : blank}</b>
      <button type="button" onClick={() => answer(undefined)}>{S.weekdayQuestions.edit}</button></>}
  </div>
  const area = region ? bounds.around : current
  const row = axis === 'row'
  const unit = row ? t.row : t.col
  const starts = coordinates(start,axis,area)
  const ends = coordinates(end,axis,area)
  const from = starts[0], to = ends[0]
  const valid = region ? starts.length === 1 && ends.length === 1 && from <= to : starts.length > 0
  const selected = region ? [from, to].filter(Boolean) : starts
  function toggle(next: SheetAxis, n: number) {
    const format = (v: number) => next === 'row' ? String(v) : utils.encode_col(v-1)
    setAxis(next)
    if (region) {
      if (axis !== next || !from || end || n < from) { setStart(format(n)); setEnd('') }
      else setEnd(format(n))
    } else {
      const prev = next === axis ? starts : []
      if (prev.length === 7 && !prev.includes(n)) return
      const values = prev.includes(n) ? prev.filter(v => v !== n) : [...prev,n].sort((a,b) => a-b)
      setStart(values.map(format).join('/'))
    }
  }
  function submit() {
    if (!valid) return
    answer(region ? { region: row ? { ...current, r1: from, r2: to } : { ...current, c1: from, c2: to } }
      : { day_starts: { axis, at: starts } })
  }
  function question() {
    if (region) return <>{q.evidence ? <>{t.contains(week)}<mark>{q.evidence.text}</mark></> : t.suspect(week)}{t.range(week,unit)}</>
    if (pick) return t.days(week,unit)
    if (service) return t.unavailable + week + t.unread(q.indexes.length)
    if (!days) return t.empty(week)
    const partial = q.days.filter(d => d.failed === 'INCOMPLETE').map(dayName).join(S.weekdayQuestions.separator)
    const unavailable = q.days.filter(d => d.failed === 'SERVICE_UNAVAILABLE').map(dayName).join(S.weekdayQuestions.separator)
    if (partial && unavailable) return <>{week}{t.dayOf}<mark>{partial}</mark>{t.half}{t.unavailable}<mark>{unavailable}</mark>{t.unread()}</>
    return <>{!partial && t.unavailable}{week}{t.dayOf}<mark>{names}</mark>{partial ? t.incomplete : t.unread()}</>
  }
  const limited = state.limit && (pick || days || service)
  const hits = q.evidence ? [q.evidence.cell] : q.days.flatMap(d => d.label ? [d.label.cell] : [])
  const cells = service ? [] : cellsFor(index, area)
  const first = region ? cellsFor(index)[0] : cells[0]
  const target: SourceCell = first ? [first[0],first[1]] : [current.r1,current.c1]
  const options = <>
    {!(state.noBlank && q.reason !== 'EMPTY_WEEK') && <button type="button" className={pick ? undefined : 'opt'} onClick={() => answer('blank')}>{blank}</button>}
    <button type="button" className={pick ? undefined : 'opt'} onClick={() => answer('skip')}>{skip}</button>
  </>
  return <div className="weekday-question import-question">
    <p>{question()}</p>
    {service ? <RangeLocation indexes={q.indexes} block={state.block} file={!!fileBlock} /> :
      <SheetSource index={index} cells={cells} block={fileBlock} hits={hits} target={target}
        pick={pick && !limited ? { axis, selected, range: region, toggle } : undefined} />}
    {limited && <span role="status">{t.limit}</span>}
    {pick && !limited && <div className="answers">
      <div className="own" onKeyDown={e => {
        if (e.target instanceof HTMLInputElement && e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
      }}>
        {region ? t.from : t.begin}
        <input className={region ? '' : 'starts'} aria-label={region ? t.start(unit) : t.starts(unit)}
          placeholder={region ? '' : row ? t.rowsHint : t.colsHint} value={start}
          aria-invalid={!!start && (!starts.length || region && (starts.length > 1 || from > to))}
          onChange={e => setStart(e.target.value)} />
        {unit}
        {region && <>{t.to}<input aria-label={t.end(unit)} value={end}
          aria-invalid={!!end && (ends.length !== 1 || from > to)} onChange={e => setEnd(e.target.value)} />{unit}</>}
        <button type="button" className="ok" disabled={!valid} onClick={submit}>{t.ok}</button>
      </div>
    </div>}
    {pick ? <div className="later">{options}</div> : <div className="answers">
      {!limited && (days || service) && <button type="button" className="opt"
        onClick={() => answer(days ? { only_days: q.days.map(d => d.day_index) } : {})}>{days ? t.retryDay(many) : t.retry}</button>}
      {options}
    </div>}
  </div>
}
