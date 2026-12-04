import { blockVideo, useVip } from '../../vip/context'
import '../../chat/communication.css'
import type { CommunicationContext } from '../../chat/EditorChat'
import type { PreparedAnnotation } from '../../chat/CommunicationComposer'
import { VideoQueue, videoDate } from '../../chat/VideoQueue'
import { StudentProfile } from './StudentProfile'
import type { StudentProfileProps } from './StudentProfile'
import { useEffect, useRef, useState } from 'react'
import { getExerciseStats } from '../../../api/coach'
import type { CoachFeedbackResponse, ExerciseHistorySession, ExerciseHistorySet, ExerciseStatsDetail, ExerciseStatsOverview, StudentOnboardingProfile, StudentVideo } from '../../../api/types'
import { fmt, S } from '../../../i18n/strings'
import type { ExerciseRow } from '../types'
import { contextRailLevel, historyQuery, historySessions, historyTopSet, metricCells, Profile, RAIL_MODE_KEY } from './ContextRail'
import { kg, shortDate } from '../../workspace/WorkspaceCommon'
import { VideoWorkbench } from '../../workspace/VideoWorkbench'
import type { FeedbackDay, FeedbackEntry } from '../feedbackModel'
import type { FeedbackSession } from '../feedbackSession'
import { useGlobalKeyboardHandler } from '../../workspace/globalKeyboard'
import { DayFeedbackDetail, feedbackDayDate, feedbackDayPlace } from './DayFeedback'
const noRefresh = async () => {}

const setLabel = (set: ExerciseHistorySet) => `${kg(set.weight_kg)}×${set.reps}${set.actual_rir != null ? ` RIR ${set.actual_rir}` : set.rpe ? ` @${Number(set.rpe)}` : ''}`

export function BlockHistory({ renderCommunication, communicationOpen = true, onCommunicationOpenChange, onAnnotationPrepared, feedbackItems = [], student, onStudentChanged, onBeforeUnbind, readOnly = false, datesFailed, onRetryDates, days = [], feedbackFailed, feedbackLoaded, onRetryFeedback, onFeedbackSent, onRefreshFeedback, onOpenDay, hoveredDayId, onHoverDay, studentId, studentName, row, profile, overview, onVideos, onVideoVisibilityChange, videos, entries = [], feedback = null, onFeedbackChange, onHighlight, onVideoViewed, onRefreshVideos }: {
  renderCommunication?: (context: CommunicationContext) => React.ReactNode
  communicationOpen?: boolean
  onCommunicationOpenChange?: (open: boolean) => void
  onAnnotationPrepared?: (videoId: string, image: PreparedAnnotation) => void
  feedbackItems?: readonly CoachFeedbackResponse[]
  student?: StudentProfileProps['student']
  onStudentChanged?: StudentProfileProps['onChanged']
  onBeforeUnbind?: StudentProfileProps['onBeforeUnbind']
  readOnly?: boolean
  datesFailed?: boolean
  onRetryDates?: () => void
  days?: FeedbackDay[]
  feedbackFailed?: boolean
  feedbackLoaded?: boolean
  onRetryFeedback?: () => Promise<void>
  onRefreshFeedback?: () => Promise<void>
  onFeedbackSent?: (item: CoachFeedbackResponse) => void
  onOpenDay?: (day: FeedbackDay) => void
  hoveredDayId?: string | null
  onHoverDay?: (id: string | null) => void
  studentId?: string; studentName: string; row: ExerciseRow | null
  profile?: StudentOnboardingProfile | null; overview?: ExerciseStatsOverview | null
  videos?: StudentVideo[] | null
  entries?: FeedbackEntry[]
  feedback?: FeedbackSession | null
  onFeedbackChange?: (session: FeedbackSession | null, reposition?: boolean) => void
  onHighlight?: (entry: FeedbackEntry | null) => void
  onVideoViewed?: (id: string) => Promise<void>
  onRefreshVideos?: (studentId: string) => Promise<void>
  onVideos?: () => void
  onVideoVisibilityChange?: (open: boolean) => void
}) {
  const annotationEditing = useRef(false)
  const rail = useRef<HTMLElement>(null)
  const { enforced } = useVip()
  const [tab, setTab] = useState<'communication' | 'history'>('communication')
  useEffect(() => { if (feedback?.playerOpen || feedback?.dayId) { setTab('communication'); onCommunicationOpenChange?.(true) } }, [feedback])

  const dayList = useRef<HTMLDivElement>(null)
  const [earlier, setEarlier] = useState(false)
  const selectedDay = days.find(day => day.dayId === feedback?.dayId)
  const daySignature = days.map(day => day.dayId).join(':')
  useEffect(() => {
    if (!feedback || !dayList.current) return
    dayList.current.scrollTop = dayList.current.scrollHeight
    setEarlier(dayList.current.scrollTop > 0)
  }, [!!feedback, daySignature])
  useEffect(() => {
    if (!selectedDay) return
    const selected = [...(dayList.current?.querySelectorAll<HTMLElement>('[data-feedback-day]') ?? [])].find(el => el.dataset.feedbackDay === selectedDay.dayId)
    selected?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedDay?.dayId])
  const [sidebar, setSidebar] = useState<HTMLDivElement | null>(null)
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(RAIL_MODE_KEY) === 'collapsed' } catch { return false } })
  const [ceiling, setCeiling] = useState(4)
  const signature = `${row?.id}:${row?.exerciseId}:${row?.boxes.length}:${row?.reps}`
  const [previous, setPrevious] = useState(signature)
  if (previous !== signature) { setPrevious(signature); setCeiling(4) }
  const query = historyQuery(row, previous === signature ? ceiling : 4)
  const key = query && studentId ? JSON.stringify([studentId, query]) : ''
  // Cache both completed and in-flight queries for the whole mounted page session.
  const cache = useRef(new Map<string, Promise<ExerciseStatsDetail>>())
  const [result, setResult] = useState<{ key: string; detail?: ExerciseStatsDetail; failed?: boolean }>({ key: '' })
  const [retry, setRetry] = useState(0)
  const editorFocus = useRef<HTMLElement | null>(null)
  const detail = result.key === key ? result.detail : undefined
  useEffect(() => {
    if (!query || !studentId) return
    let cancelled = false
    let request = cache.current.get(key)
    if (!request) { request = getExerciseStats(studentId, query.exerciseId, query); cache.current.set(key, request) }
    request.then(detail => { if (!cancelled) setResult({ key, detail }) }).catch(() => {
      cache.current.delete(key)
      if (!cancelled) setResult({ key, failed: true })
    })
    return () => { cancelled = true }
  }, [key, retry]) // key includes every query parameter
  const toggle = () => {
    try { localStorage.setItem(RAIL_MODE_KEY, !collapsed ? 'collapsed' : 'expanded') } catch { /* preference remains usable for this session */ }
    setCollapsed(!collapsed)
  }
  const level = Math.min(contextRailLevel(row), ceiling)
  const { sessions, degraded } = detail && query ? historySessions(detail, query) : { sessions: [], degraded: false }
  const scope = query?.sets ? `${query.sets}${query.reps ? `×${query.reps}` : ''}` : ''
  const isPlaying = (set: ExerciseHistorySet) => !!feedback?.videoId && set.video_id === feedback.videoId
  const closePlayer = () => {
    if (annotationEditing.current) { window.dispatchEvent(new CustomEvent('meetpr:toast', { detail: S.block.finishAnnotation })); return }
    const active = document.activeElement
    const focus = active instanceof HTMLElement && active.closest('.block-cell') ? active : editorFocus.current
    if (feedback) onFeedbackChange?.({ ...feedback, playerOpen: false })
    if (focus?.isConnected) focus.focus({ preventScroll: true })
    // Restoring a name input can open its picker; dismiss that after focus so the
    // next Escape reaches the edit card instead of being consumed by the picker.
    onVideoVisibilityChange?.(false)
  }
  const videoButton = (set: ExerciseHistorySet, session: ExerciseHistorySession) => set.has_video || set.video_id ? <button className={isPlaying(set) ? 'playing' : ''} aria-label={set.video_id ? S.block.play : S.block.videos} onClick={() => {
    if (enforced && blockVideo(videos?.find(v => v.id === set.video_id))) return
    if (!set.video_id) { onVideos?.(); return }
    onVideoVisibilityChange?.(true)
    const video = videos?.find(video => video.id === set.video_id) ?? { id: set.video_id, set_log_id: null, plan_exercise_id: null, content_type: 'video/mp4', size_bytes: 0, filename: '', created_at: session.date, logged_at: session.date, exercise_name: row?.name, name_en: row?.nameEn, set_index: set.set_index, weight_kg: set.weight_kg, reps: set.reps, rpe: set.rpe }
    onFeedbackChange?.({ videoId: video.id, historicalVideo: video, pinnedVideoId: video.viewed_at != null ? video.id : null, playerOpen: true, includeViewed: feedback?.includeViewed ?? false })
  }}>▶</button> : null
  const queueEntries = feedback?.historicalVideo && !entries.some(entry => entry.video.id === feedback.historicalVideo!.id)
    ? [...entries, { video: feedback.historicalVideo, inPlan: false }] : entries
  const activeEntry = queueEntries.find(entry => entry.video.id === feedback?.videoId)
  const activeVideo = activeEntry?.video
  const visibleEntries = queueEntries.filter(entry => feedback?.includeViewed || entry.video.viewed_at == null || entry.video.id === feedback?.pinnedVideoId)
  const visibleIndex = visibleEntries.findIndex(entry => entry.video.id === feedback?.videoId)
  const pending = entries.filter(entry => entry.video.viewed_at == null).length
  const openEntry = (entry?: FeedbackEntry) => {
    if (enforced && blockVideo(entry?.video)) return
    if (annotationEditing.current) { window.dispatchEvent(new CustomEvent('meetpr:toast', { detail: S.block.finishAnnotation })); return }
    if (document.activeElement && rail.current?.contains(document.activeElement)) rail.current.focus({ preventScroll: true })
    onFeedbackChange?.({ videoId: entry?.video.id ?? null, pinnedVideoId: entry?.video.viewed_at != null ? entry.video.id : null, historicalVideo: entry && !entries.some(item => item.video.id === entry.video.id) ? entry.video : undefined, playerOpen: !!entry, includeViewed: feedback?.includeViewed ?? false })
  }
  const exitFeedback = () => {
    if (annotationEditing.current) { window.dispatchEvent(new CustomEvent('meetpr:toast', { detail: S.block.finishAnnotation })); return }
    onFeedbackChange?.(null); onHighlight?.(null)
    if (document.activeElement instanceof HTMLElement && rail.current?.contains(document.activeElement)) document.activeElement.blur()
    if (editorFocus.current?.isConnected) editorFocus.current.focus({ preventScroll: true })
    onVideoVisibilityChange?.(false)
  }
  useEffect(() => { onHighlight?.(feedback ? activeEntry ?? null : null) }, [feedback?.videoId, activeEntry?.rowId, activeEntry?.dayId])
  useEffect(() => { onVideoVisibilityChange?.(!!(feedback?.playerOpen && activeVideo)) }, [feedback?.playerOpen, activeVideo?.id])
  useGlobalKeyboardHandler(({ event, editable }) => {
    if (event.key === 'Escape') {
      if (feedback && editable && event.target instanceof HTMLElement && event.target.matches('.communication-composer textarea,.feedback-workbench textarea,.feedback-workbench input:not([type="range"]),.history-player textarea,.history-player input:not([type="range"])')) {
        event.preventDefault(); event.target.blur(); rail.current?.focus({ preventScroll: true }); return true
      }
      if ((feedback?.playerOpen && activeVideo)) { event.preventDefault(); closePlayer(); return true }
      if (feedback) { event.preventDefault(); exitFeedback(); return true }
      return false
    }
    if (renderCommunication || !feedback || editable || event.metaKey || event.ctrlKey || event.altKey || !(event.target instanceof Node && rail.current?.contains(event.target))) return false
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false
    event.preventDefault()
    const index = entries.findIndex(entry => entry.video.id === feedback.videoId)
    const candidates = event.key === 'ArrowLeft' ? entries.slice(0, index < 0 ? entries.length : index).reverse() : entries.slice(index + 1)
    const next = candidates.find(entry => feedback.includeViewed || entry.video.viewed_at == null)
    if (next) openEntry(next)
    return true
  }, 100)
  const entryName = (entry: FeedbackEntry) => fmt.exerciseName({ name: entry.video.exercise_name || entry.video.filename || S.video.trainingVideo, name_en: entry.video.name_en })
  const entryPlace = (entry: FeedbackEntry) => entry.inPlan ? `W${entry.week} · D${entry.day}` : shortDate(entry.video.logged_at ?? entry.video.created_at)
  const title = activeEntry ? `${entryPlace(activeEntry)} · ${entryName(activeEntry)} · ${S.video.setNumber((activeVideo?.set_index ?? 0) + 1)} ${activeVideo?.weight_kg != null ? kg(activeVideo.weight_kg) : '—'}×${activeVideo?.reps ?? '—'}${activeVideo?.rpe ? ` @${Number(activeVideo.rpe)}` : ''}` : ''
  const currentPlayer = feedback && activeVideo ? { video: activeVideo, title } : null
  const profileContent = <>{(studentId || profile !== undefined) && <Profile profile={profile} compact />}
    <div className="history-metrics">{metricCells({ level: 1, profile, detail: null, overview, reps: 0, weight: null }).map(cell => <div key={cell.label}><b>{cell.value}</b><small>{cell.label}</small></div>)}</div>
    <p>{S.block.historyHint}</p></>
  const historyContent = <div className="block-history-body">
      {!query ? (student && onStudentChanged ? <StudentProfile key={student.id} student={student} onChanged={onStudentChanged} onBeforeUnbind={onBeforeUnbind}>{profileContent}</StudentProfile> : <><h3>{studentName}</h3>{profileContent}</>) : <>
        <nav aria-label={S.block.history} className="history-breadcrumbs">
          <button className={level === 2 ? 'current' : ''} onClick={() => setCeiling(2)}>{fmt.exerciseName({ name: row!.name, name_en: row!.nameEn, custom: row!.custom })}</button>
          {contextRailLevel(row) >= 3 && <><span>›</span><button className={level === 3 ? 'current' : ''} onClick={() => setCeiling(3)}>{S.common.countSets(row!.boxes.length)}</button></>}
          {contextRailLevel(row) >= 4 && <><span>›</span><button className={level === 4 ? 'current' : ''} onClick={() => setCeiling(4)}>{S.block.reps(Number(row!.reps))}</button></>}
        </nav>
        <h3>{degraded ? S.block.recent : `${scope ? `${scope} · ` : ''}${S.block.recent}`} {detail?.e1rm && <small>e1RM {kg(detail.e1rm.value)}</small>}</h3>
        {degraded && <p>{S.block.degraded}</p>}
        {!detail && <p>{result.key === key && result.failed ? <>{S.stats.context.recordsFailed} <button onClick={() => setRetry(value => value + 1)}>{S.common.retry}</button></> : S.stats.context.recordsLoading}</p>}
        {detail && sessions.length === 0 && <p>{S.block.noRecords(degraded ? '' : scope)}{level > 2 && <button onClick={() => setCeiling(level - 1)}>{S.block.back}</button>}</p>}
        {sessions.map((session, index) => {
          const top = historyTopSet(session.sets)
          const withVideo = session.sets.find(set => set.video_id || set.has_video)
          return <details className={`history-session${session.sets.some(isPlaying) ? ' is-playing' : ''}`} key={`${key}:${session.date}:${index}`}>
            <summary><span>{shortDate(session.date)} · {session.prescribed ? `${session.prescribed.sets}×${session.prescribed.reps}` : `${session.sets.length}×${session.sets[0]?.reps ?? '—'}`} · {S.block.top} <b>{top ? setLabel(top) : '—'}</b></span>{withVideo && videoButton(withVideo, session)}</summary>
            {session.sets.map((set, i) => <div className={`history-set${isPlaying(set) ? ' is-playing' : ''}${set.failed ? ' failed' : !set.completed ? ' incomplete' : ''}`} key={`${set.set_index}:${i}`}><span>{set.set_index + 1}</span><b>{setLabel(set)}</b><span>{set.failed ? S.common.failure : set.completed ? '✓' : '—'}</span>{videoButton(set, session)}</div>)}
          </details>
        })}
      </>}
    </div>
  const dayEntries = activeEntry ? queueEntries.filter(entry => videoDate(entry) === videoDate(activeEntry)) : []
  const dayIndex = dayEntries.findIndex(entry => entry.video.id === activeVideo?.id)
  return <><aside ref={rail} data-block-history="" data-feedback-mode={feedback ? "" : undefined} tabIndex={-1} className={`block-history${renderCommunication ? ' unified-rail' : ''}${(renderCommunication ? !communicationOpen : collapsed && !feedback) ? ' collapsed' : ''}`} onMouseDown={event => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active.closest('.block-cell')) editorFocus.current = active
    // History controls never move the edit caret or invoke block-selection gestures.
    if (!renderCommunication && !feedback && !(event.target instanceof HTMLVideoElement) && !(event.target instanceof Element && event.target.closest('.student-profile'))) event.preventDefault()
    event.stopPropagation()
  }}>
    {renderCommunication ? <>
      <header className="communication-head">
        {communicationOpen && <><button type="button" aria-pressed={tab === 'communication'} onClick={() => setTab('communication')}>{S.block.communication}</button><button type="button" aria-pressed={tab === 'history'} onClick={() => setTab('history')}>{S.block.history}</button><small>{studentName}</small></>}
        <button type="button" aria-label={communicationOpen ? S.block.collapseCommunication : S.block.expandCommunication} aria-expanded={communicationOpen} onClick={() => onCommunicationOpenChange?.(!communicationOpen)}>{communicationOpen ? '›' : '‹'}</button>
      </header>
      <div className="communication-pane" hidden={!communicationOpen || tab !== 'communication'}>
        {videos === null ? <p role="alert">{S.block.videosFailed} <button onClick={() => studentId && void onRefreshVideos?.(studentId)}>{S.common.retry}</button></p> : videos === undefined ? <p>{S.common.loadingEllipsis}</p> : <VideoQueue key={studentId} entries={queueEntries} activeId={activeVideo?.id} onOpen={openEntry} onHighlight={onHighlight} />}
        {feedbackFailed && <p role="alert">{S.block.feedbackFailed} <button onClick={() => void onRetryFeedback?.()}>{S.common.retry}</button></p>}
        {activeEntry && <details className="communication-video-tools"><summary>{S.block.coachRpe} · {S.video.markers(0).split(' · ')[0]}</summary><div ref={setSidebar} className="feedback-sidebar" /></details>}
        {renderCommunication({ communicationVisible: communicationOpen && tab === 'communication', entries: queueEntries, active: activeEntry, feedbackItems, onCancelVideo: exitFeedback, onFeedbackSent: item => onFeedbackSent?.(item), onOpenEntry: openEntry, readOnly })}
      </div>
      <div className="communication-history" hidden={!communicationOpen || tab !== 'history'}>{historyContent}</div>
    </> : feedback ? <>
      <header className="feedback-head"><button onClick={exitFeedback}>{S.block.backHistory}</button><b>{S.block.feedback}</b><label><input type="checkbox" checked={feedback.includeViewed} onChange={event => onFeedbackChange?.({ ...feedback, includeViewed: event.target.checked }, false)} />{S.block.includeViewed}</label></header>
      <section className="feedback-days">
        <h4>{S.block.feedbackDays}<small>{S.block.feedbackDaysHint}</small></h4>
        {feedbackFailed && <p role="alert">{S.block.feedbackFailed} <button onClick={() => void onRetryFeedback?.()}>{S.common.retry}</button></p>}
        {earlier && <small className="feedback-earlier">{S.block.earlierDays}</small>}
        <div className="feedback-day-list" ref={dayList} onScroll={event => setEarlier(event.currentTarget.scrollTop > 0)}>
          {days.map(day => <button type="button" key={day.dayId} data-feedback-day={day.dayId}
            aria-pressed={selectedDay?.dayId === day.dayId} className={`${selectedDay?.dayId === day.dayId ? 'selected' : ''}${hoveredDayId === day.dayId ? ' hovered' : ''}`}
            onMouseEnter={() => onHoverDay?.(day.dayId)} onMouseLeave={() => onHoverDay?.(null)} onFocus={() => onHoverDay?.(day.dayId)} onBlur={() => onHoverDay?.(null)} onClick={() => onOpenDay?.(day)}>
            <code>{feedbackDayPlace(day)}</code><time>{feedbackDayDate(day)}</time>{feedbackLoaded && <span className={day.feedback.length ? 'has-feedback' : ''}>{day.feedback.length ? S.block.feedbackCount(day.feedback.length) : S.block.noFeedback}</span>}
          </button>)}
        </div>
      </section>
      <h4 className="feedback-queue-heading">{S.block.pendingVideoHeading(pending)}<small>{S.block.videoQueueHint}</small></h4>
      {videos === null ? <p>{S.block.videosFailed} <button onClick={() => { if (studentId) void onRefreshVideos?.(studentId) }}>{S.common.retry}</button></p> : <div className="feedback-queue" tabIndex={0}>
        {[true, false].map(inPlan => <section key={String(inPlan)}>
          {!inPlan && visibleEntries.some(entry => !entry.inPlan) && <h4>{S.block.outsidePlan}</h4>}
          {visibleEntries.filter(entry => entry.inPlan === inPlan).map(entry => <button key={entry.video.id} data-feedback-video={entry.video.id}
            className={`${entry.video.id === feedback.videoId ? 'selected' : ''}${entry.video.viewed_at != null ? ' viewed' : ''}`}
            onMouseEnter={() => onHighlight?.(entry)} onMouseLeave={() => onHighlight?.(activeEntry ?? null)}
            onFocus={() => onHighlight?.(entry)} onClick={() => openEntry(entry)}>
            <i className="feedback-play-icon" aria-hidden="true">{enforced && entry.video.video_locked ? 'VIP' : '▶'}</i><time>{entryPlace(entry)}</time><span>{entryName(entry)}{entry.addedExerciseId && <small> · {S.block.added}</small>}{!inPlan && entry.video.plan_exercise_id && <small> · {S.block.previousBlock}</small>}</span><small>{S.video.setNumber((entry.video.set_index ?? 0) + 1)}</small>
          </button>)}
        </section>)}
      </div>}
      <div ref={setSidebar} className="feedback-sidebar">
        {selectedDay && studentId && <DayFeedbackDetail readOnly={readOnly} datesFailed={datesFailed} onRetryDates={onRetryDates} key={`${studentId}:${selectedDay.dayId}`} day={selectedDay} studentId={studentId} onSent={item => onFeedbackSent?.(item)} />}
      </div>
    </> : <>
    <header><span>{S.block.history}</span>{!collapsed && onFeedbackChange && (videos === null ? <button className="pending-entry" onClick={() => { if (studentId) void onRefreshVideos?.(studentId) }}>{S.block.videosFailed} · {S.common.retry}</button> : <button className="pending-entry" onClick={() => openEntry(entries.find(entry => entry.video.viewed_at == null))}><i className="feedback-play-icon" aria-hidden="true">▶</i> {S.block.feedbackEntry(pending)}</button>)}<button aria-label={collapsed ? S.block.expand : S.block.collapse} onClick={toggle}>{collapsed ? '‹' : '›'}</button></header>
    {!collapsed && historyContent}
    </>}
  </aside>
    {currentPlayer && (!collapsed || feedback || renderCommunication) && <VideoWorkbench readOnly={readOnly} studentId={studentId ?? ''} videos={videos} onRefreshVideos={onRefreshVideos ?? noRefresh}
      embedded={{ ...currentPlayer, onAnnotationEditingChange: editing => { annotationEditing.current = !!renderCommunication && editing }, unified: !!renderCommunication,
        onAnnotationPrepared: onAnnotationPrepared ? image => onAnnotationPrepared(currentPlayer.video.id, image) : undefined,
        onPrevious: renderCommunication && dayIndex > 0 ? () => openEntry(dayEntries[dayIndex - 1]) : undefined,
        onNext: renderCommunication && dayIndex >= 0 && dayIndex < dayEntries.length - 1 ? () => openEntry(dayEntries[dayIndex + 1]) : undefined,
 playerOpen: feedback ? feedback.playerOpen : true, anchor: rail, onClose: closePlayer, onVideoViewed, sidebar: renderCommunication || feedback ? sidebar : null, studentName,
        replyTitle: activeEntry ? `${S.block.replyVideo} · ${entryPlace(activeEntry)} ${entryName(activeEntry)} ${S.video.setNumber((activeVideo?.set_index ?? 0) + 1)}` : undefined,
        onFeedbackSent: item => { onFeedbackSent?.(item); void onRefreshFeedback?.() },
        positionLabel: renderCommunication ? `${dayIndex + 1} / ${dayEntries.length}` : feedback && visibleIndex >= 0 ? `${visibleIndex + 1} / ${visibleEntries.length}` : undefined }} /> }
  </>
}
