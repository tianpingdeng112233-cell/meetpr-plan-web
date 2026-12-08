import { currentUser } from '../../api/auth'
import { ApiException } from '../../api/client'
import { errorText } from '../onboarding/text'
import { CustomExercisesPage } from './CustomExercisesPage'
import { useResource, type ResourceState } from './useAdminResource'
import { VipPage } from './VipPage'
import { ApplicationsPage, applicationDevice } from './ApplicationsPage'
import { getCoachApplications, type CoachApplication } from '../../api/onboarding'
import { normalizeTraditionalInput } from '../../i18n/stable-zh'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getAdminCoachReviewWords, addAdminCoachReviewWord, deleteAdminCoachReviewWord,
  getAdminCoachReviewReports, decideAdminCoachReviewReport,
  getAdminCoachSubmissions, decideAdminCoachSubmission,
  importCoachRoster, getAdminListedCoaches, updateAdminListedCoach, setAdminListedCoachStatus,
  type AdminListedCoach, type ListedCoachInput, type CoachRosterImportResult,
  suspendAdminUser, restoreAdminUser, getAdminReports, decideAdminReport, type ContentReport, type ReportDecision,
  getAdminBindings,
  getAdminExerciseUsage,
  getAdminOverview,
  getAdminUser,
  getAdminUsers,
  type AdminBindingStatus,
  type AdminExerciseUsage,
  type AdminManagedRole,
  type AdminUser,
  type AdminUserDetailResponse,
} from '../../api/admin'
import { fmt, resolveLocale, S } from '../../i18n/strings'
import { EmptyState, ErrorState, SkeletonRows } from '../../components/states'

interface Props { onLogout: () => void }

type AdminPage = 'applications' | 'overview' | 'users' | 'userDetail' | 'exercises' | 'coachReviews' | 'reports' | 'vip'
type RootPage = Exclude<AdminPage, 'userDetail'>
type BadgeSpec = { label: string; color: string; background: string; border: string; weight?: number }

const ADMIN_ACCOUNT_ACCESS_ENABLED = true
const ADMIN_UNBIND_ENABLED = false
export const ADMIN_COACH_REVIEWS_WRITE_ENABLED = true

const pageTitle = (page: RootPage) => page === 'vip' ? 'VIP' : S.admin.page[page]

function roleBadge(role: AdminManagedRole): BadgeSpec {
  if (role === 'admin') {
    // Mirrors the rail ADMIN chip treatment; not part of the 3-role design set.
    return { label: S.admin.role.admin, color: '#A81E17', background: '#FFFFFF', border: '#E0B4B0', weight: 700 }
  }
  if (role === 'coach') {
    return { label: S.admin.role.coach, color: '#FFFFFF', background: '#111827', border: '#111827' }
  }
  if (role === 'coached_student') {
    return { label: S.admin.role.coachedStudent, color: '#111827', background: '#EEF0F3', border: '#D1D5DB' }
  }
  return { label: S.admin.role.selfTrain, color: '#4B5563', background: 'transparent', border: '#D1D5DB' }
}

function bindBadge(status: AdminBindingStatus): BadgeSpec {
  if (status === 'accepted') {
    return { label: S.admin.binding.accepted, color: '#10715A', background: '#E7F1EE', border: '#B7D4CC', weight: 600 }
  }
  if (status === 'pending') {
    return { label: S.admin.binding.pending, color: '#A15C00', background: '#FEF3C7', border: '#F2D9A6', weight: 500 }
  }
  const labels: Record<Exclude<AdminBindingStatus, 'accepted' | 'pending'>, string> = {
    rejected: S.admin.binding.rejected, expired: S.admin.binding.expired, cancelled: S.admin.binding.cancelled,
  }
  return { label: labels[status], color: '#5C6371', background: 'transparent', border: '#E5E7EB', weight: 400 }
}

function Badge({ spec }: { spec: BadgeSpec }) {
  return (
    <span
      className="inline-flex whitespace-nowrap rounded-[4px] border px-2 py-0.5 text-[11px] leading-[15px]"
      style={{ color: spec.color, background: spec.background, borderColor: spec.border, fontWeight: spec.weight }}
    >
      {spec.label}
    </span>
  )
}

type IconName = 'reports' | 'applications' | 'overview' | 'users' | 'exercises' | 'logout' | 'back' | 'chevron' | 'search'

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const }
  if (name === 'reports') return <svg {...common}><path d="M5 21V3h14l-3 4 3 4H5"/></svg>
  if (name === 'overview') return <svg {...common}><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>
  if (name === 'users') return <svg {...common}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>
  if (name === 'applications') return <svg {...common}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M9 14l2 2 4-4"/></svg>
  if (name === 'exercises') return <svg {...common}><path d="M6.5 6.5 17.5 17.5M5 9l4-4M15 19l4-4M3.5 7.5l3-3M17.5 19.5l3-3"/></svg>
  if (name === 'logout') return <svg {...common}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></svg>
  if (name === 'back') return <svg {...common} strokeWidth="2"><path d="M19 12H5m7 7-7-7 7-7"/></svg>
  if (name === 'chevron') return <svg {...common} strokeWidth="2"><path d="m9 18 6-6-6-6"/></svg>
  if (name === 'search') return <svg {...common} strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
  return null
}

function displayName(name: string | null, phone?: string | null): string {
  return name?.trim() || phone || S.admin.unnamed
}

function dateOnly(value: string | null | undefined): string {
  if (!value) return '—'
  const iso = value.slice(0, 10)
  if (resolveLocale() !== 'en') return iso
  const [year, month, day] = iso.split('-').map(Number)
  return fmt.monthDay(new Date(year, month - 1, day), () => iso)
}

function FilterChips<T extends string>({ options, value, onChange }: { options: Array<[T, string]>; value: T; onChange: (value: T) => void }) {
  return (
    <div className="flex gap-0.5 rounded-[6px] border border-border p-0.5">
      {options.map(([key, label]) => (
        <button
          type="button"
          key={key}
          onClick={() => onChange(key)}
          className={`whitespace-nowrap rounded-[4px] px-3 py-[5px] text-[12.5px] ${value === key ? 'bg-[#111827] font-semibold text-[#FFFFFF]' : 'bg-transparent font-normal text-fg-tertiary hover:text-fg'}`}
        >{label}</button>
      ))}
    </div>
  )
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="relative block max-w-[320px] flex-1">
      <span className="absolute left-2.5 top-[11px] text-fg-tertiary"><Icon name="search" size={14}/></span>
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="h-9 w-full box-border rounded-md border border-border bg-s1 py-0 pl-8 pr-3 text-[13px] text-fg outline-none placeholder:text-fg-tertiary focus:border-[#111827]" />
    </label>
  )
}

function PageHeader({ title, subtitle, loading, refresh }: { title: string; subtitle: string; loading: boolean; refresh: () => void }) {
  return <header className="flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-[26px] font-bold tracking-[-0.01em]">{title}</h1><p className="mt-1 text-[13px] text-fg-tertiary">{subtitle}</p></div><button type="button" onClick={refresh} disabled={loading} className="admin-secondary">{S.admin.refresh}</button></header>
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`overflow-hidden rounded-[10px] border border-border bg-s1 ${className}`}>{children}</div>
}

function CardHeader({ title, aside }: { title: React.ReactNode; aside?: React.ReactNode }) {
  return <div className="flex items-baseline justify-between border-b border-border px-5 py-3.5"><span className="text-[15px] font-semibold">{title}</span>{aside}</div>
}

function relativeSubmission(value: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000))
  const unit = minutes < 60 ? 'minute' : minutes < 1440 ? 'hour' : 'day'
  const amount = unit === 'minute' ? minutes : unit === 'hour' ? Math.floor(minutes / 60) : Math.floor(minutes / 1440)
  const locale = resolveLocale()
  return S.admin.overview.submitted(new Intl.RelativeTimeFormat(locale === 'zh' ? 'zh-CN' : locale === 'zh-Hant' ? 'zh-TW' : 'en', { numeric: 'auto' }).format(-amount, unit))
}

function OverviewPage({ state, applications, applicationsLoading, applicationsError, retryApplications, users, openUser, navigate }: {
  state: ResourceState<Awaited<ReturnType<typeof getAdminOverview>>>
  applications: CoachApplication[] | null
  applicationsLoading: boolean
  applicationsError: boolean
  retryApplications: () => void
  users: ResourceState<Awaited<ReturnType<typeof getAdminUsers>>>
  openUser: (id: string, label: string) => void
  navigate: (page: RootPage) => void
}) {
  const pending = (applications ?? []).filter(item => item.status === 'pending').sort((a, b) => b.created_at.localeCompare(a.created_at))
  const stats = state.data?.stats
  const statCards = [
    [S.admin.overview.coaches, stats?.coaches, S.admin.overview.coachesHint],
    [S.admin.overview.students, stats ? stats.coachedStudents + stats.selfTrainStudents : undefined, stats ? S.admin.overview.studentsHint(stats.coachedStudents, stats.selfTrainStudents) : ''],
    [S.admin.overview.bindings, stats?.activeBonds, S.admin.overview.bindingsHint],
    [S.admin.overview.applications, applications ? pending.length : undefined, S.admin.overview.applicationsHint(applications?.filter(a => a.status === 'approved').length ?? 0, applications?.filter(a => a.status === 'rejected').length ?? 0)],
  ] as const
  return <div className="flex flex-col gap-7" data-testid="admin-overview">
    <section className="overflow-hidden rounded-[10px] border border-border-strong bg-s1" aria-label={S.admin.overview.todo}>
      <CardHeader title={<span className="flex items-center gap-2.5">{S.admin.overview.todo}{applications && <span className="admin-count">{pending.length}</span>}</span>} aside={<button type="button" onClick={() => navigate('applications')} className="text-[12.5px] text-fg-secondary">{S.admin.overview.allApplications}</button>}/>
      {applicationsLoading ? <SkeletonRows count={2}/> : applicationsError ? <ErrorState retry={retryApplications}/> : pending.length ? pending.slice(0, 5).map(item => <button type="button" key={item.id} onClick={() => navigate('applications')} className="flex w-full items-center justify-between gap-4 border-b border-[#EEF0F3] px-5 py-3.5 text-left last:border-0 hover:bg-s2">
        <span className="min-w-0"><span className="block font-semibold">{S.admin.overview.application(item.name)}</span><span className="mt-[3px] block text-[12.5px] text-fg-tertiary">{S.admin.users.coachStudents(item.student_count)} · {applicationDevice(item.device)} · {relativeSubmission(item.created_at)}</span></span><span className="admin-secondary shrink-0">{S.admin.overview.review}</span>
      </button>) : <EmptyState text={S.admin.overview.noTodo}/>}
    </section>
    {state.error ? <ErrorState retry={state.retry}/> : <section aria-label={S.admin.overview.figures} className="grid grid-cols-4 gap-3 max-[1000px]:grid-cols-2">
      {statCards.map(([label, value, hint]) => <div key={label} className="rounded-[10px] border border-border bg-s1 px-5 py-[18px]"><div className="text-[12.5px] text-fg-tertiary">{label}</div><div className="my-1.5 text-[34px] font-extrabold leading-[1.1] tracking-[-0.02em] tabular-nums">{value ?? '—'}</div><div className="text-xs text-fg-tertiary">{hint}</div></div>)}
    </section>}
    <Card>
      <CardHeader title={S.admin.overview.recentUsers} aside={<button type="button" onClick={() => navigate('users')} className="text-[12.5px] text-fg-secondary">{S.admin.overview.allUsers}</button>}/>
      <div className="overflow-x-auto"><div className="min-w-[720px]">
        {users.loading ? <SkeletonRows count={3}/> : users.error ? <ErrorState retry={users.retry}/> : users.data?.users.length ? [...users.data.users].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10).map(user => {
          const name = displayName(user.displayName, user.phone)
          return <button type="button" key={user.id} onClick={() => openUser(user.id, name)} className="grid h-[52px] w-full grid-cols-[minmax(140px,1fr)_120px_minmax(200px,1.4fr)_110px_16px] items-center gap-4 border-b border-[#EEF0F3] px-5 text-left last:border-0 hover:bg-s2"><span className="truncate font-medium">{name}</span><span><Badge spec={roleBadge(user.role)}/></span><span className="truncate font-mono text-[12.5px] text-fg-secondary">{user.email || '—'}</span><span className="font-mono text-xs text-fg-tertiary">{dateOnly(user.createdAt)}</span><Icon name="chevron" size={14}/></button>
        }) : <EmptyState text={S.admin.overview.noUsers}/>}
      </div></div>
    </Card>
  </div>
}

type RoleFilter = 'all' | AdminManagedRole

function userRelation(user: AdminUser): string {
  if (user.role === 'admin') return '—'
  if (user.role === 'coach') return S.admin.users.coachStudents(user.relation && 'studentCount' in user.relation ? user.relation.studentCount : 0)
  if (user.role === 'self_train_student') return S.admin.role.selfTrain
  return user.relation && 'coachId' in user.relation ? S.admin.users.coachRelation(displayName(user.relation.coachName)) : S.admin.users.unbound
}

function UsersPage({ state, openUser }: { state: ResourceState<Awaited<ReturnType<typeof getAdminUsers>>>; openUser: (id: string, label: string) => void }) {
  const [filter, setFilter] = useState<RoleFilter>('all')
  const [search, setSearch] = useState('')
  const [descending, setDescending] = useState(true)
  const users = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    const phoneQuery = query.replace(/\s/g, '')
    return [...(state.data?.users ?? [])].filter((user) => (
      (filter === 'all' || user.role === filter)
      && (!query || displayName(user.displayName, user.phone).toLocaleLowerCase().includes(query) || (user.email ?? '').toLocaleLowerCase().includes(query) || (user.phone ?? '').replace(/\s/g, '').includes(phoneQuery))
    )).sort((a, b) => descending ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt))
  }, [descending, filter, search, state.data])
  const filtered = filter !== 'all' || search.trim() !== ''
  return (
    <div className="flex max-w-[1400px] flex-col gap-5" data-testid="admin-users"><PageHeader title={S.admin.page.users} subtitle={state.data ? S.admin.users.count(users.length) : '—'} loading={state.loading} refresh={state.retry}/>
      <div className="flex flex-wrap items-center gap-3"><FilterChips options={[["all", S.common.all], ['coach', S.admin.role.coach], ['coached_student', S.admin.role.coachedStudent], ['self_train_student', S.admin.role.selfTrain]]} value={filter} onChange={setFilter}/><SearchBox value={search} onChange={setSearch} placeholder={S.admin.users.search}/></div>
      <Card className="overflow-x-auto">
        <div className="min-w-[1100px]">
          <div className="grid h-10 grid-cols-[minmax(120px,1.1fr)_130px_minmax(220px,1.4fr)_160px_140px_minmax(150px,1.3fr)_24px] items-center gap-3 border-b border-border px-4 font-mono text-[10.5px] uppercase tracking-[0.08em] text-fg-tertiary"><span>{S.admin.users.name}</span><span>{S.admin.users.role}</span><span>{S.admin.users.email}</span><span>{S.admin.users.phone}</span><button type="button" onClick={() => setDescending((value) => !value)} className="flex items-center gap-1 text-left hover:text-fg">{S.admin.users.registeredAt} <span className="text-[9px]">{descending ? '▼' : '▲'}</span></button><span>{S.admin.users.keyRelation}</span><span/></div>
          {state.loading ? <SkeletonRows/> : state.error ? <ErrorState retry={state.retry}/> : users.length === 0 ? <EmptyState text={filtered ? S.admin.users.noMatch : S.admin.overview.noUsers} clear={filtered ? () => { setFilter('all'); setSearch('') } : undefined}/> : <>
            {users.map((user) => { const name = displayName(user.displayName, user.phone); return <button type="button" key={user.id} onClick={() => openUser(user.id, name)} className="grid h-12 w-full grid-cols-[minmax(120px,1.1fr)_130px_minmax(220px,1.4fr)_160px_140px_minmax(150px,1.3fr)_24px] items-center gap-3 border-b border-[#EEF0F3] px-4 text-left hover:bg-s2"><span className="truncate font-medium">{name}</span><span className="flex flex-wrap gap-1"><Badge spec={roleBadge(user.role)}/>{user.suspendedAt && <SuspendedBadge/>}</span><span className="truncate font-mono text-[12.5px] text-fg-secondary" title={user.email ?? undefined}>{user.email || '—'}</span><span className="font-mono text-[12.5px] text-fg-secondary tabular-nums">{user.phone || '—'}</span><span className="font-mono text-[12.5px] text-fg-tertiary tabular-nums">{dateOnly(user.createdAt)}</span><span className="truncate text-[12.5px] text-fg-secondary">{userRelation(user)}</span><span className="text-fg-tertiary"><Icon name="chevron" size={14}/></span></button> })}
            <div className="px-4 py-2.5 text-[11.5px] text-fg-tertiary tabular-nums">{S.admin.users.rowsHint(users.length)}</div>
          </>}
        </div>
      </Card>
    </div>
  )
}

function SuspendedBadge() {
  return <Badge spec={{ label: S.admin.danger.suspended, color: '#A81E17', background: '#FFFFFF', border: '#E0B4B0' }}/>
}

function DangerCard({ user, refresh, onToast }: { user: AdminUser; refresh: () => void; onToast: (text: string) => void }) {
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const target = displayName(user.displayName, user.phone)
  const labels = S.admin.danger
  const suspended = !!user.suspendedAt
  const available = ADMIN_ACCOUNT_ACCESS_ENABLED && user.role !== 'admin' && user.id !== currentUser()?.id
  const changeAccess = async () => {
    if (!available || writing.current || (!suspended && (!confirming || typed.trim() !== target))) return
    writing.current = true
    setBusy(true)
    try {
      if (suspended) await restoreAdminUser(user.id)
      else await suspendAdminUser(user.id)
      setConfirming(false)
      onToast(suspended ? labels.restored(target) : labels.deactivated(target))
      refresh()
    } catch (error) { onToast(errorText(error)) }
    finally { writing.current = false; setBusy(false) }
  }
  const actionClass = 'rounded-md border border-[#D1D5DB] px-3.5 py-1.5 text-[12.5px] font-medium text-brand hover:bg-brand-soft disabled:opacity-40'
  return <>
    <div className="rounded-[10px] border border-border-strong bg-s1 p-4">
      <div className="mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-brand">{labels.title}</div>
      <div className="mb-3.5 text-xs text-fg-tertiary">{labels.hint}</div>
      <div className="flex items-center justify-between">
        <div><div className="text-[13px] font-medium">{suspended ? labels.suspended : labels.deactivateAccount}</div>
          <div className="mt-0.5 text-[11.5px] text-fg-tertiary">{user.suspendedAt ? dateOnly(user.suspendedAt) : labels.deactivateHint}</div></div>
        <button type="button" disabled={!available || busy} onClick={() => {
          if (suspended) void changeAccess()
          else { setTyped(''); setConfirming(true) }
        }} className={actionClass}>{suspended ? labels.restore : labels.deactivate}</button>
      </div>
      <div className="my-2 h-px bg-[#EEF0F3]"/>
      <div className="flex items-center justify-between">
        <div><div className="text-[13px] font-medium">{labels.unbindRelation}</div><div className="mt-0.5 text-[11.5px] text-fg-tertiary">{labels.unbindHint}</div></div>
        <button type="button" disabled={!ADMIN_UNBIND_ENABLED} className={actionClass}>{labels.unbind}</button>
      </div>
    </div>
    {confirming && <div role="presentation" onMouseDown={() => !busy && setConfirming(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(17,24,39,0.32)]">
      <div role="dialog" aria-modal="true" aria-labelledby="suspend-title" onMouseDown={event => event.stopPropagation()} className="w-[420px] max-w-[calc(100vw-48px)] rounded-xl border border-border-strong bg-s2 p-6">
        <div className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-brand">{labels.confirmTitle}</div>
        <h2 id="suspend-title" className="mt-2.5 text-lg font-bold">{labels.deactivateTitle(target)}</h2>
        <p className="mt-2 text-[13px] leading-6 text-fg-secondary">{labels.deactivateBody}</p>
        <div className="mt-3 rounded-md border border-[#D1D5DB] bg-brand-soft px-3 py-2.5 text-[12.5px] leading-5">{labels.impact}</div>
        <label className="mt-3.5 block text-xs text-fg-tertiary">{labels.typeToConfirm} <span className="font-mono text-fg">{target}</span> {labels.confirmSuffix}
          <input autoFocus disabled={busy} value={typed} onChange={event => setTyped(event.target.value)} placeholder={target} className="mt-1.5 h-[38px] w-full box-border rounded-md border border-border bg-s1 px-3 text-[13px] text-fg outline-none focus:border-[#111827]"/>
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="rounded-md border border-border-strong px-4 py-2 text-[13px] hover:bg-s3">{S.common.cancel}</button>
          <button type="button" disabled={busy || typed.trim() !== target} onClick={() => void changeAccess()} className="rounded-md bg-brand px-4 py-2 text-[13px] font-semibold text-fg disabled:opacity-[0.35]">{labels.deactivateAccount}</button>
        </div>
      </div>
    </div>}
  </>
}

function UserDetailPage({ state, bindings, openUser, onToast }: {
  state: ResourceState<AdminUserDetailResponse>
  bindings: ResourceState<Awaited<ReturnType<typeof getAdminBindings>>>
  openUser: (id: string, label: string) => void
  onToast: (text: string) => void
}) {
  if (state.loading) return <div className="max-w-[1100px] rounded-[10px] border border-border bg-s1"><SkeletonRows count={6}/></div>
  if (state.error || !state.data) return <div className="max-w-[1100px] rounded-[10px] border border-border bg-s1"><ErrorState retry={state.retry}/></div>
  const detail = state.data
  const user = detail.user
  const name = displayName(user.displayName, user.phone)
  const rows = (bindings.data?.bindings ?? [])
    .filter(binding => binding.coachId === user.id || binding.studentId === user.id)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
  const activeCount = rows.filter(binding => binding.status === 'accepted').length
  const relationEmpty = user.role === 'admin' ? S.admin.users.adminNoRelation : user.role === 'self_train_student' ? S.admin.users.selfNoCoach : user.role === 'coach' ? S.admin.users.noStudents : S.admin.users.noCoach
  return <div className="flex flex-col gap-6" data-testid="admin-user-detail">
    <div className="flex items-center gap-3.5"><div className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-s3 text-xl font-bold">{name.slice(0, 1)}</div><div><div className="flex items-center gap-2.5"><h1 className="text-[26px] font-bold">{name}</h1><Badge spec={roleBadge(user.role)}/>{user.suspendedAt && <SuspendedBadge/>}</div><div className="mt-1 font-mono text-xs text-fg-tertiary tabular-nums">{user.email || user.phone || '—'} · {S.admin.users.registeredOn(dateOnly(user.createdAt))}</div></div></div>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] items-start gap-4"><div className="flex min-w-0 flex-col gap-4"><Card className="px-5 py-4"><div className="mb-1.5 text-[15px] font-semibold">{S.admin.users.basicInfo}</div>{[[S.admin.users.name, name], [S.admin.users.role, roleBadge(user.role).label], [S.admin.users.email, user.email || '—'], [S.admin.users.phone, user.phone || '—'], [S.admin.users.registeredAt, dateOnly(user.createdAt)]].map(([key, value]) => <div key={key} className="flex items-center justify-between gap-3 border-b border-[#EEF0F3] py-2.5"><span className="text-[12.5px] text-fg-tertiary">{key}</span><span className="min-w-0 break-all text-right font-mono text-[13px] tabular-nums">{value}</span></div>)}</Card><DangerCard key={user.id} user={user} refresh={state.retry} onToast={onToast}/></div>
      <Card className="min-w-0">
        <CardHeader title={S.admin.bindings.title} aside={!bindings.loading && !bindings.error && bindings.data && <span className="text-xs text-fg-tertiary tabular-nums">{S.admin.bindings.summary(activeCount, rows.length)}</span>}/>
        {bindings.loading ? <SkeletonRows/> : bindings.error ? <ErrorState retry={bindings.retry}/> : rows.length === 0 ? <EmptyState text={relationEmpty}/> : <div className="overflow-x-auto">
          <div className="min-w-[480px]">
            <div className="grid h-[34px] grid-cols-[minmax(0,1fr)_72px_96px_96px_16px] items-center gap-3 border-b border-[#EEF0F3] px-5 font-mono text-[10.5px] tracking-[0.08em] text-fg-tertiary">
              <span>{user.role === 'coach' ? S.admin.bindings.student : S.admin.bindings.coach}</span><span>{S.admin.bindings.status}</span><span className="text-right">{S.admin.bindings.submittedAt}</span><span className="text-right">{S.admin.bindings.respondedAt}</span><span/>
            </div>
            {rows.map(binding => {
              const isCoach = binding.coachId === user.id
              const counterpartId = isCoach ? binding.studentId : binding.coachId
              const counterpartName = displayName(isCoach ? binding.studentName : binding.coachName)
              return <button type="button" key={binding.id} onClick={() => openUser(counterpartId, counterpartName)} className="grid h-[52px] w-full grid-cols-[minmax(0,1fr)_72px_96px_96px_16px] items-center gap-3 border-b border-[#EEF0F3] px-5 text-left last:border-0 hover:bg-s2">
                <span className="truncate font-medium">{counterpartName}</span><span><Badge spec={bindBadge(binding.status)}/></span><span className="text-right font-mono text-xs text-fg-tertiary">{dateOnly(binding.submittedAt)}</span><span className="text-right font-mono text-xs text-fg-tertiary">{dateOnly(binding.respondedAt)}</span><span className="text-fg-tertiary"><Icon name="chevron" size={14}/></span>
              </button>
            })}
          </div>
        </div>}
      </Card>
    </div>
  </div>
}

const exerciseTypeLabel = (type: string): string => S.common.exerciseType[type as keyof typeof S.common.exerciseType] ?? type

function ExerciseUsagePage({ state }: { state: ResourceState<Awaited<ReturnType<typeof getAdminExerciseUsage>>> }) {
  const [search, setSearch] = useState('')
  const rows = useMemo(() => {
    const query = normalizeTraditionalInput(search.trim()).toLowerCase()
    return (state.data?.exercises ?? [])
      .map((exercise, sourceIndex) => ({ exercise, sourceIndex }))
      .filter(({ exercise }) => !query
        || normalizeTraditionalInput(exercise.name).toLowerCase().includes(query)
        || (exercise.name_en?.toLowerCase().includes(query) ?? false)
        || normalizeTraditionalInput(exerciseTypeLabel(exercise.exercise_type)).toLowerCase().includes(query))
      .sort((a, b) => b.exercise.plan_count - a.exercise.plan_count || a.sourceIndex - b.sourceIndex)
      .map(({ exercise }) => exercise)
  }, [search, state.data])
  return (
    <div className="flex max-w-[1200px] flex-col gap-5" data-testid="admin-exercises">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={search} onChange={setSearch} placeholder={S.admin.exercises.search}/>

      </div>
      <Card className="overflow-x-auto">
        <div className="min-w-[720px]">
          <div className="grid h-10 grid-cols-[minmax(220px,1fr)_160px_150px_150px] items-center gap-3 border-b border-border px-4 font-mono text-[10.5px] uppercase tracking-[0.08em] text-fg-tertiary">
            <span>{S.admin.exercises.name}</span><span>{S.admin.exercises.type}</span><span>{S.admin.exercises.planUses}</span><span>{S.admin.exercises.coachUses}</span>
          </div>
          {state.loading ? <SkeletonRows/> : state.error ? <ErrorState retry={state.retry}/> : rows.length === 0
            ? <EmptyState text={search.trim() ? S.admin.exercises.noMatch : S.admin.exercises.empty} clear={search.trim() ? () => setSearch('') : undefined}/>
            : <>{rows.map((exercise: AdminExerciseUsage) => (
              <div key={exercise.exercise_id} className="grid h-12 grid-cols-[minmax(220px,1fr)_160px_150px_150px] items-center gap-3 border-b border-[#EEF0F3] px-4">
                <span className="truncate font-medium">{fmt.exerciseName(exercise)}</span>
                <span className="text-[12.5px] text-fg-secondary">{exerciseTypeLabel(exercise.exercise_type)}</span>
                <span className="font-mono text-[12.5px] tabular-nums">{exercise.plan_count}</span>
                <span className="font-mono text-[12.5px] text-fg-secondary tabular-nums">{exercise.coach_count}</span>
              </div>
            ))}<div className="px-4 py-2.5 text-[11.5px] text-fg-tertiary">{S.admin.exercises.rowsHint(rows.length)}</div></>}
        </div>
      </Card>
    </div>
  )
}

function ReportsPage({ state, openUser, onToast }: {
  state: ResourceState<{ reports: ContentReport[] }>
  openUser: (id: string, label: string) => void
  onToast: (message: string) => void
}) {
  const deciding = useRef(false)
  const [busy, setBusy] = useState(false)
  const labels = S.admin.reports
  const decide = async (id: string, action: ReportDecision) => {
    if (deciding.current) return
    deciding.current = true
    setBusy(true)
    try {
      await decideAdminReport(id, action)
      state.retry()
    } catch (error) {
      if (error instanceof ApiException && error.status === 409) {
        onToast(labels.alreadyHandled)
        state.retry()
      } else onToast(errorText(error))
    } finally {
      deciding.current = false
      setBusy(false)
    }
  }
  const account = (user: ContentReport['reporter']) => {
    const name = user.display_name || user.id
    return <><button type="button" className="font-semibold underline" onClick={() => openUser(user.id, name)}>{name}</button><Badge spec={roleBadge(user.role)}/></>
  }
  const time = (iso: string) => <time dateTime={iso}>{new Date(iso).toLocaleString(resolveLocale(), { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
  if (state.loading) return <Card><SkeletonRows/></Card>
  if (state.error) return <Card><ErrorState retry={state.retry}/></Card>
  const reports = [...(state.data?.reports ?? [])].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  return <Card>{!reports.length && <EmptyState text={S.admin.coachReviews.empty.reports}/>}
    {reports.map(report => <section key={report.id} className="space-y-3 border-b border-border p-5 last:border-0">
      <div className="flex flex-wrap items-center gap-3">
        <strong>{labels.reasons[report.reason]}</strong>
        <span className="text-xs text-fg-tertiary">{time(report.created_at)} · {S.admin.coachReviews.waited(Math.floor(report.age_seconds / 86400), Math.floor(report.age_seconds % 86400 / 3600))}</span>
        {report.overdue && <Badge spec={{ label: labels.overdue, color: '#A81E17', background: '#FFFFFF', border: '#E0B4B0' }}/>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{account(report.reporter)} {labels.reported} {account(report.reported)}</div>
      {report.explanation && <div className="max-w-[560px] rounded-lg bg-s2 p-3"><small className="text-fg-tertiary">{labels.explanation}</small><p className="whitespace-pre-wrap break-words">{report.explanation}</p></div>}
      {report.items.map(item => <div key={item.kind + item.id} className="max-w-[560px] rounded-lg bg-s2 p-3">
        <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-fg-tertiary">
          {item.video_url ? labels.video : item.image_url ? labels.image : item.kind === 'feedback' ? S.block.feedback : S.chat.messages} · {time(item.sent_at)}
          {item.removed && <span>{labels.removed}</span>}
        </div>
        {item.text && <p className="whitespace-pre-wrap break-words">{item.text}</p>}
        {item.image_url && <a href={item.image_url} target="_blank" rel="noreferrer"><img src={item.image_url} alt={labels.image} className="max-h-40 max-w-full rounded-md"/></a>}
        {item.video_url && <a href={item.video_url} target="_blank" rel="noreferrer" aria-label={labels.video} className="relative inline-flex overflow-hidden rounded-md bg-s3">
          <video src={item.video_url} preload="metadata" className="h-28 w-52 object-contain"/>
          <span aria-hidden="true" className="absolute inset-0 grid place-items-center text-xl">▶</span>
        </a>}
      </div>)}
      <div className="flex gap-2">{report.items.length ? <>
        <button type="button" className="admin-secondary" disabled={busy} onClick={() => void decide(report.id, 'keep')}>{S.admin.coachReviews.keep}</button>
        <button type="button" className="admin-primary" disabled={busy} onClick={() => void decide(report.id, 'delete')}>{labels.deleteItems(report.items.length)}</button>
      </> : <button type="button" className="admin-secondary" disabled={busy} onClick={() => void decide(report.id, 'close')}>{S.common.close}</button>}</div>
    </section>)}
  </Card>
}

function AdminRail({ page, pending, reportCount, navigate, onLogout }: { page: AdminPage; pending: number; reportCount: number; navigate: (page: RootPage) => void; onLogout: () => void }) {
  const tabs: RootPage[] = ['overview', 'applications', 'users', 'exercises', 'reports', 'coachReviews', 'vip']
  const activeRoot = page === 'userDetail' ? 'users' : page
  return <nav aria-label={S.admin.navigation} className="flex w-24 flex-none flex-col items-center border-r border-border bg-s1 px-2.5 py-[18px]">
    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border-strong text-lg font-black">M</div>
    <div className="mt-2 rounded border border-[#E0B4B0] px-1.5 py-px font-mono text-[9.5px] tracking-[0.1em] text-[#A81E17]">ADMIN</div>
    <div className="mt-[18px] flex w-full flex-col gap-1">{tabs.map(tab => <button type="button" key={tab} onClick={() => navigate(tab)} aria-current={activeRoot === tab ? 'page' : undefined} className={`relative flex flex-col items-center gap-[5px] rounded-lg py-[11px] text-[11.5px] ${activeRoot === tab ? 'bg-s3 font-semibold text-fg' : 'text-fg-tertiary hover:bg-s2 hover:text-fg'}`}><Icon name={tab === 'vip' || tab === 'coachReviews' ? 'applications' : tab}/><span>{pageTitle(tab)}</span>{((tab === 'applications' && pending > 0) || (tab === 'reports' && reportCount > 0)) && <span className="admin-count absolute left-[46px] top-1.5" style={tab === 'reports' ? { background: '#A81E17' } : undefined}>{tab === 'reports' ? reportCount : pending}</span>}</button>)}</div>
    <div className="flex-1"/><div className="mt-4 h-px w-full bg-border"/><div className="mt-3.5 flex h-8 w-8 items-center justify-center rounded-full bg-s3 text-[13px] font-bold" title={S.admin.detail.founder}>{S.admin.detail.founderInitial}</div><button type="button" aria-label={S.common.signOut} onClick={onLogout} className="mt-2.5 flex h-11 w-11 items-center justify-center rounded-md text-fg-tertiary hover:bg-s2"><Icon name="logout" size={18}/></button>
  </nav>
}

export function AdminWorkspace({ onLogout }: Props) {
  const [page, setPage] = useState<AdminPage>('overview')
  const [backPage, setBackPage] = useState<RootPage>('overview')
  const [userId, setUserId] = useState<string | null>(null)
  const [userLabel, setUserLabel] = useState('')
  const [toast, setToast] = useState('')
  const [reviewBusy, setReviewBusy] = useState(false)
  const [mailFailures, setMailFailures] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 6000)
    return () => window.clearTimeout(timer)
  }, [toast])
  const [applications, setApplications] = useState<CoachApplication[] | null>(null)
  const applicationState = useResource('applications', getCoachApplications)
  useEffect(() => { if (applicationState.data) { setApplications(applicationState.data); setMailFailures({}) } }, [applicationState.data])
  const reports = useResource(page === 'reports' ? 'reports' : 'report-count', getAdminReports)
  const overview = useResource(page === 'overview' ? 'overview' : null, getAdminOverview)
  // The overview endpoint omits email; the existing users endpoint supplies the recent-registration table.
  const users = useResource(page === 'users' || page === 'overview' ? 'users' : null, getAdminUsers)
  const userDetail = useResource(page === 'userDetail' && userId ? `user:${userId}` : null, () => getAdminUser(userId as string))
  const bindings = useResource(page === 'userDetail' ? 'bindings' : null, getAdminBindings)
  const exercises = useResource(page === 'exercises' ? 'exercises' : null, getAdminExerciseUsage)
  const navigate = (next: RootPage) => { setPage(next); setUserId(null) }
  const openUser = (id: string, label: string) => { setBackPage(page === 'userDetail' ? backPage : page); setUserId(id); setUserLabel(label); setPage('userDetail') }
  const active = page === 'reports' ? reports : page === 'overview' ? overview : page === 'users' ? users : page === 'userDetail' ? userDetail : page === 'exercises' ? exercises : applicationState
  const leaf = page === 'userDetail' ? (userDetail.data ? displayName(userDetail.data.user.displayName, userDetail.data.user.phone) : userLabel) : pageTitle(page)
  const pending = applications?.filter(item => item.status === 'pending').length ?? 0
  const subtitle = page === 'overview' ? S.admin.overview.updated(overview.updatedAt?.toLocaleTimeString(resolveLocale(), { hour: '2-digit', minute: '2-digit', hour12: false }) ?? '—') : page === 'applications' ? S.admin.applications.subtitle : ''
  const refresh = () => {
    active.retry()
    if (page === 'userDetail') bindings.retry()
    if (page === 'overview') {
      applicationState.retry()
      users.retry()
      reports.retry()
    }
  }
  return <div className="flex h-screen overflow-hidden bg-bg font-sans text-sm leading-[1.4] text-fg" data-testid="admin-workspace">
    <AdminRail page={page} pending={pending} reportCount={reports.data?.reports?.length ?? 0} navigate={navigate} onLogout={onLogout}/>
    <div className="relative min-w-0 flex-1 overflow-y-auto">
      {active.loading && <div className="absolute inset-x-0 top-0 z-30 h-0.5 overflow-hidden"><div className="admin-loadbar absolute top-0 h-0.5 w-[30%] bg-[#111827]"/></div>}
      <main className={`flex min-w-0 max-w-[1240px] flex-col px-10 pb-12 ${page === 'userDetail' ? 'gap-6 pt-7' : page === 'overview' ? 'gap-7 pt-9' : 'gap-5 pt-9'}`}>
        {page !== 'users' && page !== 'exercises' && page !== 'coachReviews' && page !== 'vip' && <header className="flex flex-wrap items-end justify-between gap-4">
          {page === 'userDetail' ? <div className="flex items-center gap-2 text-[13px]"><button type="button" onClick={() => navigate(backPage)} className="flex items-center gap-1.5 text-fg-secondary"><Icon name="back" size={15}/>{pageTitle(backPage)}</button><span>/</span><span>{leaf}</span></div> : <div><h1 className="text-[26px] font-bold tracking-[-0.01em]">{leaf}</h1><p className="mt-1 text-[13px] text-fg-tertiary">{subtitle}</p></div>}
          <button type="button" onClick={refresh} disabled={active.loading || reviewBusy} className="admin-secondary">{S.admin.refresh}</button>
        </header>}
        {page === 'reports' && <ReportsPage state={reports} openUser={openUser} onToast={setToast}/>}
        {page === 'vip' && <VipPage/>}
        {page === 'coachReviews' && <CoachReviewsPage onToast={setToast}/>}
        {page === 'applications' && <ApplicationsPage applications={applications} loading={applicationState.loading} error={applicationState.error} retry={applicationState.retry} onChange={setApplications} onToast={setToast} mailFailures={mailFailures} onMailResult={setMailFailures} busy={reviewBusy} onBusyChange={setReviewBusy}/>}
        {page === 'overview' && <OverviewPage state={overview} applications={applications} applicationsLoading={applicationState.loading} applicationsError={applicationState.error} retryApplications={applicationState.retry} users={users} openUser={openUser} navigate={navigate}/>}
        {page === 'users' && <UsersPage state={users} openUser={openUser}/>}
        {page === 'userDetail' && <UserDetailPage state={userDetail} bindings={bindings} openUser={openUser} onToast={setToast}/>}
        {page === 'exercises' && <CustomExercisesPage refreshUsage={exercises.retry} onToast={setToast}><ExerciseUsagePage state={exercises}/></CustomExercisesPage>}
      </main>
    </div>
    {toast && <div role="status" className="fixed bottom-7 left-1/2 z-[60] max-w-[calc(100vw-48px)] -translate-x-1/2 rounded-lg border border-border-strong bg-[#111827] px-[18px] py-[11px] text-[13px] text-[#FFFFFF]">{toast}</div>}
  </div>
}

type CoachReviewPage = 'roster' | 'submissions' | 'reports' | 'words'

function useCoachReviewWrite(onToast: (text: string) => void, refresh: () => void) {
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const run = async (write: () => Promise<unknown>) => {
    if (!ADMIN_COACH_REVIEWS_WRITE_ENABLED || writing.current) return false
    writing.current = true
    setBusy(true)
    try {
      await write()
      onToast(S.admin.coachReviews.saved)
      refresh()
      return true
    } catch (error) {
      const errors: Record<string, string> = S.admin.coachReviews.errors
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
      onToast(errors[code] ?? errorText(error))
      return false
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  return { busy, run, disabled: busy || !ADMIN_COACH_REVIEWS_WRITE_ENABLED }
}

function CoachReviewsPage({ onToast }: { onToast: (text: string) => void }) {
  const [page, setPage] = useState<CoachReviewPage>('roster')
  const labels = S.admin.coachReviews
  return <div className="flex flex-col gap-5" data-testid="admin-coach-reviews">
    <h1 className="text-[26px] font-bold tracking-[-0.01em]">{S.admin.page.coachReviews}</h1>
    <div className="overflow-x-auto"><FilterChips options={(Object.keys(labels.pages) as CoachReviewPage[]).map(key => [key, labels.pages[key]])} value={page} onChange={setPage}/></div>
    {!ADMIN_COACH_REVIEWS_WRITE_ENABLED && <p className="text-fg-tertiary">{labels.writeDisabled}</p>}
    {page === 'roster' && <CoachRosterPage onToast={onToast}/>}
    {page === 'submissions' && <CoachSubmissionsPage onToast={onToast}/>}
    {page === 'reports' && <CoachReportsPage onToast={onToast}/>}
    {page === 'words' && <CoachReviewWordsPage onToast={onToast}/>}
  </div>
}

function readRosterFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })
}

const coachFieldClass = 'mt-1 h-9 w-full rounded-md border border-border bg-s1 px-3 text-[13px] text-fg outline-none focus:border-[#111827]'

function ListedCoachForm({ coach, disabled, save, cancel }: { coach: AdminListedCoach; disabled: boolean; save: (input: ListedCoachInput) => void; cancel: () => void }) {
  const labels = S.admin.coachReviews
  const textFields = ['name', 'nickname', 'gender', 'douyin_handle', 'douyin_url', 'province', 'city', 'competition_class', 'certifications'] as const
  const optional = new Set<string>(['competition_class', 'certifications'])
  return <Card><CardHeader title={labels.editTitle}/><form className="p-5" onSubmit={event => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const text = (key: string) => String(data.get(key) ?? '').trim()
    const numeric = (key: string) => text(key) === '' ? null : Number(text(key))
    save({ name: text('name'), nickname: text('nickname'), gender: text('gender'), douyin_handle: text('douyin_handle'), douyin_url: text('douyin_url'), province: text('province'), city: text('city'), gyms: text('gyms').split(/[;；、]/).map(value => value.trim()).filter(Boolean), teaching_mode: text('teaching_mode') as ListedCoachInput['teaching_mode'], best_total_kg: numeric('best_total_kg'), competition_class: text('competition_class') || null, equipment: (text('equipment') || null) as ListedCoachInput['equipment'], certifications: text('certifications') || null, coaching_years: numeric('coaching_years') })
  }}>
    <fieldset disabled={disabled} className="grid grid-cols-2 gap-4 max-[800px]:grid-cols-1">
      {textFields.map(key => <label key={key} className="text-xs text-fg-secondary">{labels.fields[key]}<input name={key} defaultValue={coach[key] ?? ''} required={!optional.has(key)} type={key === 'douyin_url' ? 'url' : 'text'} maxLength={key === 'douyin_url' ? 1000 : 200} className={coachFieldClass}/></label>)}
      <label className="text-xs text-fg-secondary">{labels.fields.gyms}<input name="gyms" defaultValue={coach.gyms.join('; ')} required className={coachFieldClass}/><span className="mt-1 block text-fg-tertiary">{labels.gymHint}</span></label>
      <label className="text-xs text-fg-secondary">{labels.fields.teaching_mode}<select name="teaching_mode" defaultValue={coach.teaching_mode} className={coachFieldClass}><option value="线下">{labels.modes.offline}</option><option value="线上">{labels.modes.online}</option><option value="线上+线下">{labels.modes.both}</option></select></label>
      <label className="text-xs text-fg-secondary">{labels.fields.equipment}<select name="equipment" defaultValue={coach.equipment ?? ''} className={coachFieldClass}><option value="">{labels.optional}</option><option value="无装备">{labels.equipment.raw}</option><option value="单层装备">{labels.equipment.single}</option><option value="多层装备">{labels.equipment.multi}</option></select></label>
      {(['best_total_kg', 'coaching_years'] as const).map(key => <label key={key} className="text-xs text-fg-secondary">{labels.fields[key]}<input name={key} type="number" min="0" step="any" defaultValue={coach[key] ?? ''} className={coachFieldClass}/></label>)}
    </fieldset>
    <div className="mt-5 flex justify-end gap-2"><button type="button" className="admin-secondary" disabled={disabled} onClick={cancel}>{labels.cancel}</button><button type="submit" className="admin-primary" disabled={disabled}>{labels.save}</button></div>
  </form></Card>
}

function CoachRosterPage({ onToast }: { onToast: (text: string) => void }) {
  const labels = S.admin.coachReviews
  const [status, setStatus] = useState<'published' | 'hidden'>('published')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<AdminListedCoach | null>(null)
  const [result, setResult] = useState<CoachRosterImportResult | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const state = useResource(`roster:${status}:${search}`, () => getAdminListedCoaches({ status, q: search.trim() }))
  const write = useCoachReviewWrite(onToast, state.retry)
  return <div className="flex flex-col gap-5">
    <PageHeader title={labels.pages.roster} subtitle="" loading={state.loading || write.busy} refresh={state.retry}/>
    <div className="flex flex-wrap items-center gap-3">
      <FilterChips options={[["published", labels.status.published], ['hidden', labels.status.hidden]]} value={status} onChange={setStatus}/>
      <SearchBox value={search} onChange={value => setSearch(value.slice(0, 200))} placeholder={labels.search}/>
      <button type="button" className="admin-primary" disabled={write.disabled} onClick={() => fileInput.current?.click()}>{labels.import}</button>
      <input ref={fileInput} type="file" accept=".csv,text/csv" aria-label={labels.import} className="hidden" disabled={write.disabled} onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void write.run(async () => { setResult(null); setResult(await importCoachRoster(await readRosterFile(file))) })
      }}/>
    </div>
    {result && <Card className="px-5 py-4"><p role="status">{labels.importResult(result.created, result.updated, result.skipped)}</p>{result.skips.length > 0 && <details className="mt-2 text-xs text-fg-secondary"><summary className="cursor-pointer">{labels.skipDetails}</summary><ul className="mt-2 space-y-1">{result.skips.map((skip, index) => <li key={`${skip.row}:${index}`}>{labels.skipRow(skip.row, labels.skipReasons[skip.reason])}</li>)}</ul></details>}</Card>}
    {editing && <ListedCoachForm key={editing.id} coach={editing} disabled={write.disabled} cancel={() => setEditing(null)} save={input => { void write.run(() => updateAdminListedCoach(editing.id, input)).then(saved => { if (saved) setEditing(null) }) }}/>}
    <Card><CardHeader title={labels.pages.roster}/>{state.loading ? <SkeletonRows/> : state.error ? <ErrorState retry={state.retry}/> : !state.data?.coaches.length ? <EmptyState text={labels.empty.roster}/> : <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-[13px]">
      <thead className="border-b border-border text-xs text-fg-tertiary"><tr>{[labels.nameAndNickname, labels.fields.douyin_handle, labels.region, labels.fields.teaching_mode, labels.statusLabel, labels.actions].map(title => <th key={title} className="px-4 py-3 font-medium">{title}</th>)}</tr></thead>
      <tbody>{state.data.coaches.map(coach => <tr key={coach.id} className="border-b border-border last:border-0"><td className="px-4 py-3"><span className="font-medium">{coach.name}</span><span className="mt-1 block text-xs text-fg-tertiary">{coach.nickname}</span></td><td className="px-4 py-3">{coach.douyin_handle}</td><td className="px-4 py-3">{coach.province} · {coach.city}</td><td className="px-4 py-3">{coachTeachingMode(coach.teaching_mode)}</td><td className="px-4 py-3"><Badge spec={{ ...bindBadge(coach.status === 'published' ? 'accepted' : 'cancelled'), label: labels.status[coach.status] }}/></td><td className="px-4 py-3"><div className="flex gap-2"><button type="button" className="admin-secondary" disabled={write.disabled} onClick={() => setEditing(coach)}>{labels.edit}</button><button type="button" className="admin-secondary" disabled={write.disabled} onClick={() => { void write.run(() => setAdminListedCoachStatus(coach.id, coach.status === 'published' ? 'hidden' : 'published')) }}>{coach.status === 'published' ? labels.hide : labels.restore}</button></div></td></tr>)}</tbody>
    </table></div>}</Card>
  </div>
}

function coachTeachingMode(mode: ListedCoachInput['teaching_mode']) {
  const labels = S.admin.coachReviews.modes
  return mode === '线下' ? labels.offline : mode === '线上' ? labels.online : labels.both
}

function coachEquipment(equipment: ListedCoachInput['equipment']) {
  const labels = S.admin.coachReviews.equipment
  return equipment === '无装备' ? labels.raw : equipment === '单层装备' ? labels.single : equipment === '多层装备' ? labels.multi : '—'
}

function CoachSubmissionsPage({ onToast }: { onToast: (text: string) => void }) {
  const labels = S.admin.coachReviews
  const state = useResource('review-submissions', getAdminCoachSubmissions)
  const write = useCoachReviewWrite(onToast, state.retry)
  return <div className="flex flex-col gap-5">
    <PageHeader title={labels.pages.submissions} subtitle="" loading={state.loading || write.busy} refresh={state.retry}/>
    <Card><CardHeader title={labels.pages.submissions}/>{state.loading ? <SkeletonRows/> : state.error ? <ErrorState retry={state.retry}/> : !state.data?.coaches.length ? <EmptyState text={labels.empty.submissions}/> : state.data.coaches.map(coach => <CoachSubmissionRow key={coach.id} coach={coach} disabled={write.disabled} decide={(action, reason) => { void write.run(() => decideAdminCoachSubmission(coach.id, action, reason)) }}/>)}</Card>
  </div>
}

function CoachSubmissionRow({ coach, disabled, decide }: { coach: AdminListedCoach; disabled: boolean; decide: (action: 'approve' | 'reject', reason?: string) => void }) {
  const labels = S.admin.coachReviews
  const [reason, setReason] = useState('')
  return <section className="border-b border-border p-5 last:border-0">
    <h2 className="text-[15px] font-semibold">{coach.name} · {coach.nickname}</h2>
    <p className="mt-1 text-xs text-fg-tertiary">{labels.submittedAt} · {dateOnly(coach.created_at)}</p>
    <dl className="my-4 grid grid-cols-2 gap-x-6 gap-y-3 max-[800px]:grid-cols-1">{(Object.keys(labels.fields) as Array<keyof ListedCoachInput>).map(key => <div key={key} className="min-w-0"><dt className="text-xs text-fg-tertiary">{labels.fields[key]}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-[13px]">{key === 'teaching_mode' ? coachTeachingMode(coach.teaching_mode) : key === 'gyms' ? coach.gyms.join(' · ') : key === 'equipment' ? coachEquipment(coach.equipment) : coach[key] ?? '—'}</dd></div>)}</dl>
    <div className="flex flex-wrap items-center gap-2"><input aria-label={labels.rejectReason} placeholder={labels.rejectReason} maxLength={1000} value={reason} disabled={disabled} onChange={event => setReason(event.target.value)} className={`${coachFieldClass} max-w-[320px]`}/><button type="button" className="admin-primary" disabled={disabled} onClick={() => decide('approve')}>{labels.approve}</button><button type="button" className="admin-secondary" disabled={disabled} onClick={() => decide('reject', reason.trim() || undefined)}>{labels.reject}</button></div>
  </section>
}

function CoachReportsPage({ onToast }: { onToast: (text: string) => void }) {
  const labels = S.admin.coachReviews
  const state = useResource('review-reports', getAdminCoachReviewReports)
  const write = useCoachReviewWrite(onToast, state.retry)
  return <div className="flex flex-col gap-5">
    <PageHeader title={labels.pages.reports} subtitle={labels.reportHint} loading={state.loading || write.busy} refresh={state.retry}/>
    <Card><CardHeader title={labels.pages.reports}/>{state.loading ? <SkeletonRows/> : state.error ? <ErrorState retry={state.retry}/> : !state.data?.reports.length ? <EmptyState text={labels.empty.reports}/> : state.data.reports.map(report => <section key={report.review_id} className="border-b border-border p-5 last:border-0">
      <div className="mb-3 flex flex-wrap items-center gap-3"><span className="font-semibold tabular-nums">{labels.reportCount(report.report_count)}</span><span className="text-xs text-fg-tertiary">{labels.waited(Math.floor(report.age_seconds / 86400), Math.floor(report.age_seconds % 86400 / 3600))}</span>{report.overdue && <Badge spec={{ label: labels.overdue, color: '#A81E17', background: '#FFFFFF', border: '#E0B4B0', weight: 700 }}/>}</div>
      <p className="whitespace-pre-wrap break-words text-[13px] leading-6">{report.body}</p>
      {report.deleted_at && <p className="mt-2 text-xs text-fg-tertiary">{labels.deleted}</p>}
      <ul className="my-3 space-y-1 text-xs text-fg-secondary">{report.reasons.map(reason => <li key={reason.id} className="whitespace-pre-wrap break-words">{labels.reasons[reason.reason]}{reason.explanation ? ` · ${reason.explanation}` : ''}</li>)}</ul>
      <div className="flex gap-2"><button type="button" className="admin-secondary" disabled={write.disabled} onClick={() => { void write.run(() => decideAdminCoachReviewReport(report.review_id, 'keep')) }}>{labels.keep}</button><button type="button" className="admin-primary" disabled={write.disabled} onClick={() => { void write.run(() => decideAdminCoachReviewReport(report.review_id, 'delete')) }}>{labels.deleteReview}</button></div>
    </section>)}</Card>
  </div>
}

function CoachReviewWordsPage({ onToast }: { onToast: (text: string) => void }) {
  const labels = S.admin.coachReviews
  const state = useResource('review-words', getAdminCoachReviewWords)
  const write = useCoachReviewWrite(onToast, state.retry)
  const [word, setWord] = useState('')
  return <div className="flex flex-col gap-5">
    <PageHeader title={labels.pages.words} subtitle="" loading={state.loading || write.busy} refresh={state.retry}/>
    <form className="flex items-center gap-2" onSubmit={event => {
      event.preventDefault()
      if (word.trim()) void write.run(() => addAdminCoachReviewWord(word.trim())).then(saved => { if (saved) setWord('') })
    }}><input aria-label={labels.word} placeholder={labels.word} value={word} onChange={event => setWord(event.target.value)} required maxLength={100} disabled={write.disabled} className={`${coachFieldClass} max-w-[320px]`}/><button type="submit" className="admin-primary" disabled={write.disabled || !word.trim()}>{labels.addWord}</button></form>
    <Card><CardHeader title={labels.pages.words}/>{state.loading ? <SkeletonRows/> : state.error ? <ErrorState retry={state.retry}/> : !state.data?.words.length ? <EmptyState text={labels.empty.words}/> : state.data.words.map(item => <div key={item.id} className="flex items-center justify-between gap-4 border-b border-border px-5 py-3 last:border-0"><span className="min-w-0 break-words">{item.word}</span><button type="button" className="admin-secondary shrink-0" disabled={write.disabled} onClick={() => { void write.run(() => deleteAdminCoachReviewWord(item.id)) }}>{labels.deleteWord}</button></div>)}</Card>
  </div>
}
