import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ApiException } from '../../../api/client'
import { getCoachMeetResults, type CoachMeetResults } from '../../../api/meetResults'
import { fmt, S } from '../../../i18n/strings'
import { kg, singleLiftLabel } from '../../workspace/WorkspaceCommon'

interface MeetContextValue {
  data: CoachMeetResults | null
  loadFailed: boolean
  retry: () => void
}

const MeetResultsContext = createContext<MeetContextValue | null>(null)
const unavailable = (error: unknown) => error instanceof ApiException && error.status === 404

/** Shared by the current and previous cycle's history rails for this student. */
export function CoachMeetResultsProvider({ studentId, children }: {
  studentId?: string
  children: ReactNode
}) {
  const [data, setData] = useState<CoachMeetResults | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!studentId) return
    let current = true
    setLoadFailed(false)
    getCoachMeetResults(studentId).then(results => { if (current) setData(results) })
      .catch(error => {
        if (current) { setData(null); setLoadFailed(!unavailable(error)) }
      })
    return () => { current = false }
  }, [studentId, attempt])

  return <MeetResultsContext.Provider value={studentId ? {
    data, loadFailed, retry: () => setAttempt(n => n + 1),
  } : null}>{children}</MeetResultsContext.Provider>
}

const monthDay = (date: string) => date.slice(5).replace('-', '/')

export function MeetResultsList() {
  const context = useContext(MeetResultsContext)
  const copy = S.stats.meetResults
  if (context?.loadFailed) return <p role="alert">{copy.loadFailed} <button type="button" onClick={context.retry}>{S.common.retry}</button></p>
  const results = context?.data
  if (!results?.items.length) return null
  return <section className="rail-meets" aria-label={copy.title}>
    <header><b>{copy.title}</b><span>{copy.count(results.items.length)}</span></header>
    <ul>{results.items.map(meet => {
      const label = singleLiftLabel(meet.event)
      // Only absent fields fall back to the legacy scores. A null result means no score.
      const { result_kg = meet.total_kg, result_gl = meet.gl_points } = meet
      return <li key={meet.id}>
        <time dateTime={meet.meet_date} title={meet.meet_date}>{monthDay(meet.meet_date)}</time>
        <span>{meet.name}{meet.place != null && ` · ${copy.place(meet.place)}`}
          {label && <span className="rail-meet-event">{label}</span>}
        </span>
        <b>{kg(result_kg)}</b>
        {meet.event !== 'deadlift' && result_gl != null &&
          <small>GL {meet.result_gl === undefined ? kg(result_gl) : fmt.decimal(Number(result_gl), 2)}</small>}
      </li>
    })}</ul>
  </section>
}
