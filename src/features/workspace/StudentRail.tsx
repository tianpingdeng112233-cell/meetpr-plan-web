import { useMemo, useState } from 'react'
import type { CoachStudent } from '../../api/types'
import { S, resolveLocale } from '../../i18n/strings'
import { buildStudentRail, railInitial, railTime, type RailActivity, type StudentRailRow } from './studentRailModel'

function Avatar({ item }: { item: StudentRailRow }) {
  return <span className="rail-avatar" aria-hidden="true">
    {railInitial(item.displayName)}
    {item.unreadCount > 0 && <span className="rail-unread-mark">{item.unreadCount}</span>}
    <span className={`rail-status-dot ${item.trainingState}`} />
  </span>
}

export function StudentRail({ students, currentStudentId, onSelect, conversations, videosByStudent, coachId }: RailActivity & {
  students: readonly CoachStudent[]
  currentStudentId: string
  onSelect: (id: string, unread?: boolean) => void | Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState(true)
  const locale = resolveLocale()
  const visibleQuery = collapsed ? '' : query
  const { active } = useMemo(() => buildStudentRail(students, visibleQuery, { conversations, videosByStudent, coachId }),
    [students, visibleQuery, conversations, videosByStudent, coachId, locale])
  const searching = !!query.trim()
  const labels = S.workspace.studentRail
  const today = new Date()
  const row = (item: StudentRailRow) => {
    const selected = item.student.id === currentStudentId ? 'true' : undefined
    const unread = item.unreadCount > 0
    const badgeLabel = unread ? S.workspace.unreadBadge(item.unreadCount) : ''
    const time = railTime(item.lastAt, today)
    const name = [item.displayName, badgeLabel, labels.trainingState[item.trainingState], time, item.preview].filter(Boolean).join(' · ')
    return <button type="button" key={item.student.id} className={`student-rail-row${unread ? ' unread' : ''}`}
      title={collapsed ? name : undefined} aria-label={name} aria-current={selected}
      onClick={() => void onSelect(item.student.id, unread)}>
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
    {collapsed ? <div className="student-rail-compact">{active.filter(item => item.unreadCount > 0).map(row)}</div> : <div className="student-rail-content">
      <input type="search" aria-label={labels.search} placeholder={labels.search} value={query} onChange={event => setQuery(event.target.value)} />
      <div className="student-rail-list">
        {searching && active.length > 0 && <h3>{labels.activeCount(active.length)}</h3>}
        {active.map(row)}
        {active.length === 0 && <div className="student-rail-empty"><b>{labels.empty}</b><small>{labels.emptyHint}</small></div>}
      </div>
    </div>}
  </aside>
}
