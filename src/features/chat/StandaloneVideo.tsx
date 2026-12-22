import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { PreparedAnnotation } from './CommunicationComposer'
import { getMessages } from '../../api/chat'
import type { ChatMessage } from '../../api/types'
import { S } from '../../i18n/strings'
import { LockIcon } from '../plan-editor/components/VideoMarker'
import { blockVideo, useVip } from '../vip/context'
import { useGlobalKeyboardHandler } from '../workspace/globalKeyboard'
import { VideoWorkbench } from '../workspace/VideoWorkbench'

export const ChatVideoHost = createContext<{
  rail: RefObject<HTMLElement>
  feedbackActive: boolean
  readOnly: boolean
  canLeave: () => boolean
  beforeOpen: () => void
  showChat: () => void
  onAnnotationEditingChange: (editing: boolean) => void
  onAnnotationPrepared?: (image: PreparedAnnotation) => void
  onVisibilityChange: (visible: boolean) => void
} | null>(null)

type Clip = ChatMessage & { video_id: string }
const isClip = (message: ChatMessage): message is Clip =>
  message.kind === 'text' && !!message.video_id && !message.removed && message.set_ref == null && message.exercise_ref == null

function VideoCover({ message, locked, onOpen }: { message: Clip; locked: boolean; onOpen: () => void }) {
  const [failedPoster, setFailedPoster] = useState<string>()
  const poster = message.poster_url
  return <button type="button" className="chat-video-cover" data-chat-video-seq={message.seq} aria-haspopup="dialog"
    aria-label={locked ? S.chat.videoLocked : S.chat.playVideo}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
    onClick={onOpen}>
    {!locked && poster && poster !== failedPoster && <img src={poster} alt="" loading="lazy" onError={() => setFailedPoster(poster)} />}
    {locked ? <em className="vip-video-label"><LockIcon />VIP</em> : <span aria-hidden="true">▶</span>}
  </button>
}

function clipTitle(sentAt: string) {
  const date = new Date(sentAt)
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${S.chat.videoTitle} · ${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function useStandaloneVideos(messages: ChatMessage[] | null, thread: RefObject<HTMLElement>, studentId: string, studentName: string, unavailable: boolean) {
  const host = useContext(ChatVideoHost)
  const { enforced, paidVersion } = useVip()
  const [locks, setLocks] = useState<Record<number, number>>({})
  const locked = (clip: Clip) => enforced && (!!clip.video_locked || locks[clip.seq] === paidVersion)
  const clips = useMemo(() => (messages ?? []).filter(isClip)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.seq - b.seq), [messages])
  const [seq, select] = useState<number | null>(null)
  const index = clips.findIndex(clip => clip.seq === seq)
  const current = !unavailable && !host?.feedbackActive ? clips[index] : undefined
  const visible = !!current
  const onVisibilityChange = host?.onVisibilityChange
  useLayoutEffect(() => {
    if (!visible) { select(null); return }
    onVisibilityChange?.(true)
    return () => onVisibilityChange?.(false)
  }, [visible, onVisibilityChange])
  const open = (clip: Clip) => {
    if (locked(clip) && blockVideo({ video_locked: true })) return
    if (unavailable || (host && !host.canLeave())) return
    host?.beforeOpen()
    select(clip.seq)
  }
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    if (seq !== null) return
    returnFocus.current?.focus({ preventScroll: true })
    returnFocus.current = null
  }, [seq])
  const close = () => {
    if (host && !host.canLeave()) return
    returnFocus.current = thread.current?.querySelector<HTMLButtonElement>(`[data-chat-video-seq="${seq}"]`) ?? null
    if (returnFocus.current?.closest('[hidden]')) host?.showChat()
    select(null)
  }
  useGlobalKeyboardHandler(({ event, editable }) => {
    if (!current || event.key !== 'Escape') return false
    event.preventDefault()
    if (editable && event.target instanceof HTMLElement && event.target.closest('.communication-composer')) {
      host?.rail.current?.focus({ preventScroll: true })
      return true
    }
    close()
    return true
  }, 100)

  const conversationId = current?.conversation_id
  // A late VIP response must not close a newer opening of the same message.
  const generation = useRef(0)
  useLayoutEffect(() => () => { generation.current++ }, [seq, enforced, paidVersion])
  const renew = useCallback(async () => {
    if (seq == null || !conversationId) throw new Error('CHAT_VIDEO_UNAVAILABLE')
    const request = generation.current
    const page = await getMessages(conversationId, { mode: 'before', seq: seq + 1, limit: 1 })
    const fresh = page.messages.find(candidate => candidate.seq === seq)
    if (request !== generation.current || !fresh || !isClip(fresh)) throw new Error('CHAT_VIDEO_UNAVAILABLE')
    if (enforced && blockVideo(fresh)) {
      setLocks(previous => ({ ...previous, [seq]: paidVersion }))
      select(null)
      throw new Error('CHAT_VIDEO_LOCKED')
    }
    if (!fresh.video_url) throw new Error('CHAT_VIDEO_UNAVAILABLE')
    return fresh.video_url
  }, [conversationId, seq, enforced, paidVersion])

  return {
    cover: (message: ChatMessage) => isClip(message)
      ? <VideoCover message={message} locked={locked(message)} onOpen={() => open(message)} />
      : undefined,
    // Keep ReplyVideoLayout context, but mount alongside the rail so collapsing it never hides playing media.
    player: current && createPortal(<VideoWorkbench studentId={studentId} readOnly={host?.readOnly} embedded={{
      video: { id: current.video_id, created_at: current.created_at, logged_at: null, plan_exercise_id: null, set_log_id: null },
      renewChatUrl: renew, unified: true, studentName, title: clipTitle(current.created_at),
      onAnnotationEditingChange: host?.onAnnotationEditingChange, onAnnotationPrepared: host?.onAnnotationPrepared,
      anchor: host?.rail ?? thread, positionLabel: `${index + 1} / ${clips.length}`, onClose: close,
      onPrevious: index > 0 ? () => open(clips[index - 1]) : undefined,
      onNext: index < clips.length - 1 ? () => open(clips[index + 1]) : undefined,
    }} />, host?.rail.current?.parentElement ?? document.body),
  }
}
