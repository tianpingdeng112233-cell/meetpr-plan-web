import { placeWallPopover, wallViewport } from './wallLayout'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CoachStudent, PlanWithChildren, PlanDayResponse, StudentSetLog } from '../../api/types'
import { getStudentSetLogs, setCoachStudentAlias, setStudentServiceTerm, unbindCoachStudent } from '../../api/coach'
import { S } from '../../i18n/strings'
import { w, wallDate, weekday } from '../../i18n/strings-wall'
import { cycleTag, daysBetween, priority, trainingDays, weeklySummary, weekCells } from './overviewWallModel'
import { isSuggestionTarget, useTrainingOneRmFlash } from '../plan-editor/components/TrainingOneRmRow'
import { trainingKg } from './WorkspaceCommon'
import type { RosterDataEntry } from './rosterOverview'
import { ServiceTermDateInput } from './ServiceTermDateInput'
import { plannedSetAt } from '../plan-editor/actualShorthand'
import { shorthand } from '../plan-editor/prescriptionShorthand'
import { mapExercise, shiftISODate } from '../plan-editor/mapping'
import { groupActualsByExercise, RPE_TOLERANCE, visibleActuals } from '../plan-editor/actuals'
import { getServiceTerm, localDate } from './serviceTerm'
export type StudentPatch = Pick<CoachStudent, 'id'> & Partial<CoachStudent>
export interface CardProps extends Pick<RosterDataEntry, 'profile' | 'profileError'> {
  onReadProfile?: (studentId: string) => void
  student: CoachStudent
  status: ReturnType<typeof priority>
  plan?: PlanWithChildren | null
  cells?: ReturnType<typeof weekCells>
  today: string
  meet?: string | null
  termAnchor?: HTMLElement | null
  expanded?: boolean
  onExpand?: (open: boolean) => void
  autoTerm?: boolean
  onAutoTerm?: () => void
  accepted: boolean
  onChanged: (patch: StudentPatch) => void
  beforeUnbind: () => Promise<boolean>
  open: (id: string, day?: string) => void
  newPlan: (id: string, end?: string) => void
  exerciseName: (id: string) => string
}
function DayDetail({
  plan,
  day,
  date,
  today,
  studentId,
  number,
  state,
  exerciseName,
  open,
  close,
}: {
  plan: PlanWithChildren
  day: PlanDayResponse
  date: string
  today: string
  studentId: string
  number: number
  state: ReturnType<typeof weekCells>[number]['state']
  exerciseName: CardProps['exerciseName']
  open: () => void
  close: () => void
}) {
  const [logs, setLogs] = useState<StudentSetLog[] | null>()
  const [attempt, retry] = useState(0)
  // Sets can be logged early or finished later. Pad the start by a day and keep the end exclusive.
  const dates = [plan.start_date, date]
  if (plan.published_at) dates.push(localDate(new Date(plan.published_at)))
  const from = shiftISODate(dates.sort()[0], -1)
  const to = shiftISODate(date > today ? date : today, 1)
  useEffect(() => {
    let alive = true
    setLogs(undefined)
    void getStudentSetLogs(studentId, from, to).then(
      (rows) => {
        if (alive) setLogs(rows)
      },
      () => {
        if (alive) setLogs(null)
      },
    )
    return () => {
      alive = false
    }
  }, [studentId, from, to, attempt])
  const actuals = groupActualsByExercise(logs ?? [])
  const exercises = day.exercises.map(ex => ({
    ex, actual: visibleActuals(actuals.get(ex.id) ?? [], !!day.completed_at),
  }))
  return (
    <>
      <header className="nh2">
        <strong>
          {wallDate(date)} {weekday(date)}
        </strong>
        <span className="d">{w('session', day.week_number, number)}</span>
        <span className={'badge ' + state}>{w(state)}</span>
        <span className="sp" />
        <button className="x" aria-label={S.common.close} onClick={close}>
          ×
        </button>
      </header>
      {logs === undefined ? (
        <small>{S.common.loadingEllipsis}</small>
      ) : logs === null ? (
        <button onClick={() => retry((n) => n + 1)}>{S.common.retry}</button>
      ) : null}
      {exercises.map(({ ex, actual }) => {
        const planRow = mapExercise(ex, new Map())
        const rpes = actual
          .flatMap((row) => {
            const value = row.rpe ?? row.coach_rpe
            if (value == null) return []
            const set = plannedSetAt(planRow, row.set_index)
            const target =
              set?.rpe_high ?? set?.target_rpe ?? (set?.intensity_mode === 'rpe' ? set.target_value : null)
            return [
              { value: Number(value), over: target != null && Number(value) - Number(target) >= RPE_TOLERANCE },
            ]
          })
          .sort((a, b) => a.value - b.value)
        const low = rpes[0]?.value,
          high = rpes.at(-1)?.value
        const number = (v: number) => (
          <span style={{ color: rpes.some((r) => r.value === v && r.over) ? 'var(--bad)' : undefined }}>{v}</span>
        )
        return (
          <div className={'ex ' + (ex.is_main_lift ? '' : 'aux')} key={ex.id}>
            <div className="l1">
              <b>{exerciseName(ex.exercise_id)}</b>
              <span>{shorthand(planRow)}</span>
            </div>
            {!!actual.length && state !== 'plan' && (
              <div className="l2">
                ✓ {actual.filter((r) => r.completed).length}/{ex.sets.length} {w('sets')}{' '}
                {low != null && high != null && (
                  <>
                    {' '}
                    · RPE {number(low)}
                    {high !== low && <>–{number(high)}</>}
                  </>
                )}
              </div>
            )}
          </div>
        )
      })}
      {state === 'miss' && logs && !exercises.some(({ actual }) => actual.length) && (
        <small>{w('miss')}</small>
      )}
      <button className="go" onClick={open}>
        {w('open')}
      </button>
    </>
  )
}

function WallOneRm({ student, profile, profileError, onReadProfile }: Pick<CardProps, 'student' | 'profile' | 'profileError' | 'onReadProfile'>) {
  const [flash, setFlash] = useTrainingOneRmFlash(student.id)
  // Read again on every opening: the athlete may be newly bound, bound again,
  // or changed in another window. The cached numbers stay on screen meanwhile.
  const read = useRef(onReadProfile)
  read.current = onReadProfile
  useEffect(() => {
    if (student.bond_status !== 'ended') read.current?.(student.id)
  }, [student.id, student.bond_status])
  return <div className="rmrow">
    <span className="lab">{S.stats.context.trainingOneRm}</span>
    {profileError ? <span className="fail">
      {S.stats.oneRmLoadFailed}
      <button type="button" className="btn" onClick={() => onReadProfile?.(student.id)}>{S.common.retry}</button>
    </span> : <div className="ts" aria-busy={profile === undefined}>
      {(['squat', 'bench', 'deadlift'] as const).map(lift => (
        <div key={lift} className={flash === lift ? 't flash' : 't'} onAnimationEnd={() => setFlash(null)}>
          {profile === undefined ? <b className="sk" /> : <b>{trainingKg(profile?.[`${lift}_1rm_kg`])}</b>}
          <small>{S.common.liftFamily[lift]}</small>
        </div>
      ))}
    </div>}
  </div>
}

export function WallCard({
  student,
  profile,
  profileError,
  onReadProfile,
  status,
  plan,
  today,
  cells = plan ? weekCells(plan, today) : [],
  meet,
  expanded,
  onExpand,
  termAnchor,
  autoTerm,
  onAutoTerm,
  onChanged,
  beforeUnbind,
  open,

  exerciseName,
}: CardProps) {
  const [localExpanded, setLocalExpanded] = useState(false)
  const detail = expanded ?? localExpanded
  const expand = onExpand ?? setLocalExpanded
  const [layer, setLayer] = useState<'' | 'menu' | 'term' | 'alias' | 'unbind' | 'day'>('')
  const [dayIndex, setDayIndex] = useState(0)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const root = useRef<HTMLElement>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const panel = root.current?.querySelector<HTMLElement>('.pop,.menu,.nc')
    if (!panel) return
    function position() {
      if (!panel || !anchor || !root.current) return
      const position = placeWallPopover(anchor.getBoundingClientRect(), panel.getBoundingClientRect(), wallViewport())
      if (layer !== 'term') {
        const card = root.current.getBoundingClientRect()
        position.left -= card.left
        position.top -= card.top
      }
      setPos(prev => prev.left === position.left && prev.top === position.top ? prev : position)
    }
    position()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position)
    observer?.observe(panel)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [layer, dayIndex, anchor])
  const termCopy = S.workspace.serviceTerm,
    rail = S.workspace.studentRail
  const name = student.alias || student.display_name
  const term = student.service_until
  const summary = weeklySummary(plan ? cells.map((c) => c.state) : null)
  const days = plan ? trainingDays(plan) : []

  const cell = cells[dayIndex]
  function show(kind: typeof layer, target: HTMLElement | null) {
    setAnchor(target?.closest('.menu') ? (root.current?.querySelector<HTMLElement>('.more') ?? null) : target)
    setLayer(kind)
    setError('')
    if (kind === 'term') setValue(term ?? '')
    if (kind === 'alias') setValue(student.alias ?? '')
  }
  useEffect(() => {
    if (autoTerm) {
      show('term', termAnchor ?? root.current?.querySelector('.term') ?? root.current)
      onAutoTerm?.()
    }
  }, [autoTerm])
  useEffect(() => {
    if (!layer && !detail) return
    const outside = (e: MouseEvent) => {
      if (busy) return
      if (isSuggestionTarget(e.target)) return
      if (!root.current?.contains(e.target as Node)) expand(false)
      const target = e.target as Element
      if (
        !root.current?.contains(target) ||
        (layer === 'day' && !target.closest('.nc,.day')) ||
        (layer === 'term' && !target.closest('.pop') && target !== anchor)
      )
        setLayer('')
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        if (layer) setLayer('')
        else expand(false)
      }
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [layer, busy, detail, expand, anchor])
  async function save(v: string | null) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (layer === 'alias') {
        await setCoachStudentAlias(student.id, v)
        onChanged({ id: student.id, alias: v })
      }
      if (layer === 'term') {
        const r = await setStudentServiceTerm(student.id, v)
        onChanged({ id: student.id, service_until: r.service_until })
      }
      if (layer === 'unbind') {
        if (!(await beforeUnbind())) return
        await unbindCoachStudent(student.id)
        onChanged({
          id: student.id,
          bond_status: 'ended',
          ended_at: new Date().toISOString(),
          service_until: null,
        })
      }
      setLayer('')
    } catch {
      setError(layer === 'alias' ? rail.aliasFailed : layer === 'term' ? termCopy.failed : rail.unbindFailed)
    } finally {
      setBusy(false)
    }
  }
  const gap = status.kind === 'gap' || status.kind === 'new'
  const statusText =
    status.kind === 'new'
      ? w('fresh')
      : status.kind === 'gap'
        ? w(status.value > 0 ? 'gap' : status.value < 0 ? 'past' : 'today', Math.abs(status.value))
        : status.kind === 'service'
          ? getServiceTerm(term, new Date(today + 'T12:00:00'))?.label
          : w('missing')
  const meetDays = meet ? daysBetween(today, meet) : -1
  const week = plan
    ? Math.min(plan.plan_weeks, Math.max(1, 1 + Math.floor(daysBetween(plan.start_date, today) / 7)))
    : 0
  const progress = plan ? (
    <div className="wk-progress">
      {w('weekShort')}{' '}
      <span>
        <b>{week}</b>/{plan.plan_weeks}
      </span>
      <i>
        <em style={{ width: (100 * week) / plan.plan_weeks + '%' }} />
      </i>
    </div>
  ) : (
    <small>{w('blank')}</small>
  )
  const tag = plan && (
    <span className="btag" title={plan.name}>
      <span className="cycle-name">{plan.name}</span> <em>{cycleTag(plan).split(' ').at(-1)}</em>
    </span>
  )
  const heading = (
    <>
      <span className="av">{name[0]}</span>
      <div className="who">
        {layer === 'alias' ? (
          <>
            <input
              autoFocus
              aria-label={rail.editAlias}
              maxLength={100}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void save(value.trim() || null)
              }}
            />
            <button className="btn p" disabled={busy} onClick={() => void save(value.trim() || null)}>
              {S.common.save}
            </button>
          </>
        ) : (
          <button className="name" aria-expanded={detail} onClick={() => expand(!detail)}>
            {name}
          </button>
        )}
      </div>
      {detail
        ? tag
        : plan &&
          layer !== 'alias' && (
            <>
              <span className="dots">
                {cells
                  .filter((c) => c.state !== 'rest')
                  .map((c) => (
                    <i key={c.date} className={c.state} />
                  ))}
              </span>
              <small>
                {summary.done}/{summary.total}
              </small>
            </>
          )}
    </>
  )
  return (
    <article
      ref={root}
      className="card mini"
      data-wall-id={student.id}
      onClick={(e) => {
        if (e.target === e.currentTarget) expand(!detail)
      }}
    >
      <div
        className="mini-body"
        style={{ visibility: detail ? 'hidden' : undefined }}
        onClick={(e) => {
          if (!(e.target as Element).closest('button,input')) expand(true)
        }}
      >
        <header className="ch">
          {!detail && heading}
          <button
            className="more"
            aria-label={w('more')}
            aria-expanded={layer === 'menu'}
            onClick={(e) => show(layer === 'menu' ? '' : 'menu', e.currentTarget)}
          >
            ⋯
          </button>
        </header>
      </div>
      {detail && (
        <div
          className="detail"
          onClick={(e) => {
            if (!(e.target as Element).closest('button,input,.rmrow')) expand(false)
          }}
        >
          <header className="ch">
            {heading}
            <button className="x" aria-label={S.common.close} onClick={() => expand(false)}>
              ×
            </button>
          </header>
          {plan && (
            <div>
              {plan.group && plan.group.size > 1 ? plan.group.name + ' · ' : ''}
              {plan.name}
              <span className="pill">{w('weekPill', week, plan.plan_weeks)}</span>
            </div>
          )}
          {status.kind !== 'normal' && (
            <div className={gap ? 'org' : 'red'}>{statusText}</div>
          )}
          {progress}
          {plan && (
            <div className="week-symbols">
              <span />
              {cells.map((c) => (
                <span key={c.date} className={'dl ' + (c.date === today ? 'today' : '')}>
                  {weekday(c.date, true)}
                </span>
              ))}
              <span />
              <small>{w('thisWeek')}</small>
              {cells.map((c, i) => (
                <button
                  key={c.date}
                  disabled={!c.day}
                  title={weekday(c.date) + ' ' + wallDate(c.date) + ' · ' + w(c.state)}
                  className={'day ' + c.state}
                  onClick={(e) => {
                    setDayIndex(i)
                    show('day', e.currentTarget)
                  }}
                >
                  {{ done: '✓', miss: '✕', due: '○', plan: '◦', rest: '' }[c.state]}
                </button>
              ))}
              <small>{w('trained', summary.done, summary.total)}</small>
            </div>
          )}
          <WallOneRm {...{ student, profile, profileError, onReadProfile }} />
          <footer className="cf">
            <button className="term" onClick={(e) => show('term', e.currentTarget)}>
              {term ? w('until', wallDate(term)) : w('missing')}
            </button>
            {meetDays >= 0 && (
              <span className="meet">
                {meetDays < 14 ? w('meetDays', meetDays) : w('meetWeeks', Math.round(meetDays / 7))}
              </span>
            )}
          </footer>
        </div>
      )}
      {layer === 'menu' && (
        <div className="menu" style={pos}>
          <button onClick={(e) => show('alias', e.currentTarget)}>{rail.editAlias}</button>
          <button onClick={(e) => show('term', e.currentTarget)}>{term ? w('editTerm') : termCopy.set}</button>
          <hr />
          <button className="danger" onClick={() => setLayer('unbind')}>
            {rail.unbind}
          </button>
        </div>
      )}
      {layer === 'term' && (
        <form
          className="pop"
          style={pos}
          onSubmit={(e) => {
            e.preventDefault()
            void save(value)
          }}
        >
          <h4>
            {name} · {w('term')}
          </h4>
          <ServiceTermDateInput value={value} onChange={setValue} base={term ?? today} disabled={busy} />
          <small>{term ? termCopy.fromDate(wallDate(term, true)) : termCopy.fromToday}</small>
          <footer>
            {term && (
              <button className="clear" disabled={busy} type="button" onClick={() => void save(null)}>
                {termCopy.clear}
              </button>
            )}
            <span className="sp" />
            <button className="btn" type="button" disabled={busy} onClick={() => setLayer('')}>
              {S.common.cancel}
            </button>
            <button className="btn p" disabled={busy || !value}>
              {S.common.save}
            </button>
          </footer>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
      {layer === 'unbind' && (
        <div className="dim">
          <section className="dlg" role="dialog" aria-label={rail.unbindTitle(name)}>
            <h3>{rail.unbindTitle(name)}</h3>
            <ul>
              {rail.unbindConsequences.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            {error && <p role="alert">{error}</p>}
            <footer>
              <button className="btn" disabled={busy} onClick={() => setLayer('')}>
                {S.common.cancel}
              </button>
              <button className="btn danger" disabled={busy} onClick={() => void save(null)}>
                {rail.confirmUnbind}
              </button>
            </footer>
          </section>
        </div>
      )}
      {layer === 'day' && plan && cell?.day && (
        <div className="nc" style={pos}>
          <DayDetail
            key={cell.day.id}
            plan={plan}
            date={cell.date}
            today={today}
            day={cell.day}
            state={cell.state}
            studentId={student.id}
            number={
              days
                .filter((d) => d.day.week_number === cell.day!.week_number)
                .sort((a, b) => a.date.localeCompare(b.date))
                .findIndex((d) => d.day.id === cell.day!.id) + 1
            }
            exerciseName={exerciseName}
            open={() => open(student.id, cell.day!.id)}
            close={() => setLayer('')}
          />
        </div>
      )}
      {layer === 'alias' && error && <p role="alert">{error}</p>}
    </article>
  )
}
