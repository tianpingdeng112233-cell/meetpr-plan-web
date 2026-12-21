import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { utils } from 'xlsx'
import type { AIWeek, ImportBlock, SourceCell } from '../../../api/planImports'
import { S } from '../../../i18n/strings'
import { copyText } from '../../onboarding/install'
import type { SheetCell } from './sheets'
import { applyWeekdayAnswers, conflictingDay, weekdayQuestions, type WeekdayQuestion } from './weekdayQuestions'
import './weekday-questions.css'

export function useWeekdayQuestions(source: AIWeek[]) {
  const [answers, setAnswers] = useState(new Map<string, number>())
  const questions = weekdayQuestions(source, answers)
  const pending = questions.filter(q => q.answer === undefined).length
  // Record all covered weeks so a later retry can split or rejoin questions.
  const retained = new Map<string, number>()
  for (const q of questions) {
    if (q.answer !== undefined) for (const m of q.members) retained.set(m.key, q.answer)
  }
  if (answers.size !== retained.size || [...retained].some(([k, v]) => answers.get(k) !== v)) {
    setAnswers(retained)
  }
  function answer(question: WeekdayQuestion, value?: number) {
    const next = new Map(answers)
    for (const { key } of question.members) {
      if (value === undefined) next.delete(key)
      else next.set(key, value)
    }
    setAnswers(next)
  }
  return {
    questions, pending, answer, reset: () => setAnswers(new Map()),
    weeks: applyWeekdayAnswers(source, questions),
  }
}

function scope(numbers: number[]) {
  if (numbers.length > 1 && numbers.at(-1)! - numbers[0] === numbers.length - 1) return `W${numbers[0]}–W${numbers.at(-1)}`
  return numbers.map(n => `W${n}`).join(S.weekdayQuestions.separator)
}

function shortLabel(text: string) {
  return text.replace(/(?:周|週|星期)[一二三四五六日天]$/, '').trim() || text
}

function Quote({ text, plain = false }: { text: string; plain?: boolean }) {
  const t = S.weekdayQuestions
  return <><span className="sr-only">{t.openQuote}</span>{plain ? text : <mark>{text}</mark>}<span className="sr-only">{t.closeQuote}</span></>
}

function QuestionText({ question }: { question: WeekdayQuestion }) {
  const t = S.weekdayQuestions
  const source = question.members[0]
  const label = source.day.label?.text.trim()
  if (!label) return <>{t.noLabel(source.day.day_index)}</>
  const conflict = conflictingDay(source)
  if (!conflict || conflict.weekday === null) {
    const followUp = source.week.days.some(d => d.weekday === null && d.day_index < source.day.day_index)
    return <>{t.before}<Quote text={label} />{t.after(followUp)}</>
  }
  const kept = conflict.label?.text.trim()
  return <>
    <Quote text={kept ? shortLabel(kept) : t.trainingDay(conflict.day_index)} />{t.between}<Quote text={shortLabel(label)} />
    {t.both(S.common.weekdaysMondayFirst[conflict.weekday])}<Quote plain text={shortLabel(label)} />{t.schedule}
  </>
}

function CopyLocation({ location }: { location: string }) {
  const t = S.weekdayQuestions
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 1600)
    return () => clearTimeout(timer)
  }, [message])
  async function copy() {
    try { await copyText(location); setMessage(t.copied(location)) }
    catch { setMessage(t.failed) }
  }
  return <button type="button" aria-live="polite" onClick={copy}>{message || t.copy}</button>
}

function address([row, col]: SourceCell) {
  return utils.encode_col(col - 1) + row
}

function WeekSource({ source, cells, block }: {
  source: WeekdayQuestion['members'][number]
  cells: SheetCell[]
  block?: ImportBlock
}) {
  const { week, day } = source
  const sheet = block?.weeks.find(w => w.index === week.index)?.region.sheet ?? block?.sheets[0]
  const target = day.label?.cell ?? day.exercises[0]?.source_cells?.[0]
  const hit = target && address(target)
  const box = useRef<HTMLDivElement>(null)
  const activeCell = useRef<HTMLTableCellElement>(null)
  useLayoutEffect(() => {
    const container = box.current
    const cell = activeCell.current
    if (!container || !cell) return
    // Leave room for both sticky headers. Only move this sheet, never the dialog.
    const viewport = container.getBoundingClientRect()
    const rect = cell.getBoundingClientRect()
    container.scrollTop += rect.top - viewport.top - 30
    container.scrollLeft += rect.left - viewport.left - 35
  }, [hit, week.index])

  const content = cells.filter(c => c[2].trim())
  const values = new Map(content.map(([r, c, text]) => [address([r, c]), text]))
  const labels = new Set(week.days.flatMap(d => d.label ? [address(d.label.cell)] : []))
  const headings = new Set(content.filter(([, , text]) => /^(组数|組數|sets)$/i.test(text.trim())).map(c => c[0]))
  const rows = [...new Set(content.map(c => c[0]))].sort((a, b) => a - b)
  const cols = [...new Set(content.map(c => c[1]))].sort((a, b) => a - b)
  const t = S.weekdayQuestions
  return <div className="weekday-source">
    {day.label && <div className="weekday-location">{t.location}
      {sheet && <b>{t.sheet(sheet)}</b>}<b>W{week.index + 1} · {hit}</b>
      {sheet && <CopyLocation key={sheet + hit} location={`${sheet}!${hit}`} />}
    </div>}
    <div className="weekday-sheet" ref={box}>
      <table><thead><tr><th />{cols.map(c => <th key={c}>{utils.encode_col(c - 1)}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r} className={headings.has(r) ? 'head' : undefined}><td className="rn">{r}</td>{cols.map(c => {
          const ref = address([r, c])
          return <td key={c} ref={ref === hit ? activeCell : undefined} aria-label={ref}
            className={ref === hit ? 'hit' : labels.has(ref) ? 'day' : undefined}>{values.get(ref)}</td>
        })}</tr>)}</tbody>
      </table>
    </div>
  </div>
}

export function WeekdayQuestions({ state, cellsFor, block }: {
  state: ReturnType<typeof useWeekdayQuestions>
  cellsFor: (index: number) => SheetCell[]
  block?: ImportBlock
}) {
  const { questions, pending, answer } = state
  if (!questions.length) return null
  const t = S.weekdayQuestions
  const days = S.common.weekdaysMondayFirst
  return <div className="weekday-questions">
    <div className="weekday-title" aria-live="polite">{pending ? t.title(pending) : t.done}
      <i aria-hidden="true" className={pending ? '' : 'done'}>{pending || '✓'}</i>
    </div>
    {questions.map(q => {
      const { day } = q.members[0]
      const numbers = q.members.map(m => m.week.index + 1)
      if (q.answer !== undefined) return <div key={q.key} className="weekday-answer">
        <mark>{day.label?.text.trim() || t.trainingDay(day.day_index)}</mark>
        <span className="arrow">→</span><b>{days[q.answer]}</b><span className="scope">{scope(numbers)}</span>
        <button type="button" onClick={() => answer(q)}>{t.edit}</button>
      </div>
      return <div key={q.key} className="weekday-question">
        <p><QuestionText question={q} /></p>
        <WeekSource source={q.members[0]} cells={cellsFor(q.members[0].week.index)} block={block} />
        {numbers.length > 1 && <p className="weekday-scope">{t.scope(scope(numbers.slice(1)))}</p>}
        <div className="weekday-options">{q.options.map((value, i) =>
          <button key={value} type="button" className={i === 0 ? 'suggested' : ''} onClick={() => answer(q, value)}>{days[value]}</button>
        )}</div>
      </div>
    })}
  </div>
}
