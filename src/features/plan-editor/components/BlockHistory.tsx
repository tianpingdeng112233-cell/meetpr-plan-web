import { failedAttemptLabel, formatActualReps } from '../actualReps'
import { ChatVideoHost } from '../../chat/StandaloneVideo'
import { CommunicationRailDivider } from '../../chat/CommunicationRailDivider'
import { ReplyVideoLayoutProvider } from '../../chat/ReplyVideoLayout'
import { TemplateShelf, type TemplateShelfProps } from './TemplateShelf'
import { blockVideo, useVip } from '../../vip/context'
import '../../chat/communication.css'
import type { CommunicationContext } from '../../chat/EditorChat'
import type { PreparedAnnotation } from '../../chat/CommunicationComposer'
import { VideoQueue, videoDate } from '../../chat/VideoQueue'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { getExerciseStats } from '../../../api/coach'
import type { CoachFeedbackResponse, ExerciseHistorySet, ExerciseStatsDetail, StudentVideo } from '../../../api/types'
import { fmt, S } from '../../../i18n/strings'
import type { ExerciseRow } from '../types'
import { contextRailLevel, historyQuery, RAIL_MODE_KEY } from './ContextRail'
import { historyEntries, historySegments, type HistoryColumn, type HistoryEntry } from '../historyEntries'
import { kg, shortDate } from '../../workspace/WorkspaceCommon'
import { VideoWorkbench } from '../../workspace/VideoWorkbench'
import type { FeedbackDay, FeedbackEntry } from '../feedbackModel'
import type { FeedbackSession } from '../feedbackSession'
import { useGlobalKeyboardHandler } from '../../workspace/globalKeyboard'
import { DayFeedbackDetail, feedbackDayDate, feedbackDayPlace } from './DayFeedback'
const noRefresh = async () => {}

export function canLeaveAnnotation(editing: boolean) {
  if (editing) window.dispatchEvent(new CustomEvent('meetpr:toast', { detail: S.block.finishAnnotation }))
  return !editing
}

export function BlockHistory({ onChatAnnotationEditingChange, templates, templateRequest, initialTemplates, renderCommunication, showCommunication, communicationOpen = true, onCommunicationOpenChange, onAnnotationPrepared, feedbackItems = [], dayOpenKey = null, readOnly = false, datesFailed, onRetryDates, days = [], feedbackFailed, feedbackLoaded, onRetryFeedback, onFeedbackSent, onRefreshFeedback, onOpenDay, hoveredDayId, onHoverDay, studentId, studentName, row: currentRow, onVideos, onVideoVisibilityChange, videos, entries = [], feedback = null, onFeedbackChange, onHighlight, onVideoViewed, onRefreshVideos }: {
  templates?: TemplateShelfProps
  templateRequest?: number
  initialTemplates?: boolean
  renderCommunication?: (context: CommunicationContext) => React.ReactNode
  showCommunication?: boolean
  communicationOpen?: boolean
  onCommunicationOpenChange?: (open: boolean) => void
  onChatAnnotationEditingChange?: (editing: boolean) => void
  onAnnotationPrepared?: (videoId: string | null, image: PreparedAnnotation) => void
  feedbackItems?: readonly CoachFeedbackResponse[]
  /** Identity of the expanded day card; null while every day is collapsed (spec 042 §3). */
  dayOpenKey?: string | null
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
  const [tab, setTab] = useState<'communication' | 'history' | 'templates'>(initialTemplates ? 'templates' : 'communication')
  useEffect(() => { if (templateRequest || initialTemplates) setTab('templates') }, [templateRequest, initialTemplates])
  useEffect(() => { if (feedback?.playerOpen || feedback?.dayId) { setTab('communication'); onCommunicationOpenChange?.(true) } }, [feedback])
  // Spec 042 §2.4: the last exercise stays until another exercise is selected or the student changes.
  const [remembered, setRemembered] = useState<{ studentId?: string; row: ExerciseRow | null }>({ studentId, row: null })
  if (remembered.studentId !== studentId) setRemembered({ studentId, row: null })
  else if (currentRow?.exerciseId && currentRow !== remembered.row) setRemembered({ studentId, row: currentRow })
  const row = currentRow?.exerciseId ? currentRow : remembered.studentId === studentId ? remembered.row : null
  // Spec 042 §3: the coach's own tab/collapse choice wins until this day card closes.
  const manualHold = useRef<string | null>(null)
  const triggered = useRef<string | null>(null)
  const previousDay = useRef<string | null>(dayOpenKey)
  const [chatVideoOpen, setChatVideoOpen] = useState(false)
  const videoFloating = !!feedback?.playerOpen || chatVideoOpen
  useEffect(() => {
    if (previousDay.current === dayOpenKey) return
    if (previousDay.current !== null && dayOpenKey === null) setTab(current => current === 'templates' ? current : 'communication')
    previousDay.current = dayOpenKey
    manualHold.current = null
    triggered.current = null
  }, [dayOpenKey])
  const trigger = dayOpenKey && currentRow?.exerciseId ? `${currentRow.id}:${currentRow.exerciseId}` : null
  useEffect(() => {
    if (!renderCommunication || !trigger || triggered.current === trigger) return
    triggered.current = trigger
    if (tab === 'templates' || manualHold.current === dayOpenKey || videoFloating) return
    setTab('history')
    if (!communicationOpen) onCommunicationOpenChange?.(true)
  }, [trigger])
  const holdForDay = () => { if (dayOpenKey) manualHold.current = dayOpenKey }

  useEffect(() => {
    if (showCommunication) {
      manualHold.current = dayOpenKey
      setTab('communication')
    }
  }, [showCommunication, dayOpenKey])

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
  const { entries: historyItems, degraded } = detail && query ? historyEntries(detail, query) : { entries: [] as HistoryEntry[], degraded: false }
  const scope = query?.sets ? `${query.sets}${query.reps ? `×${query.reps}` : ''}` : ''
  const isPlaying = (set: ExerciseHistorySet) => !!feedback?.videoId && set.video_id === feedback.videoId
  const closePlayer = () => {
    if (!canLeaveAnnotation(annotationEditing.current)) return
    const active = document.activeElement
    const focus = active instanceof HTMLElement && active.closest('.block-cell') ? active : editorFocus.current
    if (feedback) onFeedbackChange?.({ ...feedback, playerOpen: false })
    if (focus?.isConnected) focus.focus({ preventScroll: true })
    // Restoring a name input can open its picker; dismiss that after focus so the
    // next Escape reaches the edit card instead of being consumed by the picker.
    onVideoVisibilityChange?.(false)
  }
  const videoButton = (set: ExerciseHistorySet, session: { date: string }) => set.has_video || set.video_id ? <button className={isPlaying(set) ? 'playing' : ''} aria-label={set.video_id ? S.block.play : S.block.videos} onClick={() => {
    if (enforced && blockVideo(videos?.find(v => v.id === set.video_id))) return
    if (!set.video_id) { onVideos?.(); return }
    onVideoVisibilityChange?.(true)
    const video = videos?.find(video => video.id === set.video_id) ?? { id: set.video_id, set_log_id: null, plan_exercise_id: null, content_type: 'video/mp4', size_bytes: 0, filename: '', created_at: session.date, logged_at: session.date, exercise_name: row?.name, name_en: row?.nameEn, set_index: set.set_index, weight_kg: set.weight_kg, reps: set.reps, to_failure: set.to_failure, rpe: set.rpe }
    onFeedbackChange?.({ videoId: video.id, historicalVideo: video, pinnedVideoId: video.viewed_at != null ? video.id : null, playerOpen: true, includeViewed: feedback?.includeViewed ?? false })
  }}>▶</button> : null
  const historicalVideo = feedback?.historicalVideo
  const queueEntries = useMemo(() => {
    if (!historicalVideo || entries.some(entry => entry.video.id === historicalVideo.id)) return entries
    return [...entries, { video: historicalVideo, inPlan: false }]
  }, [entries, historicalVideo])
  const activeEntry = queueEntries.find(entry => entry.video.id === feedback?.videoId)
  const activeVideo = activeEntry?.video
  const visibleEntries = queueEntries.filter(entry => feedback?.includeViewed || entry.video.viewed_at == null || entry.video.id === feedback?.pinnedVideoId)
  const visibleIndex = visibleEntries.findIndex(entry => entry.video.id === feedback?.videoId)
  const pending = entries.filter(entry => entry.video.viewed_at == null).length
  const openEntry = (entry?: FeedbackEntry) => {
    if (enforced && blockVideo(entry?.video)) return
    if (!canLeaveAnnotation(annotationEditing.current)) return
    if (document.activeElement && rail.current?.contains(document.activeElement)) rail.current.focus({ preventScroll: true })
    onFeedbackChange?.({ videoId: entry?.video.id ?? null, pinnedVideoId: entry?.video.viewed_at != null ? entry.video.id : null, historicalVideo: entry && !entries.some(item => item.video.id === entry.video.id) ? entry.video : undefined, playerOpen: !!entry, includeViewed: feedback?.includeViewed ?? false })
  }
  const exitFeedback = () => {
    if (!canLeaveAnnotation(annotationEditing.current)) return
    onFeedbackChange?.(null); onHighlight?.(null)
    if (document.activeElement instanceof HTMLElement && rail.current?.contains(document.activeElement)) document.activeElement.blur()
    if (editorFocus.current?.isConnected) editorFocus.current.focus({ preventScroll: true })
    onVideoVisibilityChange?.(false)
  }
  useEffect(() => { onHighlight?.(feedback ? activeEntry ?? null : null) }, [feedback?.videoId, activeEntry?.rowId, activeEntry?.dayId])
  useEffect(() => { onVideoVisibilityChange?.(chatVideoOpen || !!(feedback?.playerOpen && activeVideo)) }, [chatVideoOpen, feedback?.playerOpen, activeVideo?.id])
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
  const entryPlace = (entry: FeedbackEntry) => entry.inPlan ? `W${entry.week} · D${entry.day}` : shortDate(videoDate(entry))
  const title = activeEntry ? `${entryPlace(activeEntry)} · ${entryName(activeEntry)} · ${S.video.setNumber((activeVideo?.set_index ?? 0) + 1)} ${activeVideo?.weight_kg != null ? kg(activeVideo.weight_kg) : '—'}×${formatActualReps(activeEntry.video)}${activeVideo?.rpe ? ` @${Number(activeVideo.rpe)}` : ''}` : ''
  const currentPlayer = feedback && activeVideo ? { video: activeVideo, title } : null
  const historyCell = (column: HistoryColumn, index: number) => {
    const set = column.actual
    return <span key={`a${index}`} className={`history-actual ${column.state}${column.off ? ' off' : ''}${column.extra ? ' added' : ''}${set && isPlaying(set) ? ' is-playing' : ''}`}
      title={column.state === 'failed' ? failedAttemptLabel(set?.to_failure) : column.state === 'missed' ? S.common.notCompleted : column.state === 'filled' ? S.editor.systemFilled : column.extra ? S.editor.addedByAthlete : undefined}>
      {set && <><b>{column.weight}{column.reps != null && `×${column.reps}`}</b>{column.effort && <i>{set.to_failure && set.failed && ' '}{column.effort}</i>}</>}
    </span>
  }
  const historyEntry = (entry: HistoryEntry, index: number) => {
    const wide = entry.columns.some(column => column.reps === S.editor.failureReps)
    const sameDay = historyItems[index - 1]?.date === entry.date || historyItems[index + 1]?.date === entry.date
    return <section className={`history-session${entry.sets.some(isPlaying) ? ' is-playing' : ''}${sameDay ? ' same-day' : ''}`} key={`${key}:${entry.date}:${index}`}>
      <div className="history-entry-title">{shortDate(entry.date)} · {entry.title}</div>
      {historySegments(entry.columns, wide ? 2 : undefined).map((columns, segment) => <div key={segment}
        className="history-grid" data-wide={wide || undefined} style={{ '--n': Math.max(columns.length, 1) } as React.CSSProperties}>
        {entry.hasPlanRow && <><span className="history-k">{S.block.plannedRow}</span>
          {columns.map((column, i) => <span key={`p${i}`} className={column.extra ? 'history-plan extra' : column.plan ? 'history-plan' : 'history-plan empty'}>{column.extra ?? column.plan}</span>)}</>}
        <span className="history-k">{S.block.actualRow}</span>
        {columns.map(historyCell)}
        {columns.some(column => column.actual && (column.actual.video_id || column.actual.has_video)) && <><span />
          {columns.map((column, i) => <span key={`v${i}`} className="history-video">{column.actual && videoButton(column.actual, entry)}</span>)}</>}
      </div>)}
    </section>
  }
  const historyContent = <div className="block-history-body">
      {!query ? <p className="history-empty">{S.block.noExerciseYet}</p> : <>
        <nav aria-label={S.block.history} className="history-breadcrumbs">
          <button className={level === 2 ? 'current' : ''} onClick={() => setCeiling(2)}>{fmt.exerciseName({ name: row!.name, name_en: row!.nameEn, custom: row!.custom })}</button>
          {contextRailLevel(row) >= 3 && <><span>›</span><button className={level === 3 ? 'current' : ''} onClick={() => setCeiling(3)}>{S.common.countSets(row!.boxes.length)}</button></>}
          {contextRailLevel(row) >= 4 && <><span>›</span><button className={level === 4 ? 'current' : ''} onClick={() => setCeiling(4)}>{S.block.reps(Number(row!.reps))}</button></>}
        </nav>
        <h3>{degraded ? S.block.recent : `${scope ? `${scope} · ` : ''}${S.block.recent}`} {detail?.e1rm && <small>e1RM {kg(detail.e1rm.value)}</small>}</h3>
        {degraded && <p>{S.block.degraded}</p>}
        {!detail && <p>{result.key === key && result.failed ? <>{S.stats.context.recordsFailed} <button onClick={() => setRetry(value => value + 1)}>{S.common.retry}</button></> : S.stats.context.recordsLoading}</p>}
        {detail && historyItems.length === 0 && <p>{S.block.noRecords(degraded ? '' : scope)}{level > 2 && <button onClick={() => setCeiling(level - 1)}>{S.block.back}</button>}</p>}
        {historyItems.map((entry, index) => <Fragment key={`${key}:${index}`}>{historyEntry(entry, index)}</Fragment>)}
      </>}
    </div>
  const dayEntries = activeEntry ? queueEntries.filter(entry => videoDate(entry) === videoDate(activeEntry)) : []
  const dayIndex = dayEntries.findIndex(entry => entry.video.id === activeVideo?.id)
  const canSwitchClips = !!renderCommunication && !!activeEntry
  // Match VideoQueue's date order while preserving its order within each day.
  const playbackEntries = useMemo(() => canSwitchClips
    ? [...queueEntries].sort((a, b) => videoDate(a).localeCompare(videoDate(b)))
    : [], [canSwitchClips, queueEntries])
  const playbackIndex = activeEntry ? playbackEntries.indexOf(activeEntry) : -1
  return <ReplyVideoLayoutProvider><aside ref={rail} data-block-history="" data-feedback-mode={feedback || chatVideoOpen ? "" : undefined} tabIndex={-1} className={`block-history${renderCommunication ? ' unified-rail' : ''}${(renderCommunication ? !communicationOpen : collapsed && !feedback) ? ' collapsed' : ''}`} onMouseDown={event => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active.closest('.block-cell')) editorFocus.current = active
    // History controls never move the edit caret or invoke block-selection gestures.
    if (!renderCommunication && !feedback && !(event.target instanceof HTMLVideoElement) && !(event.target instanceof Element && event.target.closest('.student-profile'))) event.preventDefault()
    event.stopPropagation()
  }}>
    {renderCommunication ? <>
      <CommunicationRailDivider rail={rail} collapsed={!communicationOpen} />
      <header className="communication-head">
        {communicationOpen && <><button type="button" aria-pressed={tab === 'communication'} onClick={() => { holdForDay(); templates?.cancel(); setTab('communication') }}>{S.block.communication}</button><button type="button" aria-pressed={tab === 'history'} onClick={() => {templates?.cancel(); setTab('history')}}>{S.block.history}</button>{templates && <button type="button" aria-pressed={tab === 'templates'} onClick={() => {holdForDay(); setTab('templates')}}>{S.block.templates}</button>}
          <small>{studentName}</small></>}
        <button type="button" aria-label={communicationOpen ? S.block.collapseCommunication : S.block.expandCommunication} aria-expanded={communicationOpen} onClick={() => { if (communicationOpen) holdForDay(); onCommunicationOpenChange?.(!communicationOpen) }}>{communicationOpen ? '›' : '‹'}</button>
      </header>
      {templates && communicationOpen && tab === 'templates' && <TemplateShelf {...templates} />}
      <div className="communication-pane" hidden={!communicationOpen || tab !== 'communication'}>
        {videos === null ? <p role="alert">{S.block.videosFailed} <button onClick={() => studentId && void onRefreshVideos?.(studentId)}>{S.common.retry}</button></p> : videos === undefined ? <p>{S.common.loadingEllipsis}</p> : <VideoQueue key={studentId} entries={queueEntries} activeId={activeVideo?.id} onOpen={openEntry} onHighlight={onHighlight} />}
        {feedbackFailed && <p role="alert">{S.block.feedbackFailed} <button onClick={() => void onRetryFeedback?.()}>{S.common.retry}</button></p>}
        {activeEntry && <details className="communication-video-tools"><summary>{S.block.coachRpe} · {S.video.markers(0).split(' · ')[0]}</summary><div ref={setSidebar} className="feedback-sidebar" /></details>}
        <ChatVideoHost.Provider value={{
          rail, readOnly, feedbackActive: !!feedback, onVisibilityChange: setChatVideoOpen,
          canLeave: () => canLeaveAnnotation(annotationEditing.current),
          showChat: () => {
            setTab('communication')
            if (!communicationOpen) onCommunicationOpenChange?.(true)
          },
          beforeOpen: () => {
            if (feedback) exitFeedback()
            rail.current?.focus({ preventScroll: true })
          },
          onAnnotationEditingChange: editing => {
            annotationEditing.current = editing
            onChatAnnotationEditingChange?.(editing)
          },
          onAnnotationPrepared: onAnnotationPrepared && (image => {
            setTab('communication')
            onAnnotationPrepared(null, image)
          }),
        }}>
          {renderCommunication({ communicationVisible: communicationOpen && tab === 'communication', entries: queueEntries, active: activeEntry, feedbackItems, onCancelVideo: exitFeedback, onFeedbackSent: item => onFeedbackSent?.(item), onOpenEntry: openEntry, readOnly })}
        </ChatVideoHost.Provider>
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
        onPrevious: playbackIndex > 0 ? () => openEntry(playbackEntries[playbackIndex - 1]) : undefined,
        onNext: playbackIndex >= 0 && playbackIndex < playbackEntries.length - 1 ? () => openEntry(playbackEntries[playbackIndex + 1]) : undefined,
 playerOpen: feedback ? feedback.playerOpen : true, anchor: rail, onClose: closePlayer, onVideoViewed, sidebar: renderCommunication || feedback ? sidebar : null, studentName,
        replyTitle: activeEntry ? `${S.block.replyVideo} · ${entryPlace(activeEntry)} ${entryName(activeEntry)} ${S.video.setNumber((activeVideo?.set_index ?? 0) + 1)}` : undefined,
        onFeedbackSent: item => { onFeedbackSent?.(item); void onRefreshFeedback?.() },
        positionLabel: renderCommunication ? `${dayIndex + 1} / ${dayEntries.length}` : feedback && visibleIndex >= 0 ? `${visibleIndex + 1} / ${visibleEntries.length}` : undefined }} /> }
  </ReplyVideoLayoutProvider>
}
