import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ApiException } from '../../../api/client'
import { getCoachMeetResults, resolveOneRmPrompt, type CoachMeetResults, type PromptAction, type TrainingOneRm } from '../../../api/meetResults'
import { fmt, S } from '../../../i18n/strings'
import { kg, singleLiftLabel } from '../../workspace/WorkspaceCommon'

type MeetPrompt = NonNullable<CoachMeetResults['one_rm_prompt']>
interface MeetContextValue {
  data: CoachMeetResults | null
  loadFailed: boolean
  retry: () => void
  saving: boolean
  saveFailed: boolean
  resolve: (action: PromptAction) => Promise<void>
}

const MeetResultsContext = createContext<MeetContextValue | null>(null)
const unavailable = (error: unknown) => error instanceof ApiException && error.status === 404

/** Shared by the current and previous cycle's history rails for this student. */
export function CoachMeetResultsProvider({ studentId, children, onAdopted, reload = 0, busy = false }: {
  studentId?: string
  children: ReactNode
  onAdopted: (studentId: string, values: TrainingOneRm | null) => void
  /** A training 1RM typed in the profile is on its way to the server: the prompt is about to change. */
  busy?: boolean
  /** Bump after this athlete's training 1RM changed elsewhere: the prompt compares against it. */
  reload?: number
}) {
  const [data, setData] = useState<CoachMeetResults | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // While the list is being read again its prompt may be out of date: hold it.
  const [loading, setLoading] = useState(false)
  // Counts the answers given here. A read that began before one must not put
  // the answered prompt back.
  const answers = useRef(0)
  useEffect(() => {
    if (!studentId) return
    let current = true
    const answered = answers.current
    const fresh = () => current && answers.current === answered
    setLoadFailed(false)
    setSaveFailed(false)
    setLoading(true)
    getCoachMeetResults(studentId).then(results => { if (fresh()) setData(results) })
      .catch(error => {
        if (fresh()) { setData(null); setLoadFailed(!unavailable(error)) }
      })
      .finally(() => {
        if (!current) return
        setLoading(false)
        // Answered meanwhile: this result is out of date either way. Read once more.
        if (answers.current !== answered) setAttempt(n => n + 1)
      })
    return () => { current = false }
  }, [studentId, attempt, reload])

  const resolve = async (action: PromptAction) => {
    if (!studentId || !data?.one_rm_prompt || saving || loading || busy) return
    setSaving(true)
    setSaveFailed(false)
    try {
      const result = await resolveOneRmPrompt(studentId, data.one_rm_prompt.meet_result_id, action)
      answers.current++
      if (action.action === 'adopt') onAdopted(studentId, result.one_rm)
      setData({ ...data, one_rm_prompt: null })
    } catch (error) {
      if (unavailable(error)) setData(null)
      else setSaveFailed(true)
    } finally {
      setSaving(false)
    }
  }
  return <MeetResultsContext.Provider value={studentId ? {
    data, loadFailed, retry: () => setAttempt(n => n + 1), saving: saving || loading || busy, saveFailed, resolve,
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

export function OneRmPrompt() {
  const context = useContext(MeetResultsContext)
  const prompt = context?.data?.one_rm_prompt
  if (!context?.data?.items.length || !prompt?.lifts.length) return null
  return <PromptForm key={prompt.meet_result_id} prompt={prompt} context={context} />
}

function PromptForm({ prompt, context }: { prompt: MeetPrompt; context: MeetContextValue }) {
  const copy = S.stats.meetResults
  const formId = useId()
  const names = { squat: S.common.squat, bench: S.common.benchPress, deadlift: S.common.deadlift }
  const [values, setValues] = useState(() => Object.fromEntries(
    prompt.lifts.map(({ lift, meet_kg }) => [lift, String(Number(meet_kg))]),
  ))
  // The lifts on offer can change under an open form (the coach typed a
  // training 1RM meanwhile). A lift that just became eligible starts from its
  // meet result; what the coach already typed for the others stays.
  const offered = prompt.lifts.map(({ lift, meet_kg }) => `${lift}:${meet_kg}`).join()
  useEffect(() => {
    setValues(current => Object.fromEntries(prompt.lifts.map(({ lift, meet_kg }) => [lift, current[lift] ?? String(Number(meet_kg))])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offered])
  const valid = prompt.lifts.every(({ lift }) => Number.isFinite(Number(values[lift])) && Number(values[lift]) > 0)
  const adopt = () => {
    if (!valid) return
    const one_rm = Object.fromEntries(prompt.lifts.map(({ lift }) => [`${lift}_1rm_kg`, values[lift]]))
    void context.resolve({ action: 'adopt', one_rm })
  }
  return <form className="rail-one-rm-prompt" onSubmit={event => { event.preventDefault(); adopt() }}>
    <strong><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 20h8" />
    </svg>{copy.higher(monthDay(prompt.meet_date))}</strong>
    {prompt.lifts.map(({ lift, current_one_rm_kg, meet_date }) => {
      const earlierDate = meet_date && meet_date < prompt.meet_date ? meet_date : null
      const dateId = earlierDate ? `${formId}-${lift}` : undefined
      return <label key={lift}>
        <span>{names[lift]}
          {earlierDate && <time id={dateId} dateTime={earlierDate} title={earlierDate}>{monthDay(earlierDate)}</time>}
        </span>
        <span>{kg(current_one_rm_kg)}</span><span aria-hidden="true">→</span>
        <span className="rail-one-rm-input"><input type="number" inputMode="decimal" step="any" required
          aria-label={`${names[lift]} 1RM`} aria-describedby={dateId} value={values[lift]} disabled={context.saving}
          onChange={event => setValues({ ...values, [lift]: event.target.value })} /><small>kg</small></span>
      </label>
    })}
    {context.saveFailed && <p role="alert">{copy.saveFailed}</p>}
    <footer>
      <button type="button" disabled={context.saving} onClick={() => void context.resolve({ action: 'dismiss' })}>{copy.dismiss}</button>
      <button type="submit" disabled={context.saving || !valid}>{copy.adopt}</button>
    </footer>
  </form>
}
