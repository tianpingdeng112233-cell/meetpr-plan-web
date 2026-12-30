import { useState } from 'react'
import { S } from '../../../../i18n/strings'
import type { ExerciseIndex } from '../../exerciseIndex'
import { ImportQuestions } from '../ImportQuestions.tsx'
import { defaultImportWeekdays } from '../aiWeeks'
import type { Group, Row } from './groups'
import type { BatchQueue } from './queue'
import { blankAllowed } from './plan'

export function BatchQuestions({ row, queue, index }: { row: Row; queue: BatchQueue; index: ExerciseIndex }) {
  const p = row.part!,
    r = row.detail!
  const noBlank = !blankAllowed(p, r, !!row.bound)
  return (
    <div className="batch-questions">
      <ImportQuestions
        exerciseIndex={index}
        block={p.block}
        cellsFor={r.cellsFor}
        pending={row.pending}
        noBlank={noBlank}
        weekday={{
          ...r.weekday,
          answer: (q, value) => queue.weekday(p.id, q, value),
        }}
        exercises={row.start ? r.questions : []}
        onAnswer={(q, values) => queue.answer(p.id, q, values)}
        recovery={{
          // Unread days can wait for the date. Whole weeks decide how long the plan is.
          questions: row.start ? r.recovery : r.recovery.filter((q) => q.reason !== 'days'),
          noBlank,
          block: p.block,
          reading: new Set(p.retries?.flatMap((x) => x.indexes)),
          limit: !!p.limit,
          regions: p.regions,
          recover: (q, action) => queue.recover(p.id, q, action),
        }}
      />
    </div>
  )
}
export function DateQuestion({ group, queue }: { group: Group; queue: BatchQueue }) {
  const t = S.batch
  const [id, setId] = useState('')
  const [date, setDate] = useState('')
  const [selected, setSelected] = useState<number[]>()
  const last = group.dates.find((d) => d.id === id) ?? group.dates.at(-1)!
  const days = last.days.length ? last.days : (selected ?? defaultImportWeekdays(last.count))
  const multiple = new Set(group.dates.map((d) => d.fileId)).size > 1
  return (
    <div className="batch-date" data-answer="">
      <p>
        {t.ask}{' '}
        {multiple ? (
          <select
            aria-label={t.recent}
            value={last.id}
            onChange={(e) => {
              setId(e.target.value)
              setSelected(undefined)
            }}
          >
            {group.dates.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} · {d.filename}
              </option>
            ))}
          </select>
        ) : (
          <mark>{last.name}</mark>
        )}{' '}
        {t.when}
        {last.days.length ? t.dateOnly : t.days}
      </p>
      <input type="date" aria-label={t.first} value={date} onChange={(e) => setDate(e.target.value)} />
      {!last.days.length && (
        <div>
          {S.common.weekdaysMondayFirst.map((label, i) => (
            <button
              key={i}
              className="bi-btn"
              aria-pressed={days.includes(i)}
              onClick={() => setSelected(days.includes(i) ? days.filter((d) => d !== i) : [...days, i].sort())}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <button
        className="bi-btn primary"
        disabled={!date || days.length !== last.count}
        onClick={() => queue.date(group, last.id, date, days)}
      >
        {t.ok}
      </button>
    </div>
  )
}
