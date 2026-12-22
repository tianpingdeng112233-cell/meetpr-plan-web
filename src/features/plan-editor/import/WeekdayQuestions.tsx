import { useState } from 'react'
import { SheetSource } from './SheetSource'
import type { AIWeek, ImportBlock } from '../../../api/planImports'
import { S } from '../../../i18n/strings'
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

export function scope(numbers: number[]) {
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

export function WeekdayCard({ q, state, cellsFor, block }: {
  q: WeekdayQuestion
  state: ReturnType<typeof useWeekdayQuestions>
  cellsFor: (index: number) => SheetCell[]
  block?: ImportBlock
}) {
  const t = S.weekdayQuestions
  const days = S.common.weekdaysMondayFirst
  const { answer } = state
  const { week, day } = q.members[0]
  const target = day.label?.cell ?? day.exercises[0]?.source_cells?.[0]
  const numbers = q.members.map(m => m.week.index + 1)
  if (q.answer !== undefined) return <div key={q.key} className="weekday-answer">
    <mark>{day.label?.text.trim() || t.trainingDay(day.day_index)}</mark>
    <span className="arrow">→</span><b>{days[q.answer]}</b><span className="scope">{scope(numbers)}</span>
    <button type="button" onClick={() => answer(q)}>{t.edit}</button>
  </div>
  return <div key={q.key} className="weekday-question">
    <p><QuestionText question={q} /></p>
    <SheetSource index={week.index} cells={cellsFor(week.index)} block={block} hideLocation={!day.label}
      hits={target ? [target] : []} labels={week.days.flatMap(d => d.label ? [d.label.cell] : [])} />
    {numbers.length > 1 && <p className="weekday-scope">{t.scope(scope(numbers.slice(1)))}</p>}
    <div className="weekday-options">{q.options.map((value, i) =>
      <button key={value} type="button" className={i === 0 ? 'suggested' : ''} onClick={() => answer(q, value)}>{days[value]}</button>
    )}</div>
  </div>
}
