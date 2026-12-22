import { observeFeedback } from '../workspace/coachOperation'
import { isContentBlocked } from '../../api/errors'
import { useBlockedChatDraft } from './useBlockedChatDraft'
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { openConversation } from '../../api/chat'
import { postCoachFeedback } from '../../api/coach'
import { abortChatImage, sendChatImage, type ChatImageSendSession } from '../../api/uploads'
import type { ChatConversation, CoachFeedbackResponse } from '../../api/types'
import type { FeedbackEntry } from '../plan-editor/feedbackModel'
import { chatOutbox } from './chatOutbox'
import { videoDate, videoReference } from './VideoQueue'
import { S } from '../../i18n/strings'

export interface PreparedAnnotation {
  blob: Blob
  session: ChatImageSendSession
  note?: string
  imageSent?: boolean
  onSent?: (attachmentId?: string, note?: string) => Promise<void>
}
export interface CommunicationDraft { text: string; images: PreparedAnnotation[]; busy?: boolean; error?: string }
export type CommunicationDrafts = Record<string, CommunicationDraft>
export const communicationDraftKey = (studentId: string, videoId?: string | null) => `${studentId}:${videoId ?? 'chat'}`
const empty: CommunicationDraft = { text: '', images: [] }

function ImagePreview({ image, disabled, onRemove }: { image: PreparedAnnotation; disabled: boolean; onRemove: () => void }) {
  const [url, setUrl] = useState('')
  useEffect(() => { const url = URL.createObjectURL(image.blob); setUrl(url); return () => URL.revokeObjectURL(url) }, [image.blob])
  return <figure><img src={url} alt={S.video.annotation} /><button type="button" aria-label={S.block.removeImage} disabled={disabled} onClick={onRemove}>×</button></figure>
}

export function CommunicationComposer({ studentId, active, drafts, setDrafts, disabled, conversationId, onConversationOpened, onCancelVideo, onFeedbackSent }: {
  studentId: string; active?: FeedbackEntry; drafts: CommunicationDrafts; setDrafts: Dispatch<SetStateAction<CommunicationDrafts>>
  disabled: boolean; conversationId: string | null; onConversationOpened: (conversation: ChatConversation) => void
  onCancelVideo: () => void; onFeedbackSent: (feedback: CoachFeedbackResponse) => void
}) {
  const key = communicationDraftKey(studentId, active?.video.id)
  const draft = drafts[key] ?? empty
  // A send can finish after switching students. Its callback keeps the old draft's ref.
  const draftText = useMemo(() => ({ current: '' }), [key])
  draftText.current = draft.text
  const composing = useRef(false)
  const sending = useRef(new Set<string>())
  const limit = active ? 2000 : 4000
  const update = (key: string, mutate: (draft: CommunicationDraft) => CommunicationDraft) => setDrafts(all => ({ ...all, [key]: mutate(all[key] ?? empty) }))
  useBlockedChatDraft(active ? null : conversationId, draftText, text => {
    update(key, value => ({ ...value, text, error: S.chat.contentBlocked }))
  })
  const send = async () => {
    const text = draft.text.trim()
    if (disabled || draft.busy || sending.current.has(key) || (!text && draft.images.length === 0) || text.length > limit) return
    const outbox = chatOutbox
    sending.current.add(key)
    update(key, value => ({ ...value, busy: true, error: '' }))
    try {
      let target = conversationId
      const ensureConversation = async () => {
        if (!target) { const conversation = await openConversation(studentId); target = conversation.id; onConversationOpened(conversation) }
        return target
      }
      if (text) {
        if (active) {
          const item = await observeFeedback('text', studentId, active.video.id, () => postCoachFeedback({ student_id: studentId, video_id: active.video.id, plan_exercise_id: active.video.plan_exercise_id, day_date: videoDate(active), text }))
          onFeedbackSent(item)
        } else {
          const id = await ensureConversation()
          draftText.current = ''
          outbox.editBlockedDraft(id, '')
          outbox.enqueue(id, draft.text)
        }
        // Commit each successful part before attempting the next. Retrying an image
        // must never post a previously confirmed feedback message a second time.
        update(key, value => ({ ...value, text: value.text === draft.text ? '' : value.text }))
      }
      for (const image of draft.images) {
        if (!image.imageSent) {
          const message = await sendChatImage(await ensureConversation(), image.blob, image.session)
          outbox.publishConfirmed(message)
          update(key, value => ({ ...value, images: value.images.map(item =>
            item === image ? { ...item, imageSent: true } : item) }))
        }
        await image.onSent?.(image.session.attachmentId, image.note)
        update(key, value => ({ ...value, images: value.images.filter(item => item.session !== image.session) }))
      }
    } catch (error) {
      update(key, value => ({ ...value, error: isContentBlocked(error) ? S.chat.contentBlocked : S.block.sendPartsFailed }))
    } finally {
      sending.current.delete(key)
      update(key, value => ({ ...value, busy: false }))
    }
  }
  const chatTooLong = !active && draft.text.trim().length > limit
  return <form className="chat-composer communication-composer" onSubmit={event => { event.preventDefault(); void send() }}>
    {active && <div className="communication-reply"><span>▹ {videoReference(active)}</span><button type="button" aria-label={S.block.cancelVideoReply} onClick={onCancelVideo}>×</button></div>}
    {draft.images.length > 0 && <div className="communication-images">{draft.images.map(image => <div key={image.session.clientId}>
      {image.imageSent && image.onSent && <input aria-label={S.video.markerComment} value={image.note ?? ''} maxLength={500}
        disabled={disabled || !!draft.busy} onChange={event => {
          const note = event.target.value
          update(key, value => ({ ...value, error: '', images: value.images.map(item => item === image ? { ...item, note } : item) }))
        }} />}
      <ImagePreview image={image} disabled={disabled || !!draft.busy} onRemove={() => {
        if (!image.imageSent) abortChatImage(image.session)
        update(key, value => ({ ...value, images: value.images.filter(item => item !== image) }))
      }} />
    </div>)}</div>}
    <textarea aria-label={active ? S.block.replyVideo : S.chat.messages} value={draft.text} maxLength={limit} disabled={disabled || !!draft.busy}
      placeholder={active ? S.video.feedbackPlaceholder : S.chat.messagePlaceholder}
      onChange={event => {
        const text = event.target.value
        draftText.current = text
        if (!active && conversationId) chatOutbox.editBlockedDraft(conversationId, text)
        update(key, value => ({ ...value, text, error: '' }))
      }}
      onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229 || composing.current) return
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send() }
      }} />
    {chatTooLong && <small role="alert">{S.chat.messageTooLong}</small>}
    {draft.error && <small role="alert">{draft.error}</small>}
    <footer><small>{S.block.enterHint}</small><button type="submit" disabled={disabled || chatTooLong || !!draft.busy || (!draft.text.trim() && !draft.images.length)}>{draft.busy ? S.video.sending : S.common.send} ▹</button></footer>
  </form>
}
