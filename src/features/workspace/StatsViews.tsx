import { failedAttemptLabel, formatActualReps } from '../plan-editor/actualReps'
import { normalizeTraditionalInput } from '../../i18n/stable-zh'
import { useEffect, useMemo, useState } from 'react'
import { getExerciseStats, getExerciseStatsOverview } from '../../api/coach'
import { getStudentOnboarding } from '../../api/plans'
import type {
  CoachStudent,
  ExerciseStatsDetail,
  ExerciseStatsOverview,
  StudentOnboardingProfile,
} from '../../api/types'
import type { ExerciseIndex } from '../plan-editor/exerciseIndex'
import type { Catalog } from '../plan-editor/mapping'
import { PageTop, kg, profileLine, shortDate } from './WorkspaceCommon'
import { StudentPlanCapacityCard } from './StudentPlanCapacityCard'
import { fmt, S } from '../../i18n/strings'

export function RmStrip({ detail, weight }: { detail: ExerciseStatsDetail; weight?: number | null }) {
  // Main lift = backend supplies a 登记 1RM reference (null for non-main lifts). Show the
  // strip whenever it's a main lift — even with no logged data yet, the 登记 1RM still
  // matters. e1RM reads「—」until the student has eligible sets; the % needs e1RM.
  if (!detail.e1rm && detail.one_rm_reference == null) return null
  const percent = detail.e1rm && weight != null ? Math.round(weight / Number(detail.e1rm.value) * 100) : null
  return <div className="rm-strip"><span><b>{detail.e1rm ? kg(detail.e1rm.value) : '—'}</b><small>{S.stats.board.e1rmBackend}</small></span><span><b>{kg(detail.one_rm_reference)}</b><small>{S.stats.board.registered1rm}</small></span>{percent != null && weight != null && <span><b className="red">{percent}%</b><small>{S.stats.board.weightRatioE1rm(weight)}</small></span>}</div>
}
export function SessionDetail({ detail, limit = 6 }: { detail: ExerciseStatsDetail; limit?: number }) {
  return <div className="sessions">{detail.recent_sessions.slice(0, limit).map((s) => <section className="session" key={s.date}><header><b>{shortDate(s.date)}</b><span>{S.common.countSets(s.sets.length)}</span></header>{s.sets.map((set) => <div className="set-line" key={set.set_index}><span>{set.set_index}</span><b>{kg(set.weight_kg)}kg × {formatActualReps(set)}</b><span>{set.rpe ? `@${Number(set.rpe)}` : '—'}</span>{set.assumed && <i>{S.stats.context.importedShort}</i>}{set.has_video && <button title={S.stats.board.playSetVideo}>▶</button>}<em className={set.failed ? 'failed' : ''}>{set.failed ? failedAttemptLabel(set.to_failure) : set.completed ? '✓' : '—'}</em></div>)}</section>)}</div>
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
