import { useEffect, useMemo, useState } from 'react'
import type { CoachStudent } from '../../api/types'
import { S, resolveLocale } from '../../i18n/strings'
import { buildStudentRail, previouslyEnded, railInitial, railTime, type RailActivity, type StudentRailRow } from './studentRailModel'
import { usePersistentCollapse } from './usePersistentCollapse'

function Avatar({ item }: { item: StudentRailRow }) {
  return <span className="rail-avatar" aria-hidden="true">
    {railInitial(item.displayName)}
    {item.unreadCount > 0 && <span className="rail-message-mark">{item.unreadCount}</span>}
    {item.pendingVideoCount > 0 && <span className={`rail-video-mark${item.unreadCount ? '' : ' top'}`} />}
  </span>
}

export function StudentRail({ students, currentStudentId, onSelect, conversations, videosByStudent, coachId }: RailActivity & {
  students: readonly CoachStudent[]
  currentStudentId: string
  onSelect: (id: string, unread?: boolean) => void | Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState(true)
  const [endedCollapsed, toggleEnded, setEndedCollapsed] = usePersistentCollapse('meetpr:student-rail:ended-collapsed', true)
  const locale = resolveLocale()
  const visibleQuery = collapsed ? '' : query
  const { active, ended } = useMemo(() => buildStudentRail(students, visibleQuery, { conversations, videosByStudent, coachId }),
    [students, visibleQuery, conversations, videosByStudent, coachId, locale])
  const selectedEndedId = students.find(student => student.id === currentStudentId && student.bond_status === 'ended')?.id
  useEffect(() => {
    if (selectedEndedId) setEndedCollapsed(false)
  }, [selectedEndedId, setEndedCollapsed])
  const searching = !!query.trim()
  const labels = S.workspace.studentRail
  const today = new Date()
  const row = (item: StudentRailRow) => {
    const selected = item.student.id === currentStudentId ? 'true' : undefined
    if (item.student.bond_status === 'ended') return <button type="button" key={item.student.id}
      className="student-rail-row ended" aria-current={selected} onClick={() => void onSelect(item.student.id)}>
      <span className="student-rail-name"><b>{item.displayName}</b></span>
      <small>{labels.unboundAt(previouslyEnded({ previously_ended_at: item.endedAt }) ?? '—')}</small>
    </button>
    const badgeLabel = item.unread ? S.workspace.unreadVideoBadge(item.unreadCount, item.pendingVideoCount) : ''
    const time = railTime(item.lastAt, today)
    const name = [item.displayName, badgeLabel, collapsed ? '' : time, collapsed ? '' : item.preview].filter(Boolean).join(' · ')
    return <button type="button" key={item.student.id} className={`student-rail-row${item.unread ? ' unread' : ''}`}
      title={collapsed ? name : undefined} aria-label={name} aria-current={selected}
      onClick={() => void onSelect(item.student.id, item.unread)}>
      <Avatar item={item} />
      {!collapsed && <span className="student-rail-name">
        <span className="rail-name-line"><b>{item.displayName}</b>{item.lastAt && <time dateTime={item.lastAt}>{time}</time>}</span>
        <small className="rail-preview">{item.preview}</small>
      </span>}
    </button>
  }
  return <aside className={`student-rail${collapsed ? ' collapsed' : ''}`} aria-label={S.common.student}
    onMouseEnter={event => { if (!(event.target as Element).closest('.student-rail-compact')) setCollapsed(false) }}
    onMouseLeave={() => setCollapsed(true)}
    onFocus={event => { if (!event.target.closest('header, .student-rail-compact')) setCollapsed(false) }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setCollapsed(true) }}>
    <header><b>{!collapsed && labels.title(students.filter(student => student.bond_status !== 'ended').length)}</b>
      <button type="button" aria-label={collapsed ? labels.expand : labels.collapse} aria-expanded={!collapsed}
        onClick={() => setCollapsed(value => !value)}>{collapsed ? '→' : '←'}</button>
    </header>
    {collapsed ? <div className="student-rail-compact">{active.filter(item => item.unread).map(row)}</div> : <div className="student-rail-content">
      <input type="search" aria-label={labels.search} placeholder={labels.search} value={query} onChange={event => setQuery(event.target.value)} />
      <div className="student-rail-list">
        {searching ? active.length > 0 && <><h3>{labels.activeCount(active.length)}</h3>{active.map(row)}</>
          : (['completed', 'scheduled', 'rest'] as const).map(key => {
            const group = active.filter(item => item.group === key)
            return group.length > 0 && <section key={key}><h3><span className={`rail-group ${key}`}>
              {labels[`${key}Group`]}<em>{group.length}</em></span></h3>{group.map(row)}</section>
          })}
        {searching && ended.length > 0 && <><h3>{labels.endedCount(ended.length)}</h3>{ended.map(row)}</>}
        {active.length === 0 && ended.length === 0 && <div className="student-rail-empty"><b>{labels.empty}</b><small>{labels.emptyHint}</small></div>}
      </div>
      {!searching && <div className="student-rail-ended">
        <button type="button" className="student-rail-ended-toggle" aria-expanded={!endedCollapsed} onClick={toggleEnded}>{endedCollapsed ? '▸' : '▾'} {labels.endedCount(ended.length)}</button>
        {!endedCollapsed && <div>{ended.map(row)}</div>}
      </div>}
    </div>}
  </aside>
}
