import { useEffect, useRef, useState } from 'react'
import type { CoachStudent, PlanResponse } from '../../api/types'
import { w, wallDate } from '../../i18n/strings-wall'
import { S } from '../../i18n/strings'
import { OverviewInvite } from './OverviewInvite'
import { RequestsPanel } from './RequestsPage'
import type { RosterDataByStudent } from './rosterOverview'
import { WallCard, type CardProps } from './WallCard'
import { WallStats } from './WallStats'
import { localDate } from './serviceTerm'
import { daysBetween, wallModel } from './overviewWallModel'
import './overviewWall.css'
type Props = Pick<CardProps, 'open' | 'newPlan' | 'exerciseName' | 'onChanged' | 'beforeUnbind'> & {
  students: CoachStudent[]
  plans: Record<string, PlanResponse[]>
  data: RosterDataByStudent
  acceptedId?: string
  acceptedRequestId?: string
  invitation: React.ComponentProps<typeof OverviewInvite>['loadInvitation']
  requests: React.ComponentProps<typeof RequestsPanel>
}
export function OverviewWall({
  students,
  plans,
  data,
  acceptedId,
  acceptedRequestId,
  invitation,
  requests,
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
  const matches = query.trim()
    ? rows.filter((r) => r.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).slice(0, 8)
    : []
  function locate(id: string) {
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
      {(['attention', 'normal', 'ended'] as const).map((section) => {
        const list = visible.filter((r) => r.section === section),
          req = section === 'attention' && stable && !filter ? requests.requests.length : 0
        if (!list.length && !req) return null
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
              {list.length + req}
            </header>
            <div className="wall">
              {!!req && <RequestsPanel {...requests} cards />}
              {list.map((r) => (
                <WallCard
                  key={r.student.id}
                  {...actions}
                  {...r}
                  plan={data[r.student.id]?.currentPlan}
                  today={today}
                  autoTerm={termTarget === r.student.id}
                  onAutoTerm={() => setTermTarget('')}
                  accepted={r.student.id === acceptedId}
                />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
