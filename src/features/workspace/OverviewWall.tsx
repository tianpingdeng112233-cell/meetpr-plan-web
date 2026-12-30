import { Assignment, ImportButton, ImportStrip, useImports } from '../plan-editor/import/batch/session'
import { useCoachToast } from './useCoachToast'
import { useContext, useEffect, useRef, useState } from 'react'
import { DaySkipContext } from '../daySkips'
import type { CoachStudent, PlanResponse } from '../../api/types'
import { w, wallDate } from '../../i18n/strings-wall'
import { S } from '../../i18n/strings'
import { OverviewInvite } from './OverviewInvite'
import { useVisiblePolling } from '../chat/useVisiblePolling'
import { REQUEST_POLL_INTERVAL_MS, RequestsPanel } from './RequestsPage'
import type { RosterDataByStudent } from './rosterOverview'
import { WallCard, type CardProps } from './WallCard'
import { WallStats } from './WallStats'
import { localDate } from './serviceTerm'
import { getOverviewAlerts, type MeetPrompt } from '../../api/overviewAlerts'
import { WallMeetPrompt } from './WallMeetPrompt'
import {
  categories as originalCategories,
  weeklySummary,
  weekCells,
  todoModel,

  daysBetween,
  draftToOpen,
  wallModel,
} from './overviewWallModel'
import './overviewWall.css'
const categories = [...originalCategories, 'unfinished', 'unbound'] as const
type Category = typeof categories[number]
const title = (k:Category) => k==='unfinished'||k==='unbound' ? S.batch[k] : w(k==='term'?'expiring':k)
type Props = Pick<CardProps, 'open' | 'newPlan' | 'exerciseName' | 'onChanged' | 'beforeUnbind'> & {
  students: CoachStudent[]
  plans: Record<string, PlanResponse[]>
  openPlan: (id: string, planId: string) => void
  data: RosterDataByStudent
  acceptedId?: string
  acceptedRequestId?: string
  invitation: React.ComponentProps<typeof OverviewInvite>['loadInvitation']
  requests: React.ComponentProps<typeof RequestsPanel>
  /** A meet-result prompt was answered here: this athlete's training 1RM may have changed. */
  onOneRmAnswered?: (studentId: string) => void
}
export function OverviewWall({
  students,
  plans,
  data,
  acceptedId,
  acceptedRequestId,
  invitation,
  requests,
  onOneRmAnswered,
  ...actions
}: Props) {
  const [filter, setFilter] = useState(''),
    [query, setQuery] = useState(''),
    [index, setIndex] = useState(0)
  const [endedOpen, setEndedOpen] = useState(false),
    [invite, setInvite] = useState(false)
  const root = useRef<HTMLDivElement>(null),
    handled = useRef('')
  const [termTarget, setTermTarget] = useState('')
  const today = localDate()
  const { rows, active, stable, meets } = wallModel(students, plans, data, today, acceptedId)
  const due = (s: CoachStudent) =>
    !!s.service_until && s.service_until >= today && daysBetween(today, s.service_until) <= 30
  const visible = rows.filter((r) => !stable || !filter || (filter === 'term' ? due(r.student) : r.meet === filter))
  const [prompts, setPrompts] = useState<MeetPrompt[]>([])
  const [resolved, setResolved] = useState<string[]>([])
  const [dialog, setDialog] = useState<{ prompt: MeetPrompt; name: string; anchor: HTMLElement } | null>(null)
  const [expanded, setExpanded] = useState('')
  const termAnchor = useRef<HTMLElement | null>(null)
  const [toast, setToast] = useCoachToast(3500)
  useVisiblePolling(async () => {
    const alerts = await getOverviewAlerts()
    setPrompts(alerts?.meet_prompts ?? [])
  }, REQUEST_POLL_INTERVAL_MS)
  const batch = useImports()
  const todo = { unfinished: batch?.unfinished ?? [], unbound: batch?.unbound ?? [], ...todoModel(
    visible.filter((r) => r.section !== 'ended'),
    stable && !filter ? requests.requests : [],
    prompts.filter((p) => !resolved.includes(p.meet_result_id)),
    today,
  ) }
  const storageKey = 'meetpr:overview-todo-order'
  const [order, setOrder] = useState<Category[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      if (Array.isArray(saved))
        return [...new Set([...saved.filter((v): v is Category => categories.includes(v)), ...categories])]
    } catch {
      /* Storage may be unavailable. */
    }
    return [...categories]
  })
  const dragging = useRef<Category | null>(null)
  const shown = order.filter((k) => todo[k].length)
  function drop(target: Category) {
    const source = dragging.current
    dragging.current = null
    if (!source || source === target) return
    const next = order.filter((k) => k !== source)
    next.splice(order.indexOf(target), 0, source)
    setOrder(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      /* Keep session order. */
    }
  }
  const matches = query.trim()
    ? rows.filter((r) => r.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).slice(0, 8)
    : []
  function locate(id: string) {
    setDrawer(null)
    setQuery('')
    setFilter('')
    if (rows.some((r) => r.student.id === id && r.section === 'ended')) setEndedOpen(true)
    requestAnimationFrame(() => {
      const el = [...(root.current?.querySelectorAll<HTMLElement>('[data-wall-id]') ?? [])].find(
        (e) => e.dataset.wallId === id,
      )
      if (el) {
        el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
        el.classList.remove('found')
        void el.offsetWidth
        el.classList.add('found')
      }
    })
  }
  const acceptedPresent = active.some((r) => r.student.id === acceptedId)
  useEffect(() => {
    if (acceptedId && acceptedPresent && handled.current !== (acceptedRequestId ?? acceptedId)) {
      handled.current = acceptedRequestId ?? acceptedId
      termAnchor.current = null
      setTermTarget(acceptedId)
      locate(acceptedId)
    }
  }, [acceptedId, acceptedRequestId, acceptedPresent])
  useEffect(() => {
    if (!stable) {
      setInvite(false)
      setFilter('')
    }
  }, [stable])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInvite(false)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  const [drawer, setDrawer] = useState<Category | null>(null)
  const [search, setSearch] = useState('')
  const trigger = useRef<HTMLButtonElement | null>(null)
  function closeDrawer() {
    setDrawer(null)
    trigger.current?.focus()
  }
  useEffect(() => {
    if (!drawer) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !root.current?.querySelector('.pop, dialog[open]')) closeDrawer()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [drawer])
  function categoryRows(k: Category, all: boolean) {
    const matchesName = (name: string) => name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
    const empty = <p className="drawer-empty">{w('noStudents')}</p>
    if (k==='unfinished'||k==='unbound') {
      if(!batch)return empty
      const rows = todo[k].flatMap(({key,count})=>{
        const group=batch.groups.find(g=>g.key===key)!
        const name=batch.name(group)
        if(all&&!matchesName(name))return []
        const go=()=>{if(all)closeDrawer();void batch.go(key)}
        return [<div className="trow" key={key}>
          <span className={'av'+(group.unbound?' bi-dash':'')}>{name[0]}</span>
          <button className="tn" onClick={go}>{name}</button>
          <small>{k==='unfinished'?S.batch.places(count):S.batch.plans(count)}</small>
          {batch.readOnly ? <button className="btn" onClick={go}>{S.batch.elsewhere}</button> : k==='unbound'&&batch.students.length ? <Assignment session={batch} group={group}/> :
            <button className="btn primary" onClick={go}>{k==='unfinished'?S.batch.answer:S.batch.view}</button>}
        </div>]
      })
      return rows.length ? all ? rows : rows.slice(0,3) : empty
    }
    if (k === 'request') {
      const visibleRequests = all
        ? todo.request.filter((r) => matchesName(r.display_name))
        : todo.request.slice(0, 3)
      return visibleRequests.length ? (
        <RequestsPanel
          {...requests}
          requests={todo.request}
          visibleRequests={visibleRequests}
          cards
          locate={locate}
        />
      ) : (
        empty
      )
    }
    const rows = all ? todo[k].filter((r) => matchesName(r.name)) : todo[k].slice(0, 3)
    return rows.length
      ? rows.map((row) => (
          <div className="trow" key={row.prompt?.meet_result_id ?? row.id}>
            <span className="av">{row.name[0]}</span>
            <button className="tn" onClick={() => locate(row.id)}>
              {row.name}
            </button>
            <small className={row.tone}>{k==='schedule' && plans[row.id]?.some(p=>p.status==='draft') && !plans[row.id]?.some(p=>p.status==='published')
              ? S.batch.unpublished : row.reason}</small>
            <button
              className="btn primary"
              onClick={(e) => {
                if (k === 'schedule') {
                  const draft = draftToOpen(plans[row.id], today)
                  if (draft) actions.openPlan(row.id, draft.id)
                  else actions.newPlan(row.id, row.last)
                }
                else if (row.prompt) setDialog({ prompt: row.prompt, name: row.name, anchor: e.currentTarget })
                else {
                  termAnchor.current = e.currentTarget
                  setTermTarget(row.id)
                }
              }}
            >
              {w(
                k === 'schedule'
                  ? 'scheduleBtn'
                  : k === 'term'
                    ? 'extendBtn'
                    : k === 'result'
                      ? 'resultBtn'
                      : 'setBtn',
              )}
            </button>
          </div>
        ))
      : empty
  }
  const skips = useContext(DaySkipContext)?.byDay
  const groups = { behind: [], onTrack: [], noPlan: [] } as Record<
    'behind' | 'onTrack' | 'noPlan',
    Array<(typeof todo.training)[number] & { cells: ReturnType<typeof weekCells> }>
  >
  for (const row of todo.training) {
    const plan = data[row.student.id]?.currentPlan
    const cells = plan ? weekCells(plan, today, skips) : []
    const summary = weeklySummary(plan ? cells.map((c) => c.state) : null)
    groups[summary.group].push({ ...row, cells })
  }
  const toggle = (k: string) => setFilter((f) => (f === k ? '' : k))
  return (
    <div ref={root} className="overview-wall">
      {stable ? (
        <>
          <WallStats
            count={active.length}
            today={today}
            meets={meets}
            added={
              rows.filter((r) => r.student.bound_at?.startsWith(today.slice(0, 7)) || r.student.id === acceptedId)
                .length
            }
            lost={rows.filter((r) => r.student.ended_at?.startsWith(today.slice(0, 7))).length}
            due={active.filter((r) => due(r.student)).length}
            onFilter={toggle}
            locate={locate}
            onEnded={() => {
              setFilter('')
              setEndedOpen(true)
              requestAnimationFrame(() => root.current?.querySelector('.ended-head')?.scrollIntoView?.())
            }}
          />
          <div className="fbar">
            <div className="fbox">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor">
                <circle cx="7" cy="7" r="5" />
                <path d="m11 11 4 4" />
              </svg>
              <input
                aria-label={w('find')}
                placeholder={w('find')}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setIndex(0)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setQuery('')
                  if (e.key === 'Enter' && matches[index]) locate(matches[index].student.id)
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault()
                    setIndex(
                      (i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % Math.max(1, matches.length),
                    )
                  }
                }}
              />
              {query.trim() && (
                <div className="fl">
                  {matches.length ? (
                    matches.map((r, i) => (
                      <button
                        key={r.student.id}
                        className={i === index ? 'on' : ''}
                        onClick={() => locate(r.student.id)}
                      >
                        <span className="av">{r.name[0]}</span>
                        <b>{r.name}</b>
                        <small>{w(r.section)}</small>
                      </button>
                    ))
                  ) : (
                    <span className="none">{w('noMatch')}</span>
                  )}
                </div>
              )}
            </div>
            <button className="btn" onClick={() => setInvite(true)}>
              ＋ {w('invite')}
            </button>
            <ImportButton/>
            {filter && (
              <span className="fchip">
                {w('only')}
                {filter === 'term' ? w('within') : wallDate(filter) + ' ' + w('meet')}
                <button onClick={() => setFilter('')}>×</button>
              </span>
            )}
          </div>
          {invite && (
            <div
              className="dim"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setInvite(false)
              }}
            >
              <div role="dialog" aria-modal="true" aria-label={w('invite')} className="wall-invite">
                <button className="x" aria-label={S.common.close} onClick={() => setInvite(false)}>
                  ×
                </button>
                <OverviewInvite modal loadInvitation={invitation} />
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="overview-top">
          <OverviewInvite loadInvitation={invitation} />
          <RequestsPanel {...requests} />
        </div>
      )}
      {!stable && <ImportStrip/>}
      {shown.length > 0 && (
        <section>
          <header className="gh">
            <b>{w('attention')}</b>
            <span>
              {w(
                'items',
                shown.reduce((sum, k) => sum + todo[k].length, 0),
              )}
            </span>
          </header>
          <div className="todo" style={{ gridTemplateColumns: `repeat(${Math.min(5,shown.length)},minmax(0,1fr))` }}>
            {shown.map((k) => (
              <article
                key={k}
                className="tg"
                draggable
                data-category={k}
                onDragStart={(e) => {
                  dragging.current = k
                  e.dataTransfer?.setData('text/plain', k)
                }}
                onDragEnd={() => {
                  dragging.current = null
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  drop(k)
                }}
              >
                <header>
                  <i />
                  {title(k)} <small>{todo[k].length}</small>
                  <span>⋮⋮</span>
                </header>
                {categoryRows(k, false)}
                {todo[k].length > 3 && (
                  <footer>
                    <button
                      onClick={(e) => {
                        trigger.current = e.currentTarget
                        setSearch('')
                        setDrawer(k)
                      }}
                    >
                      {w('viewAll', todo[k].length)}
                    </button>
                  </footer>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
      {drawer && (
        <div
          className="drawer-mask"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeDrawer()
          }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={title(drawer)}
            className="todo-drawer"
          >
            <header>
              <strong>{title(drawer)}</strong>
              <small>{w('rowCount', todo[drawer].length)}</small>
              <button className="x" aria-label={S.common.close} onClick={closeDrawer}>
                ×
              </button>
            </header>
            <input
              autoFocus
              aria-label={w('find')}
              placeholder={w('find')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {categoryRows(drawer, true)}
          </aside>
        </div>
      )}
      {dialog && (
        <WallMeetPrompt
          key={dialog.prompt.meet_result_id}
          {...dialog}
          close={() => setDialog(null)}
          done={(message) => {
            setResolved((prev) => [...prev, dialog.prompt.meet_result_id])
            setDialog((current) =>
              current?.prompt.meet_result_id === dialog.prompt.meet_result_id ? null : current,
            )
            setToast(message)
            onOneRmAnswered?.(dialog.prompt.student_id)
          }}
        />
      )}
      {toast && (
        <div role="status" className="coach-toast toast on">
          {toast}
        </div>
      )}
      {(['normal', 'ended'] as const).map((section) => {
        const list = section === 'normal' ? todo.training : visible.filter((r) => r.section === 'ended')
        if (!list.length) return null
        if (section === 'ended')
          return (
            <section key={section}>
              <header className="gh ended-head">
                <button onClick={() => setEndedOpen(!endedOpen)} aria-expanded={endedOpen}>
                  {w('ended')} {list.length} {endedOpen ? '▾' : '▸'}
                </button>
              </header>
              {endedOpen && (
                <div className="ended">
                  {list.map((r) => (
                    <button
                      key={r.student.id}
                      className="erow"
                      data-wall-id={r.student.id}
                      onClick={() => actions.open(r.student.id)}
                    >
                      <span className="av">{r.name[0]}</span>
                      <b>{r.name}</b>
                      <small>{w('unbound', r.student.ended_at ? wallDate(r.student.ended_at, true) : '—')}</small>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )
        return (
          <section key={section}>
            <header className="gh">
              <b>{w(section)}</b>
              {list.length}
            </header>
            {(['behind', 'onTrack', 'noPlan'] as const).map(
              (group) =>
                groups[group].length > 0 && (
                  <section key={group} className={'weekly-group ' + group}>
                    <h4>
                      <i />
                      {w(group)} <b>{groups[group].length}</b>
                    </h4>
                    <div className="wall">
                      {groups[group].map((r) => (
                        <WallCard
                          key={r.student.id}
                          {...actions}
                          {...r}
                          plan={data[r.student.id]?.currentPlan}
                          today={today}
                          expanded={expanded === r.student.id}
                          onExpand={(value) =>
                            setExpanded((prev) => (value ? r.student.id : prev === r.student.id ? '' : prev))
                          }
                          resultPending={todo.result.some((row) => row.id === r.student.id)}
                          termAnchor={termAnchor.current}
                          autoTerm={termTarget === r.student.id}
                          onAutoTerm={() => setTermTarget('')}
                          accepted={r.student.id === acceptedId}
                        />
                      ))}
                    </div>
                  </section>
                ),
            )}
          </section>
        )
      })}
    </div>
  )
}
