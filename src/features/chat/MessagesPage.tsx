import { useBlockedChatDraft } from './useBlockedChatDraft'
import { RemovedContent } from './RemovedContent'
import { useStandaloneVideos } from './StandaloneVideo'
import { ExerciseRefCard, parseExerciseRefMessage } from './exerciseRef'
import type { ChatExerciseRefV1 } from '../../api/types'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { getMessages, markConversationRead, openConversation } from '../../api/chat'
import { ApiException } from '../../api/client'
import { isBindLost, isSessionExpired } from '../../api/errors'
import type {
  AuthUser,
  ChatConversation,
  ChatMessage,
  ChatReadCursor,
  ChatReadState,
  CoachStudent,
} from '../../api/types'
import {
  chatRelativeTime,
  conversationPreview,
  maxSeq,
  mergeMessages,
  minSeq,
  readReceiptFor,
  unreadTotal,
} from './chatModel'
import { catchUpSince } from './chatSync'
import { chatOutbox, type OutboxItem } from './chatOutbox'
import { parseSetRefMessage, SetRefCard } from './setRef'
import { useClockTick, useVisiblePolling } from './useVisiblePolling'
import { usePersistentCollapse } from '../workspace/usePersistentCollapse'
import { useGlobalKeyboardHandler } from '../workspace/globalKeyboard'
import type { ChatVideoTarget } from './setRef'
import { resolveLocale, S } from '../../i18n/strings'
import { registerReloadBlocker } from '../../reloadSafety'

const INTERACTION_WINDOW_MS = 120_000
const MAX_MESSAGE_CHARS = 4000
export interface TimelineSupplement { id: string; created_at: string; content: React.ReactNode }
export interface MessagesPageProps {
  visible?: boolean
  timeline?: TimelineSupplement[]
  renderComposer?: (conversation: ChatConversation | null, disabled: boolean) => React.ReactNode

  skipLinks?: ReadonlyMap<string, () => void>
  floating?: boolean
  renderVideoCapsule?: (message: ChatMessage) => React.ReactNode
  me: AuthUser
  students: CoachStudent[]
  selectedStudentId: string
  conversations: ChatConversation[] | null
  bindLostIds: ReadonlySet<string>
  sessionDead: boolean
  activeId: string | null
  drafts: Record<string, string>
  pendingVideoCounts?: Readonly<Record<string, number>>
  onActiveIdChange: (id: string | null) => void
  onStudentChange: (studentId: string) => void
  onOpenPlan: (studentId: string, target?: ChatExerciseRefV1) => void | boolean | Promise<void | boolean>
  onHoverExercise?: (target: ChatExerciseRefV1 | null) => void
  isExerciseUnavailable?: (target: ChatExerciseRefV1) => boolean
  onDraftChange: (conversationId: string, text: string) => void
  onConversationsChanged: (update: (prev: ChatConversation[]) => ChatConversation[]) => void
  onReadStateApplied: (conversationId: string, state: ChatReadState) => void
  onBindLost: (conversationId: string) => void
  onSessionExpired: () => void
  onPlayVideo?: (studentId: string, target: ChatVideoTarget) => void
}

const newerCursor = (left: ChatReadCursor | null, right: ChatReadCursor | null) => {
  if (!left) return right
  if (!right) return left
  return right.seq > left.seq ? right : left
}

export default function MessagesPage({
  floating = false,
  skipLinks,
  visible = true,
  timeline,
  renderComposer,
  renderVideoCapsule,
  me,
  students,
  selectedStudentId,
  conversations,
  bindLostIds,
  sessionDead,
  activeId,
  drafts,
  pendingVideoCounts = {},
  onActiveIdChange,
  onStudentChange,
  onOpenPlan,
  onHoverExercise,
  isExerciseUnavailable,
  onDraftChange,
  onConversationsChanged,
  onReadStateApplied,
  onBindLost,
  onSessionExpired,
  onPlayVideo,
}: MessagesPageProps) {
  const now = useClockTick(60_000)
  const [savedThreadCollapsed, toggleThread] = usePersistentCollapse('meetpr:column:student-hub:chat')
  const threadCollapsed = !floating && savedThreadCollapsed
  const localSelection = useRef<{ conversationId: string; selectedStudentId: string } | null>(null)
  const selectedStudentRef = useRef(selectedStudentId)
  selectedStudentRef.current = selectedStudentId
  const activeFromList = activeId == null
    ? null
    : conversations?.find((conversation) => conversation.id === activeId) ?? null
  const selectedConversation = conversations?.find((conversation) => (
    conversation.other_party.id === selectedStudentId
  )) ?? null
  const keepLocalSelection = activeFromList != null
    && localSelection.current?.conversationId === activeId
    && localSelection.current.selectedStudentId === selectedStudentId
  const activeMatchesSelectedStudent = activeFromList?.other_party.id === selectedStudentId
  const selectedStudent = students.find((student) => student.id === selectedStudentId) ?? null
  const selectedStudentWithoutConversation = selectedStudent != null && selectedConversation == null
  const selectedStudentName = selectedStudent?.display_name || S.chat.unnamedStudent
  const synchronizedActiveId = conversations === null || keepLocalSelection || activeMatchesSelectedStudent
    ? activeId
    : selectedConversation?.id ?? null
  const found = synchronizedActiveId == null
    ? null
    : conversations?.find((conversation) => conversation.id === synchronizedActiveId) ?? null
  const [activeSnapshot, setActiveSnapshot] = useState<ChatConversation | null>(null)
  const [unavailableStudentIds, setUnavailableStudentIds] = useState<Set<string>>(() => new Set())
  const [openingConversation, setOpeningConversation] = useState(false)
  const [openError, setOpenError] = useState('')
  const active = activeSnapshot?.id === synchronizedActiveId ? activeSnapshot : found
  const activeBindLost = active == null
    ? false
    : bindLostIds.has(active.id) || !students.some((student) => student.id === active.other_party.id)

  useEffect(() => {
    if (synchronizedActiveId == null) { setActiveSnapshot(null); return }
    const incoming = conversations?.find((conversation) => conversation.id === synchronizedActiveId)
    if (!incoming) return
    setActiveSnapshot((current) => current?.id === incoming.id
      ? {
          ...current,
          ...incoming,
          my_last_read: newerCursor(current.my_last_read, incoming.my_last_read),
          other_last_read: newerCursor(current.other_last_read, incoming.other_last_read),
        }
      : incoming)
  }, [conversations, synchronizedActiveId])

  useEffect(() => {
    if (conversations === null || activeId === synchronizedActiveId) return
    localSelection.current = null
    onActiveIdChange(synchronizedActiveId)
  }, [activeId, conversations, onActiveIdChange, synchronizedActiveId])

  const selectConversation = (conversation: ChatConversation) => {
    localSelection.current = {
      conversationId: conversation.id,
      selectedStudentId,
    }
    onActiveIdChange(conversation.id)
    const lost = bindLostIds.has(conversation.id)
      || !students.some((student) => student.id === conversation.other_party.id)
    if (!lost) onStudentChange(conversation.other_party.id)
  }

  const startConversation = async (studentId: string) => {
    if (!studentId || openingConversation || sessionDead) return
    setOpeningConversation(true)
    setOpenError('')
    try {
      const opened = await openConversation(studentId)
      onConversationsChanged((prev) => prev.some((item) => item.id === opened.id)
        ? prev.map((item) => item.id === opened.id ? opened : item)
        : [...prev, opened])
      // The coach may have selected another student while this was in
      // flight: always merge the conversation, but never yank focus back.
      if (selectedStudentRef.current === studentId) selectConversation(opened)
    } catch (caught) {
      if (isSessionExpired(caught)) onSessionExpired()
      else if (isBindLost(caught)) {
        setUnavailableStudentIds((prev) => new Set(prev).add(studentId))
        setOpenError(S.chat.bindLost)
      } else setOpenError(S.chat.startFailed)
    } finally {
      setOpeningConversation(false)
    }
  }

  const totalUnread = unreadTotal(conversations)
  const activeStudent = active
    ? students.find((student) => student.id === active.other_party.id) ?? null
    : null
  const activeMeta = activeBindLost
    ? S.chat.unbound
    : activeStudent?.status === 'in_evaluation'
      ? S.chat.assessment
      : S.chat.activeStudent
  const nextUnread = () => {
    const next = conversations?.find((conversation) => conversation.unread_count > 0)
    if (next) selectConversation(next)
    else window.dispatchEvent(new CustomEvent('meetpr:toast', { detail: S.chat.noUnread }))
  }

  const standaloneComposer = renderComposer && <>
    <div className="chat-thread">{conversations === null && <div className="empty-state">{S.common.loadingEllipsis}</div>}{timeline?.map(item => <div key={item.id}>{item.content}</div>)}</div>
    {renderComposer(null, sessionDead || !selectedStudent || selectedStudent.bond_status === 'ended' || unavailableStudentIds.has(selectedStudentId))}
  </>

  return <main className={`chat-page${threadCollapsed ? ' thread-collapsed' : ''}`}>
    {floating && openError && <div className="chat-open-error">{openError}</div>}
    {!floating && <aside className="chat-sidebar" aria-label={S.chat.studentList}>
      <header className="chat-panel-head chat-list-head">
        <b>{S.common.student}</b>
        <button type="button" className="chat-next-unread" onClick={nextUnread}>
          {S.chat.nextUnread} <span>{totalUnread}</span>
        </button>
      </header>
      {openError && <div className="chat-open-error">{openError}</div>}
      {conversations === null
        ? <div className="empty-state">{S.common.loadingEllipsis}</div>
        : <ConversationList
            conversations={conversations}
            students={students}
            bindLostIds={bindLostIds}
            unavailableStudentIds={unavailableStudentIds}
            activeId={synchronizedActiveId}
            sessionDead={sessionDead}
            pendingVideoCounts={pendingVideoCounts}
            now={now}
            selectedStudentId={selectedStudentId}
            onOpen={selectConversation}
            onStart={(studentId) => { onStudentChange(studentId) }}
          />}
    </aside>}
    <section className={`chat-main-panel${threadCollapsed ? ' collapsed' : ''}`} aria-label={S.chat.messages}>
      {!floating && <header className="chat-panel-head chat-thread-head">
        {active && <>
          <span className="chat-thread-avatar">{active.other_party.display_name.slice(0, 1) || '?'}</span>
          <b>{active.other_party.display_name || S.chat.unnamedStudent}</b>
          <span className="chat-thread-meta">{activeMeta}</span>
          <button
            type="button"
            className="chat-open-plan"
            disabled={activeBindLost}
            title={activeBindLost ? S.chat.cannotOpenPlan : undefined}
            onClick={() => onOpenPlan(active.other_party.id)}
          >
            {S.chat.openPlan}
          </button>
        </>}
        <button
          type="button"
          className="column-collapse-toggle chat-collapse-toggle"
          aria-label={threadCollapsed ? S.chat.expand : S.chat.collapse}
          aria-expanded={!threadCollapsed}
          title={threadCollapsed ? S.chat.expand : S.chat.collapse}
          onClick={toggleThread}
        >
          {threadCollapsed ? '›' : '‹'}
        </button>
      </header>}
      {conversations === null
        ? standaloneComposer ?? <div className="empty-state">{S.common.loadingEllipsis}</div>
        : synchronizedActiveId == null
          ? renderComposer ? standaloneComposer : selectedStudentWithoutConversation
            ? <div className="empty-state chat-start-state">
                <p>{S.chat.noMessagesWith(selectedStudentName)}</p>
                <button
                  type="button"
                  disabled={openingConversation || sessionDead || unavailableStudentIds.has(selectedStudentId)}
                  onClick={() => { void startConversation(selectedStudentId) }}
                >
                  {S.chat.startConversation}
                </button>
              </div>
            : <div className="empty-state">{S.chat.chooseConversation}</div>
          : active
            ? <ConversationThread
                key={active.id}
                renderExerciseCard={message => {
                  const parsed = parseExerciseRefMessage(message)
                  return parsed && <ExerciseRefCard parsed={parsed} onHover={onHoverExercise}
                    unavailable={isExerciseUnavailable?.(parsed.exerciseRef)}
                    onOpen={target => onOpenPlan(active.other_party.id, target)} />
                }}
                skipLinks={skipLinks}
                renderVideoCapsule={renderVideoCapsule}
                timeline={timeline}
                renderComposer={renderComposer}
                compact={floating}
                visible={visible}
                me={me}
                conversation={active}
                studentName={active.other_party.display_name || S.chat.unnamedStudent}
                now={now}
                sessionDead={sessionDead}
                bindLost={activeBindLost}
                initialDraft={drafts[active.id] ?? ''}
                onDraftChange={(text) => onDraftChange(active.id, text)}
                onConversationChanged={(update) => {
                  setActiveSnapshot((current) => current?.id === active.id ? update(current) : current)
                  onConversationsChanged((prev) => prev.map((item) => item.id === active.id ? update(item) : item))
                }}
                onReadStateApplied={onReadStateApplied}
                onMissing={() => {
                  onConversationsChanged((prev) => prev.filter((item) => item.id !== active.id))
                  onActiveIdChange(null)
                }}
                onBindLost={() => onBindLost(active.id)}
                onSessionExpired={onSessionExpired}
                onPlayVideo={(target) => onPlayVideo?.(active.other_party.id, target)}
              />
            : <div className="empty-state">{S.chat.conversationMissing}</div>}
    </section>
  </main>
}

function ConversationList({
  conversations,
  students,
  bindLostIds,
  unavailableStudentIds,
  activeId,
  selectedStudentId,
  sessionDead,
  pendingVideoCounts,
  now,
  onOpen,
  onStart,
}: {
  conversations: ChatConversation[]
  students: CoachStudent[]
  bindLostIds: ReadonlySet<string>
  unavailableStudentIds: ReadonlySet<string>
  activeId: string | null
  selectedStudentId: string
  sessionDead: boolean
  pendingVideoCounts: Readonly<Record<string, number>>
  now: number
  onOpen: (conversation: ChatConversation) => void
  onStart: (studentId: string) => void
}) {
  const studentIds = new Set(students.map((student) => student.id))
  const conversationStudentIds = new Set(conversations.map((conversation) => conversation.other_party.id))
  const unstarted = students.filter((student) => !conversationStudentIds.has(student.id))
  if (conversations.length === 0 && unstarted.length === 0) {
    return <div className="empty-state">{S.chat.noConversations}</div>
  }
  return <div className="chat-list">{conversations.map((conversation) => {
    const name = conversation.other_party.display_name || S.chat.unnamedStudent
    const lost = bindLostIds.has(conversation.id) || !studentIds.has(conversation.other_party.id)
    return <button
      type="button"
      aria-current={activeId === conversation.id ? 'true' : undefined}
      className={`chat-row${activeId === conversation.id ? ' active' : ''}${conversation.unread_count > 0 ? ' unread' : ''}${lost ? ' lost' : ''}`}
      key={conversation.id}
      onClick={() => onOpen(conversation)}
    >
      <span className="chat-row-copy">
        <b>{name}</b>
        <small>{lost && S.chat.unboundParenthesized}{conversationPreview(conversation)}</small>
      </span>
      <span className="chat-row-meta">
        <time>{chatRelativeTime(conversation.last_message_at, now)}</time>
        <span className="chat-row-badges">
          {conversation.unread_count > 0 && <i className="chat-unread-badge" aria-label={S.chat.unreadCount(conversation.unread_count)}>
            {conversation.unread_count}
          </i>}
          {(pendingVideoCounts[conversation.other_party.id] ?? 0) > 0 && (
            <i className="chat-video-badge" aria-label={S.chat.videoReviewCount(pendingVideoCounts[conversation.other_party.id])}>
              {pendingVideoCounts[conversation.other_party.id]}
            </i>
          )}
        </span>
      </span>
    </button>
  })}
    {unstarted.map((student) => <button
      type="button"
      className={`chat-row chat-row-new${activeId == null && selectedStudentId === student.id ? ' active' : ''}`}
      aria-current={activeId == null && selectedStudentId === student.id ? 'true' : undefined}
      key={student.id}
      disabled={sessionDead || unavailableStudentIds.has(student.id)}
      onClick={() => onStart(student.id)}
    >
      <span className="chat-row-copy">
        <b>{student.display_name || S.chat.unnamedStudent}</b>
        <small>{unavailableStudentIds.has(student.id) ? S.chat.bindLost : S.chat.noMessages}</small>
      </span>
      <span className="chat-row-actions">
        {(pendingVideoCounts[student.id] ?? 0) > 0 && (
          <i className="chat-video-badge" aria-label={S.chat.videoReviewCount(pendingVideoCounts[student.id])}>
            {pendingVideoCounts[student.id]}
          </i>
        )}
      </span>
    </button>)}
  </div>
}

function ConversationThread({
  visible,
  timeline,
  renderComposer,
  skipLinks,
  renderExerciseCard,
  renderVideoCapsule,
  compact,
  me,
  conversation,
  studentName,
  now,
  sessionDead,
  bindLost,
  initialDraft,
  onDraftChange,
  onConversationChanged,
  onReadStateApplied,
  onMissing,
  onBindLost,
  onSessionExpired,
  onPlayVideo,
}: {
  visible: boolean
  timeline?: TimelineSupplement[]
  renderComposer?: MessagesPageProps['renderComposer']
  skipLinks?: MessagesPageProps['skipLinks']
  renderExerciseCard: (message: ChatMessage) => React.ReactNode
  compact?: boolean
  renderVideoCapsule?: (message: ChatMessage) => React.ReactNode
  me: AuthUser
  conversation: ChatConversation
  studentName: string
  now: number
  sessionDead: boolean
  bindLost: boolean
  initialDraft: string
  onDraftChange: (text: string) => void
  onConversationChanged: (update: (current: ChatConversation) => ChatConversation) => void
  onReadStateApplied: (conversationId: string, state: ChatReadState) => void
  onMissing: () => void
  onBindLost: () => void
  onSessionExpired: () => void
  onPlayVideo: (target: ChatVideoTarget) => void
}) {
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const [snapshot, setSnapshot] = useState(conversation)
  const snapshotRef = useRef(conversation)
  const [messages, setMessages] = useState<ChatMessage[] | null>(null)
  const messagesRef = useRef<ChatMessage[]>([])
  const [hasMoreHistory, setHasMoreHistory] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [error, setError] = useState('')
  const initialized = useRef(false)
  const alive = useRef(true)
  // Server-fetch watermark for since_seq polling. Locally confirmed sends
  // (text or annotation images) merge into the view but must never advance
  // this: their seq can lie beyond other-party messages not yet pulled.
  const pollSeq = useRef(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  // Scrolling has to wait for React to commit the new bubbles: a bare rAF can run before the
  // commit, so scrollHeight is still the pre-render value and a 50-message page lands at the
  // top instead of the bottom. useLayoutEffect fires after the DOM mutation, before paint.
  const pendingScroll = useRef<{ kind: 'bottom' } | { kind: 'anchor'; previousHeight: number } | null>(null)
  // Armed with the landing scrollTop of a programmatic scroll and consumed by the one scroll event
  // that reports exactly it, so the document-level listener can tell that event apart from the
  // coach actually touching the thread. A time window would not do: a long task can delay the
  // event past any deadline, and a real scroll inside the window would be swallowed.
  const programmaticScrollTop = useRef<number | null>(null)
  const latestAppliedReadSeq = useRef(conversation.my_last_read?.seq ?? 0)
  const latestRequestedReadSeq = useRef(conversation.my_last_read?.seq ?? 0)
  const readRequest = useRef(0)
  const invalidReadMessageIds = useRef(new Set<string>())
  const lastInteractionAt = useRef(Date.now())
  useGlobalKeyboardHandler(() => {
    lastInteractionAt.current = Date.now()
    return false
  }, -100)
  const reportedOutboxErrors = useRef(new Set<string>())
  const syncingOutbox = useRef(false)
  const imageRenewalAttempted = useRef(new Set<string>())
  const lastImageRenewalAt = useRef(0)
  const [unavailableImageIds, setUnavailableImageIds] = useState<Set<string>>(() => new Set())
  const [, setOutboxRevision] = useState(0)

  const commitSnapshot = (update: (current: ChatConversation) => ChatConversation) => {
    const current = snapshotRef.current
    const next = update(current)
    if (next === current) return
    snapshotRef.current = next
    if (alive.current) setSnapshot(next)
    onConversationChanged(update)
  }
  const commitMessages = (next: ChatMessage[]) => {
    messagesRef.current = next
    if (alive.current) setMessages(next)
  }

  const mergeConfirmedOutbox = () => {
    if (syncingOutbox.current) return
    syncingOutbox.current = true
    try {
      const outboxItems = chatOutbox.itemsFor(conversation.id)
      const confirmed = outboxItems.filter((item): item is OutboxItem & {
        status: { state: 'confirmed'; message: ChatMessage }
      } => item.status.state === 'confirmed')
      if (confirmed.length > 0) {
        const next = mergeMessages(messagesRef.current, confirmed.map((item) => item.status.message))
        commitMessages(next)
        const latest = confirmed.reduce((current, item) => (
          !current || item.status.message.seq > current.seq ? item.status.message : current
        ), null as ChatMessage | null)
        if (latest) commitSnapshot((current) => current.last_message && current.last_message.seq > latest.seq
          ? current
          : {
              ...current,
              last_message: {
                id: latest.id,
                seq: latest.seq,
                kind: latest.kind,
                removed: latest.removed,
                preview: latest.kind === 'text' ? latest.body ?? '' : latest.kind === 'image' ? S.chat.imagePreview : S.chat.unsupportedPreview,
                created_at: latest.created_at,
                sender_id: latest.sender_id,
              },
              last_message_at: latest.created_at,
            })
        confirmed.forEach((item) => chatOutbox.acknowledgeConfirmed(item.clientId))
      }
      for (const item of outboxItems) {
        if (item.status.state !== 'failed' || reportedOutboxErrors.current.has(item.clientId)) continue
        if (item.status.code === 'CHAT_BIND_REQUIRED') onBindLost()
        if (item.status.code === 'CONVERSATION_NOT_FOUND') onMissing()
        reportedOutboxErrors.current.add(item.clientId)
      }
      setOutboxRevision((revision) => revision + 1)
    } finally {
      syncingOutbox.current = false
    }
  }

  useEffect(() => {
    snapshotRef.current = {
      ...snapshotRef.current,
      ...conversation,
      my_last_read: newerCursor(snapshotRef.current.my_last_read, conversation.my_last_read),
      other_last_read: newerCursor(snapshotRef.current.other_last_read, conversation.other_last_read),
    }
    const incomingReadSeq = conversation.my_last_read?.seq ?? 0
    latestAppliedReadSeq.current = Math.max(latestAppliedReadSeq.current, incomingReadSeq)
    latestRequestedReadSeq.current = Math.max(latestRequestedReadSeq.current, incomingReadSeq)
    setSnapshot(snapshotRef.current)
  }, [conversation])

  useEffect(() => {
    alive.current = true
    // Programmatic scrolling (the sink-to-bottom below) also fires a scroll event, and this is a
    // capture listener on document, so it would see it. Counting that as user interaction lets an
    // idle coach's thread mark itself read on the next tick — exactly what §8.2.25 forbids.
    const interacted = (event: Event) => {
      const thread = scrollRef.current
      if (event.type === 'scroll' && thread !== null && event.target === thread) {
        const armed = programmaticScrollTop.current
        // Any scroll on the thread retires the marker, matching or not: leaving a stale one armed
        // would swallow a later genuine scroll that happens to land back on the same offset.
        programmaticScrollTop.current = null
        if (armed !== null && thread.scrollTop === armed) return
      }
      lastInteractionAt.current = Date.now()
    }
    window.addEventListener('pointerdown', interacted)
    window.addEventListener('wheel', interacted)
    window.addEventListener('focus', interacted)
    document.addEventListener('scroll', interacted, true)
    return () => {
      alive.current = false
      window.removeEventListener('pointerdown', interacted)
      window.removeEventListener('wheel', interacted)
      window.removeEventListener('focus', interacted)
      document.removeEventListener('scroll', interacted, true)
    }
  }, [])

  useEffect(() => {
    const unsubscribe = chatOutbox.subscribe(mergeConfirmedOutbox)
    mergeConfirmedOutbox()
    return unsubscribe
    // The thread is keyed by conversation id, so this subscription owns one
    // immutable conversation for its full lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleError = (caught: unknown) => {
    if (isSessionExpired(caught)) { onSessionExpired(); return }
    if (caught instanceof ApiException && caught.status === 404) { onMissing(); return }
    if (caught instanceof ApiException && caught.status === 403 && caught.code === 'CHAT_BIND_REQUIRED') {
      onBindLost()
    }
  }

  const markReadIfNeeded = async (currentMessages: ChatMessage[]) => {
    if (
      !visibleRef.current
      || document.visibilityState !== 'visible'
      || !document.hasFocus()
      || Date.now() - lastInteractionAt.current > INTERACTION_WINDOW_MS
    ) return
    const target = currentMessages.reduce<ChatMessage | null>((latest, message) => (
      message.sender_id !== me.id && (!latest || message.seq > latest.seq) ? message : latest
    ), null)
    if (
      !target
      || target.seq <= latestRequestedReadSeq.current
      || invalidReadMessageIds.current.has(target.id)
    ) return

    latestRequestedReadSeq.current = target.seq
    const request = ++readRequest.current
    try {
      const state = await markConversationRead(conversation.id, target.id)
      if (request !== readRequest.current) return
      latestAppliedReadSeq.current = state.my_last_read.seq
      latestRequestedReadSeq.current = state.my_last_read.seq
      commitSnapshot((current) => ({
        ...current,
        unread_count: state.unread_count,
        my_last_read: state.my_last_read,
      }))
      onReadStateApplied(conversation.id, state)
    } catch (caught) {
      if (request !== readRequest.current) return
      latestRequestedReadSeq.current = latestAppliedReadSeq.current
      if (caught instanceof ApiException && caught.status === 400 && caught.code === 'CHAT_INVALID_CURSOR') {
        invalidReadMessageIds.current.add(target.id)
        console.warn('Chat read cursor rejected for current conversation', target.id)
        return
      }
      handleError(caught)
    }
  }

  const commitOtherLastRead = (otherLastRead: ChatReadCursor | null) => {
    commitSnapshot((current) => {
      const next = newerCursor(current.other_last_read, otherLastRead)
      return next === current.other_last_read ? current : { ...current, other_last_read: next }
    })
  }

  useLayoutEffect(() => {
    const action = pendingScroll.current
    if (!action) return
    pendingScroll.current = null
    const scroll = scrollRef.current
    if (!scroll) return
    const before = scroll.scrollTop
    if (action.kind === 'bottom') scroll.scrollTop = scroll.scrollHeight
    else scroll.scrollTop += scroll.scrollHeight - action.previousHeight
    // Only arm when the position actually moved — an unchanged scrollTop fires no event, and a
    // stale marker would swallow the coach's next scroll that happens to land on the same value.
    programmaticScrollTop.current = scroll.scrollTop === before ? null : scroll.scrollTop
  }, [messages])

  const mergePage = (pageMessages: ChatMessage[], otherLastRead: ChatReadCursor | null, scrollToBottom: boolean) => {
    const next = mergeMessages(messagesRef.current, pageMessages)
    commitMessages(next)
    chatOutbox.reconcile(conversation.id, pageMessages, me.id)
    commitOtherLastRead(otherLastRead)
    // An anchor already queued means the coach explicitly asked for older history; React may batch
    // both updates into one commit, and yanking them back to the bottom would undo that click.
    if (scrollToBottom && pendingScroll.current?.kind !== 'anchor') pendingScroll.current = { kind: 'bottom' }
    return next
  }

  // Evaluated at merge time, never at tick start: a request can be in flight while the coach
  // scrolls up and loads older history, and a pre-request sample would then yank them back down.
  const isNearBottom = () => {
    const scroll = scrollRef.current
    return !scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= 48
  }

  useVisiblePolling(async () => {
    if (sessionDead) return
    try {
      if (!initialized.current || pollSeq.current === 0) {
        const page = await getMessages(conversation.id, { mode: 'latest', limit: 50 })
        // A response landing after unmount (the coach switched students) must
        // not issue read receipts for the conversation they just left.
        if (!alive.current) return
        initialized.current = true
        setHasMoreHistory(page.meta.has_more)
        setError('')
        pollSeq.current = Math.max(pollSeq.current, maxSeq(page.messages))
        const next = mergePage(page.messages, page.meta.other_last_read, true)
        await markReadIfNeeded(next)
        return 5_000
      }

      let otherLastRead: ChatReadCursor | null = null
      const result = await catchUpSince(async (afterSeq) => {
        const page = await getMessages(conversation.id, { mode: 'since', seq: afterSeq, limit: 50 })
        otherLastRead = newerCursor(otherLastRead, page.meta.other_last_read)
        return page
      }, pollSeq.current)
      if (!alive.current) return
      pollSeq.current = Math.max(pollSeq.current, maxSeq(result.messages))
      const next = result.messages.length > 0
        ? mergePage(result.messages, otherLastRead, isNearBottom())
        : messagesRef.current
      if (result.messages.length === 0) commitOtherLastRead(otherLastRead)
      await markReadIfNeeded(next)
      return result.pagesFetched > 1 ? Math.min(30_000, result.pagesFetched * 2_000) : 5_000
    } catch (caught) {
      if (!initialized.current && alive.current) setError(S.chat.loadFailed)
      handleError(caught)
      return 5_000
    }
  }, 5_000, { enabled: !sessionDead && visible, immediate: true })

  const loadHistory = async () => {
    const beforeSeq = minSeq(messagesRef.current)
    if (!beforeSeq || loadingHistory) return
    setLoadingHistory(true)
    try {
      const page = await getMessages(conversation.id, { mode: 'before', seq: beforeSeq, limit: 50 })
      // Sampled here, not before the request: a poll tick can append to the bottom while the
      // history page is in flight, and a pre-request height would fold that growth into the
      // anchor delta and shove the coach down by it.
      const oldHeight = scrollRef.current?.scrollHeight ?? 0
      const next = mergeMessages(messagesRef.current, page.messages)
      commitMessages(next)
      chatOutbox.reconcile(conversation.id, page.messages, me.id)
      commitOtherLastRead(page.meta.other_last_read)
      setHasMoreHistory(page.meta.has_more)
      pendingScroll.current = { kind: 'anchor', previousHeight: oldHeight }
    } catch (caught) {
      handleError(caught)
    } finally {
      if (alive.current) setLoadingHistory(false)
    }
  }

  const renewImage = async (message: ChatMessage) => {
    if (imageRenewalAttempted.current.has(message.id)) {
      setUnavailableImageIds((prev) => new Set(prev).add(message.id))
      return
    }
    imageRenewalAttempted.current.add(message.id)
    const now = Date.now()
    const renewalAt = Math.max(now, lastImageRenewalAt.current + 500)
    const delay = renewalAt - now
    // Reserve the slot before awaiting so several images failing in the same
    // frame are still spaced 500ms apart rather than all observing the old time.
    lastImageRenewalAt.current = renewalAt
    if (delay > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, delay))
    if (!alive.current) return
    try {
      const page = await getMessages(conversation.id, { mode: 'before', seq: message.seq + 1, limit: 1 })
      const renewed = page.messages.find((candidate) => candidate.seq === message.seq)
      if (!renewed?.image_url) throw new Error('CHAT_IMAGE_UNAVAILABLE')
      mergePage([renewed], page.meta.other_last_read, false)
    } catch (caught) {
      if (alive.current) setUnavailableImageIds((prev) => new Set(prev).add(message.id))
      handleError(caught)
    }
  }

  const receipt = messages ? readReceiptFor(messages, me.id, snapshot.other_last_read) : null
  const pendingItems = chatOutbox.itemsFor(conversation.id)
  const locale = resolveLocale()
  // Share one clock for the whole thread, including set cards. A system time
  // zone change must also invalidate the cached day labels.
  const clock = messageClock()
  const timeZone = clock.resolvedOptions().timeZone
  const messageGroups = useMemo(() => {
    const ordered = [...(error ? [] : messages ?? []), ...(timeline ?? [])]
    ordered.sort((a, b) => a.created_at.localeCompare(b.created_at) || ('seq' in a && 'seq' in b ? a.seq - b.seq : 0))
    return groupMessagesByDay(ordered, now)
  }, [error, messages, timeline, now, locale, timeZone])
  const standalone = useStandaloneVideos(messages, scrollRef, conversation.other_party.id, studentName, bindLost || sessionDead)
  const todayKey = localDayKey(now)
  const lastMessageGroupIsToday = messageGroups.at(-1)?.key === todayKey
  const pendingSharesLastMessageGroup = !error && lastMessageGroupIsToday
  return <>
    <div className="chat-thread" ref={scrollRef} aria-busy={messages === null && !error}>
      {hasMoreHistory && <button className="chat-more" disabled={loadingHistory} onClick={() => { void loadHistory() }}>
        {loadingHistory ? S.common.loadingEllipsis : S.chat.loadEarlier}
      </button>}
      {error && <div className="empty-state">{error}</div>}
      {!error && messages === null && <div className="empty-state">{S.common.loadingEllipsis}</div>}
      {!error && messages?.length === 0 && !timeline?.length && pendingItems.length === 0 && <div className="empty-state">{S.chat.noMessages}</div>}
      {messageGroups.map((group, index) => <section className="chat-day-group" key={group.key}>
        <div className="chat-day-label">{group.label}</div>
        {group.messages.map((message) => 'content' in message ? <div key={message.id}>{message.content}</div> : <ChatBubble
          key={message.id}
          onViewDay={skipLinks?.get(message.id)}
          exerciseCard={renderExerciseCard(message)}
          videoCapsule={standalone.cover(message) ?? renderVideoCapsule?.(message)}
          message={message}
          sentAt={chatClockTime(message.created_at, clock)}
          mine={message.sender_id === me.id}
          senderLabel={studentName}
          receipt={receipt?.messageId === message.id ? receipt.status : null}
          imageUnavailable={unavailableImageIds.has(message.id)}
          onImageError={() => { void renewImage(message) }}
          onPlayVideo={() => {
            const parsed = parseSetRefMessage(message)
            if (!parsed) return
            onPlayVideo({
              setLogId: parsed.setRef.set_log_id,
              dayDate: parsed.setRef.day_date,
              exerciseName: parsed.setRef.exercise_name,
              setIndex: parsed.setRef.set_number - 1,
            })
          }}
        />)}
        {index === messageGroups.length - 1 && pendingSharesLastMessageGroup
          && pendingItems.map((item) => <PendingBubble key={item.clientId} item={item} />)}
      </section>)}
      {pendingItems.length > 0 && !pendingSharesLastMessageGroup
        && <section className="chat-day-group" key={todayKey}>
          <div className="chat-day-label">{S.common.today}</div>
          {pendingItems.map((item) => <PendingBubble key={item.clientId} item={item} />)}
        </section>}
    </div>
    {standalone.player}
    {renderComposer ? renderComposer(conversation, sessionDead || bindLost) : <ChatComposer
      compact={compact}
      conversationId={conversation.id}
      initialDraft={initialDraft}
      disabled={sessionDead || bindLost}
      onDraftChange={onDraftChange}
    />
    }
    {bindLost && <em className="chat-blocked">{S.chat.cannotSendBindLost}</em>}
  </>
}

function PendingBubble({ item }: { item: OutboxItem }) {
  const failure = item.status.state === 'failed' ? item.status : null
  return <div className="chat-message mine pending">
    <div className="chat-message-meta"><span>{S.chat.me}</span></div>
    <div className="chat-bubble mine"><p>{item.body}</p></div>
    <small className={`chat-send-state${failure ? ' failed' : ''}`}>
      {failure ? S.chat.sendFailed : S.chat.sending}
      {failure?.retryable && <button type="button" onClick={() => chatOutbox.retry(item.clientId)}>{S.common.retry}</button>}
      {failure?.retryable && <button type="button" onClick={() => chatOutbox.discard(item.clientId)}>{S.editor.discard}</button>}
    </small>
  </div>
}

function ChatComposer({ conversationId, initialDraft, disabled, onDraftChange, compact }: {
  compact?: boolean
  conversationId: string
  initialDraft: string
  disabled: boolean
  onDraftChange: (text: string) => void
}) {
  const [draft, setDraft] = useState(initialDraft)
  const [blocked, setBlocked] = useState(false)
  const draftRef = useRef(initialDraft)
  const composing = useRef(false)
  const quickReplies = S.chat.quickReplies

  useEffect(() => () => onDraftChange(draftRef.current), [conversationId])
  useEffect(() => registerReloadBlocker(() => draftRef.current.trim() !== ''), [])

  const changeDraft = (text: string) => {
    setBlocked(false)
    chatOutbox.editBlockedDraft(conversationId, text)
    draftRef.current = text
    setDraft(text)
  }
  useBlockedChatDraft(conversationId, draftRef, restored => {
    setDraft(restored)
    onDraftChange(restored)
    setBlocked(true)
  })
  const applyQuickReply = (reply: string) => {
    const current = draftRef.current
    // Programmatic writes bypass the textarea's maxLength, so clamp here too.
    changeDraft((current === '' ? reply : `${current}\n${reply}`).slice(0, MAX_MESSAGE_CHARS))
  }
  useGlobalKeyboardHandler(({ event, editable }) => {
    if (
      compact
      || disabled
      || editable
      || !event.altKey
      || event.metaKey
      || event.ctrlKey
      || event.shiftKey
    ) return false
    const shortcut = /^(?:Digit|Numpad)([1-5])$/.exec(event.code)
    const index = shortcut ? Number(shortcut[1]) - 1 : -1
    const reply = quickReplies[index]
    if (!reply) return false
    event.preventDefault()
    applyQuickReply(reply)
    return true
  }, 10)
  const send = () => {
    const body = draftRef.current.trim()
    if (disabled || body === '' || body.length > MAX_MESSAGE_CHARS) return
    chatOutbox.enqueue(conversationId, draftRef.current)
    changeDraft('')
    onDraftChange('')
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    send()
  }
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || composing.current) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      send()
    }
  }

  const tooLong = draft.trim().length > MAX_MESSAGE_CHARS
  return <form className="chat-composer" onSubmit={submit}>
    {tooLong && <small role="alert">{S.chat.messageTooLong}</small>}
    {blocked && <small role="alert">{S.chat.contentBlocked}</small>}
    {!compact && <div className="chat-quick-replies" aria-label={S.chat.quickRepliesAria}>
      {quickReplies.map((reply, index) => <button
        type="button"
        className="chat-quick-reply"
        key={reply}
        disabled={disabled}
        onClick={() => applyQuickReply(reply)}
      >
        <span>{reply}</span>
        <kbd>⌥{index + 1}</kbd>
      </button>)}
    </div>}
    <div className="chat-composer-row">
      <textarea
        aria-label={S.chat.inputMessage}
        value={draft}
        maxLength={MAX_MESSAGE_CHARS}
        rows={1}
        disabled={disabled}
        placeholder={disabled ? S.chat.cannotSend : compact ? S.chat.messagePlaceholder : S.chat.inputMessage}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={(event) => { composing.current = false; changeDraft(event.currentTarget.value) }}
        onChange={(event) => changeDraft(event.currentTarget.value)}
        onKeyDown={keyDown}
        onBlur={() => onDraftChange(draftRef.current)}
      />
      <button type="submit" disabled={disabled || tooLong || draft.trim() === ''}>
        {S.common.send} {!compact && <span>⌘↵</span>}
      </button>
    </div>
  </form>
}

function ChatBubble({ onViewDay, exerciseCard, videoCapsule, message, sentAt, mine, senderLabel, receipt, imageUnavailable, onImageError, onPlayVideo }: {
  onViewDay?: () => void
  exerciseCard?: React.ReactNode
  videoCapsule?: React.ReactNode
  message: ChatMessage
  sentAt: string
  mine: boolean
  senderLabel: string
  receipt: string | null
  imageUnavailable: boolean
  onImageError: () => void
  onPlayVideo: () => void
}) {
  const hasSetRef = parseSetRefMessage(message) !== null
  return <div className={`chat-message${mine ? ' mine' : ''}`}>
    <div className="chat-message-meta">
      <span>{mine ? S.chat.me : senderLabel}</span>
      <time>{sentAt}</time>
    </div>
    <div className={`chat-bubble${mine && !message.removed ? ' mine' : ''}${hasSetRef || exerciseCard ? ' set-ref-bubble' : ''}`}>
      {message.removed ? <RemovedContent/> : exerciseCard || videoCapsule || renderMessageBody(message, onImageError, imageUnavailable, onPlayVideo, sentAt)}
      {!mine && !message.removed && message.kind === 'text' && onViewDay &&
        <button type="button" className="training-alert-action" onClick={onViewDay}>{S.workspace.trainingAlerts.viewDay}</button>}
    </div>
    {/* No set-ref guard needed: a receipt only ever attaches to a message this
        coach sent, and §3 lets only the student send a set card (a coach who
        tries gets 403). The footer is structurally unreachable here. */}
    {receipt && <small className="chat-receipt">{receipt}</small>}
  </div>
}

function localDayKey(value: string | number): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return String(value)
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function chatDayLabel(iso: string, now: number): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return S.chat.unknownDate
  const today = new Date(now)
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const key = localDayKey(iso)
  if (key === localDayKey(today.getTime())) return S.common.today
  if (key === localDayKey(yesterday.getTime())) return S.common.yesterday
  if (resolveLocale() === 'en') return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(date)
  const pad = (part: number) => String(part).padStart(2, '0')
  return S.chat.dayLabel(pad(date.getMonth() + 1), pad(date.getDate()), S.common.weekdaysSundayFirstShort[date.getDay()])
}

function messageClock() {
  return new Intl.DateTimeFormat(resolveLocale() === 'en' ? 'en-US' : 'zh-CN', {
    hour: '2-digit', minute: '2-digit', hour12: false,
  })
}

function chatClockTime(iso: string, clock: Intl.DateTimeFormat): string {
  const date = new Date(iso)
  return Number.isFinite(date.getTime()) ? clock.format(date) : ''
}

function groupMessagesByDay(messages: (ChatMessage | TimelineSupplement)[], now: number): {
  key: string
  label: string
  messages: (ChatMessage | TimelineSupplement)[]
}[] {
  const groups: { key: string; label: string; messages: (ChatMessage | TimelineSupplement)[] }[] = []
  for (const message of messages) {
    const key = localDayKey(message.created_at)
    const current = groups[groups.length - 1]
    if (current?.key === key) current.messages.push(message)
    else groups.push({ key, label: chatDayLabel(message.created_at, now), messages: [message] })
  }
  return groups
}

export function renderMessageBody(
  message: ChatMessage,
  onImageError?: () => void,
  imageUnavailable = false,
  onPlayVideo?: () => void,
  sentAt?: string,
) {
  switch (message.kind) {
    case 'text': {
      const parsed = parseSetRefMessage(message)
      return parsed
        ? <SetRefCard
            parsed={parsed}
            hasVideo={message.video_url !== null}
            sentAt={sentAt ?? chatClockTime(message.created_at, messageClock())}
            onPlayVideo={onPlayVideo}
          />
        : <p>{message.body}</p>
    }
    case 'image':
      return message.image_url && !imageUnavailable
        ? <img src={message.image_url} loading="lazy" alt={S.chat.chatImage} onError={onImageError} />
        : <span className="chat-image-missing">{S.chat.imageUnavailable}</span>
    default:
      return <span className="chat-unknown">{S.chat.unsupportedMessage}</span>
  }
}
