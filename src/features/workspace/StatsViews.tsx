import { normalizeTraditionalInput } from '../../i18n/stable-zh'
import { useEffect, useMemo, useState } from 'react'
import { getExerciseStats, getExerciseStatsOverview } from '../../api/coach'
import { getStudentOnboarding } from '../../api/plans'
import type {
  ChatConversation,
  CoachStudent,
  E1rmTrend,
  ExerciseStatsDetail,
  ExerciseStatsOverview,
  LiftFamily,
  PlanResponse,
  StudentOnboardingProfile,
  StudentVideo,
} from '../../api/types'
import type { ExerciseIndex } from '../plan-editor/exerciseIndex'
import type { Catalog } from '../plan-editor/mapping'
import { PageTop, kg, profileLine, shortDate } from './WorkspaceCommon'
import { completionRateTone } from './metricThresholds'
import { type RosterDataByStudent } from './rosterOverview'
import { deriveOverviewBoard, type OverviewBoard, type OverviewTag } from './overviewBoard'
import { OverviewTags } from './OverviewTags'
import { StudentPlanCapacityCard } from './StudentPlanCapacityCard'
import { useGlobalKeyboardHandler } from './globalKeyboard'
import { fmt, S } from '../../i18n/strings'
import { InlineFail, useDelayedLoading } from '../../components/states'
import { isFailedRosterDatum, type FailedRosterDatum } from './rosterOverview'

export function RmStrip({ detail, weight }: { detail: ExerciseStatsDetail; weight?: number | null }) {
  // Main lift = backend supplies a 登记 1RM reference (null for non-main lifts). Show the
  // strip whenever it's a main lift — even with no logged data yet, the 登记 1RM still
  // matters. e1RM reads「—」until the student has eligible sets; the % needs e1RM.
  if (!detail.e1rm && detail.one_rm_reference == null) return null
  const percent = detail.e1rm && weight != null ? Math.round(weight / Number(detail.e1rm.value) * 100) : null
  return <div className="rm-strip"><span><b>{detail.e1rm ? kg(detail.e1rm.value) : '—'}</b><small>{S.stats.board.e1rmBackend}</small></span><span><b>{kg(detail.one_rm_reference)}</b><small>{S.stats.board.registered1rm}</small></span>{percent != null && weight != null && <span><b className="red">{percent}%</b><small>{S.stats.board.weightRatioE1rm(weight)}</small></span>}</div>
}
export function SessionDetail({ detail, limit = 6 }: { detail: ExerciseStatsDetail; limit?: number }) {
  return <div className="sessions">{detail.recent_sessions.slice(0, limit).map((s) => <section className="session" key={s.date}><header><b>{shortDate(s.date)}</b><span>{S.common.countSets(s.sets.length)}</span></header>{s.sets.map((set) => <div className="set-line" key={set.set_index}><span>{set.set_index}</span><b>{kg(set.weight_kg)}kg × {set.reps}</b><span>{set.rpe ? `@${Number(set.rpe)}` : '—'}</span>{set.assumed && <i>{S.stats.context.importedShort}</i>}{set.has_video && <button title={S.stats.board.playSetVideo}>▶</button>}<em className={set.failed ? 'failed' : ''}>{set.failed ? S.common.failure : set.completed ? '✓' : '—'}</em></div>)}</section>)}</div>
}

// ── 总览（mock 1:1 扫视表）──────────────────────────────────────
export const ROSTER_GRID_COLUMNS = '230px minmax(120px, 1fr) 190px 290px 80px'

const E1RM_FAMILIES: LiftFamily[] = ['squat', 'bench', 'deadlift']
const E1RM_FAMILY_ABBR: Record<LiftFamily, string> = { squat: 'S', bench: 'B', deadlift: 'D' }
const E1RM_TREND_ARROWS: Record<E1rmTrend, string> = { up: '↑', flat: '→', down: '↓', new: '' }
/** 趋势方向一律采用后端 e1rm_series[family].trend,前端不重算。 */
export const e1rmTrendArrow = (trend: E1rmTrend | undefined): string => trend ? E1RM_TREND_ARROWS[trend] : ''

export function RosterE1rmBadges({ overview, onRetry }: {
  overview: ExerciseStatsOverview | null | FailedRosterDatum | undefined
  onRetry?: () => void
}) {
  const loading = overview === undefined
  const visibleSkeleton = useDelayedLoading(loading)
  if (loading || visibleSkeleton) {
    return <span className="roster-e1rm roster-e1rm-loading">{visibleSkeleton && <i className="state-cell-skeleton" />}</span>
  }
  if (isFailedRosterDatum(overview)) {
    return <span className="roster-e1rm roster-e1rm-failed"><InlineFail label={S.stats.board.e1rmFetchFailed} retry={() => onRetry?.()} /></span>
  }
  return <span className="roster-lifts">
    <small title={S.stats.board.registered1rm}>PR</small>
    {E1RM_FAMILIES.map(family => {
      const registered = overview?.one_rm?.[family]
      const hasPR = registered != null && Number.isFinite(+registered)
      return <span key={family} className={hasPR ? undefined : 'missing'}><small>{E1RM_FAMILY_ABBR[family]}</small>
        <b>{hasPR ? Math.round(+registered) : '—'}</b></span>
    })}
    <small>e1RM</small>
    {E1RM_FAMILIES.map(family => {
      const series = overview?.e1rm_series?.[family]
      const point = series?.points.at(-1)
      const measured = point && Number.isFinite(+point.value)
      const arrow = measured && e1rmTrendArrow(series?.trend)
      return <span key={family} className={measured ? undefined : 'missing'} data-testid={`roster-e1rm-${family}`}
        title={measured ? S.stats.board.measuredTitle(S.common.liftFamily[family], shortDate(point.date)) : undefined}>
        <small>{E1RM_FAMILY_ABBR[family]}</small><b>{measured ? Math.round(+point.value) : '—'}</b>
        {arrow && <i className={`trend-${series?.trend}`} aria-label={S.stats.board.trendAria(String(series?.trend))}>{arrow}</i>}
      </span>
    })}
  </span>
}

export interface RosterBoardProps {
  students: CoachStudent[]
  selectedStudentId: string
  dataByStudent: RosterDataByStudent
  plansByStudent: Record<string, PlanResponse[]>
  conversations: ChatConversation[] | null
  videosByStudent?: Readonly<Record<string, StudentVideo[] | null | undefined>>
  onOpenVideos?: (studentId: string) => void
  onOpenChat?: (studentId: string) => void
  acceptedId?: string
  board?: OverviewBoard
  onOpenTag?: (studentId: string, tag: OverviewTag) => void
  onSelect: (studentId: string) => void
  onOpen: (studentId: string) => void
  onRetryOverview?: (studentId: string) => void
  onRetryProfile?: (studentId: string) => void
}

function RosterCellState({ loading, width, align = 'right', className = '', children }: {
  loading: boolean
  width: number
  align?: 'left' | 'right'
  className?: string
  children: React.ReactNode
}) {
  const visible = useDelayedLoading(loading)
  if (loading || visible) {
    return <span className={`roster-cell-skeleton ${align} ${className}`.trim()}>{visible && <i className="state-cell-skeleton" style={{ width }} />}</span>
  }
  return <>{children}</>
}

function MissingValue({ className = '' }: { className?: string }) {
  return <span className={`roster-missing ${className}`.trim()}>—</span>
}

function profileMetric(profile: StudentOnboardingProfile | null | undefined): string {
  const weightClass = profile?.target_weight_class?.trim() || '—'
  const rawWeight = profile?.weight_kg == null ? null : Number(profile.weight_kg)
  const weight = rawWeight != null && Number.isFinite(rawWeight) ? rawWeight.toFixed(1) : '—'
  return `${weightClass} · ${weight}`
}

export function RosterBoard({
  students,
  selectedStudentId,
  dataByStudent,
  plansByStudent,
  conversations,
  videosByStudent,
  onOpenVideos,
  onOpenChat,
  acceptedId,
  board: suppliedBoard,
  onOpenTag,
  onSelect,
  onOpen,
  onRetryOverview,
  onRetryProfile,
}: RosterBoardProps) {
  const derivedBoard = useMemo(() => deriveOverviewBoard({ students, dataByStudent, plansByStudent, conversations, videosByStudent }),
    [students, dataByStudent, plansByStudent, conversations, videosByStudent])
  const board = suppliedBoard ?? derivedBoard
  const visibleRows = [...board.attention, ...board.normal]

  useGlobalKeyboardHandler(({ event, editable }) => {
    if (
      editable
      || event.metaKey
      || event.ctrlKey
      || event.altKey
      || event.shiftKey
      || visibleRows.length === 0
    ) return false
    const key = event.key.toLowerCase()
    const currentIndex = visibleRows.findIndex((row) => row.student.id === selectedStudentId)
    if (key === 'j' || key === 'k') {
      event.preventDefault()
      const fallback = key === 'j' ? 0 : visibleRows.length - 1
      const nextIndex = currentIndex < 0
        ? fallback
        : Math.max(0, Math.min(visibleRows.length - 1, currentIndex + (key === 'j' ? 1 : -1)))
      const next = visibleRows[nextIndex]
      if (next) onSelect(next.student.id)
      return true
    }
    if (event.key === 'Enter' && currentIndex >= 0) {
      event.preventDefault()
      onOpen(visibleRows[currentIndex].student.id)
      return true
    }
    return false
  }, 10)

  return (
    <section className={`roster-overview${students.length ? '' : ' roster-preview'}`} aria-label={S.stats.board.overview}>
      <div className="roster-overview-scroll">
      <div
        className="roster-overview-grid roster-overview-head"
        style={students.length ? { gridTemplateColumns: ROSTER_GRID_COLUMNS } : undefined}
        data-grid-columns={ROSTER_GRID_COLUMNS}
      >
        <span>{S.stats.board.athlete}</span>
        <span>{S.workspace.overview.reminders}</span>
        <span>{S.stats.board.fourWeekTraining}</span>
        <span>PR / e1RM</span>
        <span className="roster-cell-right">{S.stats.board.meetDistance}</span>
      </div>
        {students.length > 0 && (['attention', 'normal'] as const).map(section => <section key={section} className={`overview-section ${section}`}>
          <header className="overview-section-head"><i />{S.workspace.overview[section]}<small>{board[section].length}</small></header>
          {board[section].map((row) => {
          const selected = row.student.id === selectedStudentId
          const overviewLoading = row.data.overview === undefined
          const overviewFailed = isFailedRosterDatum(row.data.overview)
          const profileLoading = row.data.profile === undefined && !row.data.profileError
          const recent = row.data.overview && !isFailedRosterDatum(row.data.overview) ? row.data.overview.recent_4w : null
          const hasTrainingCount = recent && recent.total_planned_days > 0 && Number.isFinite(recent.trained_days)
          const completionTone = completionRateTone(row.completionPercent) === 'bad' ? 'bad' : 'ok'
          const distance = row.isRegistered === false
            ? S.stats.board.notRegistered
            : row.isRegistered === null || row.competitionDays == null ? '—' : S.stats.board.days(row.competitionDays)
          return (
            <div
              key={row.student.id}
              className={`roster-overview-grid roster-overview-row${row.student.id === acceptedId ? ' just-accepted' : ''}${selected ? ' selected' : ''}`}
              style={{ gridTemplateColumns: ROSTER_GRID_COLUMNS }}
              data-grid-columns={ROSTER_GRID_COLUMNS}
              data-student-id={row.student.id}
              onClick={() => onSelect(row.student.id)}
              onDoubleClick={() => onOpen(row.student.id)}
            >
              <span className="roster-overview-student">
                <kbd>{row.ordinal}</kbd>
                <b>{row.student.display_name}</b>
                <small className="roster-overview-profile">{profileMetric(row.data.profile)}</small>
              </span>
              {row.student.id === acceptedId && !plansByStudent[row.student.id]?.length
                ? <div className="overview-tags"><span className="overview-tag yellow">{S.workspace.requests.unscheduled}</span></div>
                : <OverviewTags tags={row.tags} onOpen={tag => {
                if (onOpenTag) onOpenTag(row.student.id, tag)
                else if (tag.kind === 'videos') onOpenVideos?.(row.student.id)
                else if (tag.kind === 'chat') onOpenChat?.(row.student.id)
                else onOpen(row.student.id)
              }} />}
              <RosterCellState loading={overviewLoading} width={56} align="left">
                {overviewFailed
                  ? <InlineFail retry={() => onRetryOverview?.(row.student.id)} />
                  : !hasTrainingCount
                    ? <MissingValue className="roster-completion-missing" />
                    : <span className={`roster-completion ${completionTone}`}>
                        <i><em style={{ width: `${Math.min(100, 100 * recent.trained_days / recent.total_planned_days)}%` }} /></i>
                        <span>{recent.trained_days} / {recent.total_planned_days} <small>{S.stats.board.sessionUnit}</small></span>
                      </span>}
              </RosterCellState>
              <RosterE1rmBadges overview={row.data.overview} onRetry={() => onRetryOverview?.(row.student.id)} />
              <RosterCellState loading={profileLoading} width={24}>
                {row.data.profileError
                  ? <span className="roster-cell-right"><InlineFail retry={() => onRetryProfile?.(row.student.id)} /></span>
                  : <span className="roster-number roster-distance">{distance}</span>}
              </RosterCellState>
            </div>
          )
        })}</section>)}
        {students.length === 0 && <>
          <div className="roster-placeholder" aria-hidden="true">{Array.from({ length: 8 }, (_, i) =>
            <div key={i}><i /><i /><i /><i /><i /></div>)}</div>
          <strong className="roster-preview-message">{S.workspace.overview.noStudents}</strong>
        </>}
      </div>
    </section>
  )
}

// ── 单人档案（下钻态，原 StudentBoard 主体不变）───────────────────
export function StudentDetail({ students, studentId, onStudent, onBack, catalog, index }: {
  students: CoachStudent[]
  studentId: string
  onStudent: (id: string) => void
  onBack: () => void
  catalog?: Catalog | null
  index?: ExerciseIndex | null
}) {
  const [overview, setOverview] = useState<ExerciseStatsOverview | null>(null), [profile, setProfile] = useState<StudentOnboardingProfile | null>(null)
  const [exerciseId, setExerciseId] = useState(''), [detail, setDetail] = useState<ExerciseStatsDetail | null>(null), [query, setQuery] = useState('')
  useEffect(() => {
    let current = true
    setOverview(null); setProfile(null); setExerciseId(''); setDetail(null)
    if (!studentId) return () => { current = false }
    void Promise.all([getExerciseStatsOverview(studentId), getStudentOnboarding(studentId)])
      .then(([o, p]) => {
        if (!current) return
        setOverview(o); setProfile(p); setExerciseId(o.exercises[0]?.exercise_id ?? '')
      })
    return () => { current = false }
  }, [studentId])
  useEffect(() => {
    let current = true
    setDetail(null)
    if (studentId && exerciseId) void getExerciseStats(studentId, exerciseId).then((next) => {
      if (current) setDetail(next)
    })
    return () => { current = false }
  }, [studentId, exerciseId])
  const exercises = useMemo(() => overview?.exercises.filter((exercise) => {
    const names = index?.namesById(exercise.exercise_id)
    const needle = normalizeTraditionalInput(query).toLowerCase()
    return normalizeTraditionalInput(exercise.name).toLowerCase().includes(needle) || (names?.name_en?.toLowerCase().includes(needle) ?? false)
  }) ?? [], [index, overview, query])
  return <main className="data-page"><PageTop title={S.stats.board.dashboard} students={students} studentId={studentId} onStudent={onStudent} onBack={onBack} tail={<span className="page-status">{S.stats.board.recentTraining} {shortDate(overview?.last_trained_at)}</span>} />
    <div className="overview-cards"><article><h3>{S.stats.board.registered1rm}</h3><div className="rm-three"><span><b>{kg(overview?.one_rm.squat)}</b><small>{S.common.squat}</small></span><span><b>{kg(overview?.one_rm.bench)}</b><small>{S.common.benchPress}</small></span><span><b>{kg(overview?.one_rm.deadlift)}</b><small>{S.common.deadlift}</small></span></div></article><article><h3>{S.stats.board.profile}</h3><p>{profile ? profileLine(profile) : S.common.loadingEllipsis}</p><p>{profile?.is_competing ? S.stats.board.preparing(shortDate(profile.competition_date), profile.target_weight_class ?? S.stats.board.weightClassMissing) : S.stats.board.noCompetition} · {profile?.injury_notes || S.stats.board.noInjury}</p></article><article><h3>{S.stats.board.lastFourWeeks}</h3><p>{S.stats.board.attendanceOf(overview?.recent_4w.trained_days ?? '—', overview?.recent_4w.total_planned_days ?? '—')}</p><p>{S.stats.board.completion(`${overview ? Math.round(overview.recent_4w.completion_rate * 100) : '—'}%`)}</p></article><StudentPlanCapacityCard studentId={studentId} catalog={catalog} index={index} /></div>
    <div className="board-grid"><aside className="exercise-list"><input placeholder={S.stats.board.searchExercise} value={query} onChange={(e) => setQuery(e.target.value)} />{exercises.map((exercise) => <button className={exerciseId === exercise.exercise_id ? 'active' : ''} onClick={() => setExerciseId(exercise.exercise_id)} key={exercise.exercise_id}><span>{fmt.exerciseName(index?.namesById(exercise.exercise_id) ?? exercise)}</span><small>{S.stats.board.sessions(exercise.session_count)}</small></button>)}</aside><section className="exercise-archive">{detail ? <><div><RmStrip detail={detail} /><h3>{S.stats.board.repsPr}</h3><table className="pr-table"><thead><tr><th>{S.common.reps}</th><th>{S.common.weight}</th><th>{S.stats.board.date}</th></tr></thead><tbody>{detail.rep_prs.map((p) => <tr key={p.reps}><td>{p.reps}RM</td><td>{kg(p.weight_kg)} {p.source === 'imported' && <i>{S.stats.context.importedShort}</i>}</td><td>{shortDate(p.logged_at)}</td></tr>)}</tbody></table><h3>{S.stats.board.lastSixTopSets}</h3><div className="rpe-bars">{detail.recent_sessions.slice(0, 6).reverse().map((s) => { const rpe = Math.max(...s.sets.map((x) => Number(x.rpe ?? 0))); return <span key={s.date}><i style={{ height: `${Math.max(4, rpe * 5)}px` }} /><small>{rpe || '—'}</small></span> })}</div></div><div><h3>{S.stats.board.recentExecution}</h3><SessionDetail detail={detail} /></div></> : <div className="empty-state">{S.stats.board.selectExercise}</div>}</section></div>
  </main>
}

export function StudentBoard(props: RosterBoardProps) {
  return <RosterBoard {...props} />
}
