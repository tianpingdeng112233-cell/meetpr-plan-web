import { ReplyBoxFrame } from './ReplyBoxFrame'
import { RemovedContent } from './RemovedContent'
import MessagesPage, { type MessagesPageProps } from './MessagesPage'
import { findChatVideo, parseSetRefMessage, setRefReps } from './setRef'
import type { FeedbackEntry } from '../plan-editor/feedbackModel'
import { fmt, S, resolveLocale } from '../../i18n/strings'
import type { CoachFeedbackResponse } from '../../api/types'
import { CommunicationComposer, type CommunicationDrafts } from './CommunicationComposer'
import { useMemo, type Dispatch, type SetStateAction } from 'react'
import { useEditorEvent } from '../plan-editor/useEditorEvent'
import { videoReference } from './VideoQueue'

export interface CommunicationContext {
  communicationVisible?: boolean
  entries: readonly FeedbackEntry[]
  active?: FeedbackEntry
  feedbackItems: readonly CoachFeedbackResponse[]
  onCancelVideo: () => void
  onFeedbackSent: (item: CoachFeedbackResponse) => void
  onOpenEntry: (entry: FeedbackEntry) => void
  readOnly: boolean
}
interface Props extends MessagesPageProps, CommunicationContext {
  communicationDrafts: CommunicationDrafts
  setCommunicationDrafts: Dispatch<SetStateAction<CommunicationDrafts>>
}

export function EditorChat({ communicationVisible = true, entries, active, feedbackItems, onCancelVideo, onFeedbackSent, onOpenEntry, readOnly, communicationDrafts, setCommunicationDrafts, ...messages }: Props) {
  const openEntry = useEditorEvent(onOpenEntry)
  const locale = resolveLocale()
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  // Roster hydration and draft changes must not rebuild the entire feedback history.
  const timeline = useMemo(() => {
    if (!feedbackItems.length) return []
    const byVideo = new Map(entries.map(entry => [entry.video.id, entry]))
    const clock = new Intl.DateTimeFormat(locale, { timeZone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    return [...feedbackItems].sort((a, b) => a.posted_at.localeCompare(b.posted_at)).map(item => {
      const entry = item.video_id ? byVideo.get(item.video_id) : undefined
      const label = entry ? videoReference(entry) : `${item.day_date ?? ''} · ${item.video_id || item.plan_exercise_id ? S.block.feedback : S.block.legacyDayFeedback}`
      const date = new Date(item.posted_at)
      return { id: `feedback:${item.id}`, created_at: item.posted_at, content: <article className="chat-message mine communication-feedback" data-feedback-id={item.id}>
        <div className="chat-message-meta">{S.chat.me} · {Number.isFinite(date.getTime()) ? clock.format(date) : S.chat.unknownDate}</div>
        <div className={item.removed ? 'chat-bubble' : 'chat-bubble mine'}>{item.removed ? <RemovedContent/> : <><button type="button" disabled={!entry} onClick={() => entry && openEntry(entry)}>{label}</button><p>{item.text}</p></>}</div>
        <small className="chat-send-state">{item.read_at ? S.block.feedbackRead : S.block.feedbackUnread}</small>
      </article> }
    })
  }, [entries, feedbackItems, locale, timeZone, openEntry])
  return <div className="editor-communication">
    <MessagesPage key={messages.selectedStudentId} {...messages} floating visible={communicationVisible} timeline={timeline}
      renderComposer={(conversation, disabled) => <ReplyBoxFrame visible={communicationVisible}>
        <CommunicationComposer studentId={messages.selectedStudentId} active={active}
          drafts={communicationDrafts} setDrafts={setCommunicationDrafts} disabled={disabled || readOnly} conversationId={conversation?.id ?? null}
          onCancelVideo={onCancelVideo} onFeedbackSent={onFeedbackSent}
          onConversationOpened={conversation => {
            messages.onConversationsChanged(previous => [conversation, ...previous.filter(item => item.id !== conversation.id)])
            messages.onActiveIdChange(conversation.id)
          }} />
      </ReplyBoxFrame>}
      renderVideoCapsule={message => {
        const parsed = parseSetRefMessage(message)
        if (!parsed || !message.video_url) return undefined
        const ref = parsed.setRef
        const target = { setLogId: ref.set_log_id, dayDate: ref.day_date, exerciseName: ref.exercise_name, setIndex: ref.set_number - 1 }
        const video = findChatVideo(entries.map(entry => entry.video), target)
        const entry = entries.find(entry => entry.video.id === video?.id)
        const position = entry?.inPlan ? `W${entry.week} · D${entry.day} · ` : `${ref.day_date.slice(5).replace('-', '/')} · `
        const name = fmt.exerciseName({ name: video?.exercise_name ?? ref.exercise_name, name_en: video ? video.name_en : undefined })
        return <button type="button" className="chat-video-capsule" onClick={() => messages.onPlayVideo?.(messages.selectedStudentId, target)}>
          <span className="chat-video-thumbnail" aria-hidden="true">▶</span>
          <span className="chat-video-caption"><b>{position}{name}</b><small>{S.video.setNumber(ref.set_number)} · {ref.weight_kg ?? '—'}×{setRefReps(ref)}{ref.rpe ? ` @${ref.rpe}` : ''}</small></span>
          {video?.viewed_at === null && <em>{S.chat.unwatchedVideo}</em>}
        </button>
}} />
  </div>
}
