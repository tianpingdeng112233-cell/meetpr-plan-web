import { useState } from 'react'
import type { ImportBlock, SourceCell } from '../../../api/planImports'
import { fmt, S } from '../../../i18n/strings'
import { isValidIntensityValue, isValidWeight, isValidReps } from '../inputGuard'
import type { SheetCell, SheetRegion } from './sheets'
import { SheetSource, address } from './SheetSource'
import { scope, WeekdayCard, type useWeekdayQuestions } from './WeekdayQuestions.tsx'
import type { ExerciseIndex } from '../exerciseIndex'
import { segmentText, type Answer, type ExerciseQuestion, type IntensityKind, type Place } from './importQuestions'
import { RecoveryCard, type RecoveryState } from './RecoveryCard'
import './import-questions.css'

interface SourceProps {
  cellsFor: (index: number, region?: SheetRegion) => SheetCell[]
  labelsFor?: (index: number) => SourceCell[]
  block?: ImportBlock
}
function Locations({ places, at, jump, ...source }: SourceProps & {
  places: Place[]; at: number; jump: (i: number) => void
}) {
  const place = places[at] ?? places[0]
  const tabs = places.length > 1 && <span className="weeks">{places.map((m, i) =>
    <button type="button" key={m.key} aria-pressed={m === place} onClick={() => jump(i)}>
      W{m.index + 1}{places.some(other => other !== m && other.index === m.index) && m.hits[0] && ' · ' + address(m.hits[0])}
    </button>)}</span>
  const cells = source.cellsFor(place.index)
  return <SheetSource index={place.index} cells={cells} labels={source.labelsFor?.(place.index)}
    target={cells.length ? [cells[0][0], cells[0][1]] : undefined} hits={place.hits} tabs={tabs} block={source.block} />
}

interface QuestionProps extends SourceProps {
  noBlank?: boolean
  exerciseIndex: ExerciseIndex
  weekday: Omit<ReturnType<typeof useWeekdayQuestions>, 'reset'>
  exercises: ExerciseQuestion[]
  onAnswer: (q: ExerciseQuestion, values?: Answer[]) => void
  recovery: RecoveryState
  pending: number
}
export function ImportQuestions({ noBlank, weekday, exercises, onAnswer, pending, recovery, ...source }: QuestionProps) {
  const t = S.weekdayQuestions
  const labelsFor = (index: number) =>
    weekday.weeks.find(w => w.index === index)?.days.flatMap(d => d.label ? [d.label.cell] : []) ?? []
  const cards = [
    ...weekday.questions.map(q => {
      const { week, day } = q.members[0]
      return { index: week.index, row: day.label?.cell[0] ?? day.exercises[0]?.source_cells?.[0]?.[0] ?? 0,
        card: <WeekdayCard key={q.key} q={q} state={weekday} {...source} /> }
    }),
    ...recovery.questions.map(q => ({ index: q.indexes[0], row: q.days[0]?.label?.cell[0] ?? q.evidence?.cell[0] ?? 0,
      card: <RecoveryCard key={q.reason + q.indexes.join(',')} q={q} state={recovery} cellsFor={source.cellsFor} fileBlock={source.block} /> })),
    ...exercises.map(q => ({ index: q.members[0].index, row: q.members[0].hits[0]?.[0] ?? 0,
      card: <ExerciseCard noBlank={noBlank} key={q.members[0].key} q={q} answer={values => onAnswer(q, values)}
        labelsFor={labelsFor} {...source} /> })),
  ]
  if (!cards.length) return null
  return <div className="weekday-questions">
    <div className="weekday-title" aria-live="polite">{pending ? t.title(pending) : t.done}
      <i aria-hidden="true" className={pending ? '' : 'done'}>{pending || '✓'}</i>
    </div>
    {cards.sort((a,b) => a.index - b.index || a.row - b.row).map(c => c.card)}
  </div>
}

type Option = Answer & { label: string; hint?: string }
function describe(members: ExerciseQuestion['members'], at = 0) {
  const { name, prompt: p } = members[at] ?? members[0]
  const t = S.importQuestions
  const options: Option[] = []
  let short = name
  let question: React.ReactNode
  let unit = ''
  switch (p.kind) {
    case 'name':
      short = p.raw
      question = <><mark>{short}</mark>{p.other ? t.other : t.missingName}</>
      break
    case 'sets':
      question = <><mark>{name}</mark>{t.sets}</>
      unit = S.common.sets
      for (let n = 1; n <= 6; n++) options.push({ choice: 'fill', value: String(n), label: t.count(n) })
      break
    case 'warmup':
      question = <><mark>{name}</mark>{t.warmup}</>
      options.push({ choice: 'skip', label: t.warm })
      break
    case 'merged':
      short = p.names.join(S.weekdayQuestions.separator)
      question = <><mark>{p.names[0]}</mark>{t.and}<mark>{p.names[1]}</mark>{t.merged}</>
      options.push({ choice: 'both', label: t.two }, { choice: 'first', label: t.one, hint: t.noteSecond })
      break
    case 'segments':
      question = <><mark>{name}</mark>{t.lists}{p.segments.map(segmentText).join(t.and)}{t.segments(p.segments.length)}</>
      options.push({ choice: 'both', label: t.all(p.segments.length) }, { choice: 'first', label: t.first, hint: t.noteRest })
      break
    case 'field': {
      const multiple = new Set(members.map(m => m.name)).size > 1
      short = p.text || name
      question = <>{multiple ? t.countExercises(members.length) : <mark>{name}</mark>}{t.of}{S.sheetImport.groupFields[p.field]}
        {p.text ? <>{t.written}<mark>{p.text}</mark></> : t.missing}{t.ask[p.field]}</>
      if (p.field === 'weight') unit = 'kg'
      if (p.field === 'reps') {
        unit = S.common.reps
        options.push({ choice: 'failure', label: t.failure })
      } else options.push({ choice: 'none', label: p.field === 'weight' ? t.noWeight : t.noIntensity, hint: t.note })
      break
    }
    case 'mismatch': {
      const weight = p.track === 'weight'
      unit = weight ? 'kg' : p.mode === 'pct' ? '%' : p.mode.toUpperCase()
      const track = t.track[weight ? 'weight' : p.mode]
      if (p.got < p.sets) {
        const num = Array.from({ length: p.sets - p.got }, (_, i) => i + p.got + 1).join(S.weekdayQuestions.separator)
        short += ' ' + t.nth(num)
        question = <><mark>{name}</mark>{t.short(p.sets, p.got, track, num, weight)}</>
        options.push({ choice: 'repeat', label: t.repeat(p.got, p.sets - p.got > 1) }, { choice: 'resize', label: t.only(p.got) })
      } else {
        question = <><mark>{name}</mark>{t.excess(p.sets, p.got, track)}</>
        options.push({ choice: 'resize', label: t.doSets(p.got) }, { choice: 'trim', label: t.remove(p.sets, p.values.slice(p.sets).join('/')) })
      }
    }
  }
  return { short, question, unit, options }
}

function answerText(q: ExerciseQuestion) {
  const a = q.members[0].answer!
  const { unit, options } = describe(q.members)
  const t = S.importQuestions
  if (a.choice === 'blank') return t.blank
  if (a.choice === 'skip') return q.members[0].prompt.kind === 'warmup' ? t.warm : t.skip
  if (a.choice !== 'fill') return options.find(o => o.choice === a.choice)?.label
  if (a.reps) return `${t.train} ${a.value}×${a.reps}`
  if (a.mode) return a.mode === 'pct' ? a.value + '%' : a.mode.toUpperCase() + ' ' + a.value
  const value = q.members[0].prompt.kind === 'mismatch' ? q.members.map(m => m.answer?.value).join(' / ') : a.value
  return [value, unit].filter(Boolean).join(' ')
}

function ExerciseCard({ noBlank, q, answer, exerciseIndex, ...source }: SourceProps & {
  noBlank?: boolean; q: ExerciseQuestion; answer: (value?: Answer[]) => void; exerciseIndex: ExerciseIndex
}) {
  const { members } = q
  const { prompt: p, answer: done } = members[0]
  const t = S.importQuestions
  const [at, jump] = useState(0)
  const { question, short, unit, options } = describe(members, at)
  const [train, setTrain] = useState(!!done?.reps)
  const [mode, setMode] = useState<IntensityKind>(done?.mode ?? 'rpe')
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries([
    ...members.map(m => [m.key, m.answer?.value ?? '']), ['reps', done?.reps ?? ''],
  ]))
  if (done) return <div className="weekday-answer import-answer">
    <mark>{short}</mark><span className="arrow">→</span><b>{answerText(q)}</b>
    <span className="scope">{scope([...new Set(members.map(m => m.index + 1))])}</span>
    <button type="button" onClick={() => answer()}>{S.weekdayQuestions.edit}</button>
  </div>
  const choose = (a: Answer) => answer(members.map(() => a))
  const wide = p.kind === 'mismatch'
  const intensity = p.kind === 'field' && p.field === 'intensity'
  const keys = wide ? members.map(m => m.key) : train ? [members[0].key, 'reps'] : [members[0].key]
  const values = keys.map(k => draft[k]?.trim() ?? '')
  const valid = (v: string, i: number) => {
    if (p.kind === 'name') return !!v
    if (p.kind === 'mismatch') {
      const parts = v.split('/')
      return parts.length === p.sets - p.got && parts.every(s => p.track === 'weight' ? isValidWeight(s) : isValidIntensityValue(p.mode, s))
    }
    if (p.kind === 'field') return intensity ? isValidIntensityValue(mode, v) : p.field === 'weight' ? isValidWeight(v) : isValidReps(v)
    if (i === 1) return isValidReps(v)
    return /^\d+$/.test(v) && +v > 0 && +v <= 20
  }
  const ok = values.every(valid)
  function submit() {
    if (!ok) return
    answer(members.map((_, i) => ({
      choice: 'fill', value: values[wide ? i : 0], mode: intensity ? mode : undefined, reps: train ? values[1] : undefined,
    })))
  }
  function input(i: number, label = t.fill) {
    const key = keys[i]
    return <input aria-label={label} autoComplete="off" value={draft[key] ?? ''} aria-invalid={!!values[i] && !valid(values[i], i)}
      className={p.kind === 'name' ? 'name' : undefined} autoFocus={train && i === 0}
      placeholder={p.kind === 'sets' ? t.custom : p.kind === 'name' ? t.name : undefined}
      onFocus={() => wide && jump(i)} onChange={e => setDraft({ ...draft, [key]: e.target.value })}
      onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit() }} />
  }
  const editable = wide ? p.got < p.sets : p.kind === 'warmup' ? train : p.kind !== 'merged' && p.kind !== 'segments'
  const hits = p.kind === 'name' && values[0] ? exerciseIndex.search(values[0], 5) : []
  return <div className="weekday-question import-question">
    <p>{question}</p>
    <Locations places={members} at={at} jump={jump} {...source} />
    <div className="answers">
      {options.map(({ label, hint, ...a }) => <button type="button" className={p.kind === 'sets' ? 'opt n' : 'opt'} key={label}
        onClick={() => { if (a.value) setDraft({ ...draft, [keys[0]]: a.value }); choose(a) }}>
        {label}{hint && <em>{hint}</em>}
      </button>)}
      {p.kind === 'warmup' && <button type="button" className="opt" aria-expanded={train} onClick={() => setTrain(!train)}>{t.train}</button>}
      {editable && <div className={wide ? 'own wide' : 'own'}>
        {intensity && <select aria-label={t.mode} value={mode} onChange={e => setMode(e.target.value as IntensityKind)}>
          <option value="rpe">RPE</option><option value="rir">RIR</option><option value="pct">%</option>
        </select>}
        {wide ? <div className="wks">{members.map((m,i) => <label className="wk" key={m.key}>W{m.index + 1}
          <span>{m.prompt.kind === 'mismatch' && m.prompt.values.join('/')}/</span>{input(i)}
        </label>)}</div> : train ? <>{t.do}{input(0,t.setCount)}{S.common.sets} ×{input(1,S.sheetImport.groupFields.reps)}{S.common.reps}</> : input(0)}
        {unit && <span>{unit}</span>}<button type="button" className="ok" disabled={!ok} onClick={submit}>{t.ok}</button>
        {!!hits.length && <div className="menu">{hits.map(hit =>
          <button type="button" key={hit.id} onClick={() => {
            setDraft({ [keys[0]]: hit.name })
            choose({ choice: 'fill', value: hit.name })
          }}>{fmt.exerciseName(hit)}</button>)}</div>}
      </div>}
    </div>
    {p.kind !== 'warmup' && <div className="later">
      {!noBlank && <button type="button" onClick={() => choose({ choice: 'blank' })}>{t.blank}</button>}
      <button type="button" onClick={() => choose({ choice: 'skip' })}>{t.skip}</button>
    </div>}
  </div>
}
