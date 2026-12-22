import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getMessages } from '../../api/chat'
import type { ChatMessage } from '../../api/types'
import { S } from '../../i18n/strings'
import { LockIcon } from '../plan-editor/components/VideoMarker'
import { forwardBrowser } from '../video-forward/browser'
import { blockVideo, useVip } from '../vip/context'
import { useGlobalKeyboardHandler } from '../workspace/globalKeyboard'

function fileName(studentName: string, sentAt: string, type: string) {
  const name = studentName.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '').trim() || S.chat.unnamedStudent
  const date = new Date(sentAt)
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = pad(date.getMonth() + 1) + pad(date.getDate()) + '-' + pad(date.getHours()) + pad(date.getMinutes())
  const extension = /^video\/(quicktime|mov)(;|$)/i.test(type) ? 'mov' : 'mp4'
  return name + '-' + stamp + '.' + extension
}

interface VideoProps {
  message: ChatMessage
  studentName: string
}

export function StandaloneVideo({ message, studentName }: VideoProps) {
  const { enforced, paidVersion } = useVip()
  const [lockedAtPaymentVersion, setLockedAtPaymentVersion] = useState<number | null>(null)
  const locked = enforced && (message.video_locked || lockedAtPaymentVersion === paidVersion)
  const [failedPoster, setFailedPoster] = useState<string>()
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null)
  const poster = message.poster_url
  return <>
    <button type="button" className="chat-video-cover" aria-haspopup="dialog" aria-label={locked ? S.chat.videoLocked : S.chat.playVideo}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
      onClick={event => {
        if (locked && blockVideo({ video_locked: true })) return
        setTrigger(event.currentTarget)
      }}>
      {!locked && poster && poster !== failedPoster && <img src={poster} alt="" loading="lazy" onError={() => setFailedPoster(poster)} />}
      {locked ? <em className="vip-video-label"><LockIcon />VIP</em> : <span aria-hidden="true">▶</span>}
    </button>
    {trigger && !locked && createPortal(<VideoDialog message={message} studentName={studentName}
      trigger={trigger} onClose={() => setTrigger(null)}
      onLocked={() => { setLockedAtPaymentVersion(paidVersion); setTrigger(null) }} />, document.body)}
  </>
}

type Playback =
  | { state: 'loading' | 'unsupported' }
  | { state: 'failed'; resumeAt: number }
  | { state: 'ready'; url: string; resumeAt: number; attempt: number }

function VideoDialog({ message, studentName, trigger, onClose, onLocked }: VideoProps & {
  trigger: HTMLButtonElement
  onClose: () => void
  onLocked: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { enforced } = useVip()
  const freshLink = async () => {
    const page = await getMessages(message.conversation_id, { mode: 'before', seq: message.seq + 1, limit: 1 })
    const fresh = page.messages.find(candidate => candidate.seq === message.seq)
    if (!dialog.current?.open || !fresh || fresh.removed) throw new Error('CHAT_VIDEO_UNAVAILABLE')
    if (enforced && blockVideo(fresh)) {
      onLocked()
      throw new Error('CHAT_VIDEO_LOCKED')
    }
    if (!fresh.video_url) throw new Error('CHAT_VIDEO_UNAVAILABLE')
    return fresh.video_url
  }

  const [playback, setPlayback] = useState<Playback>({ state: 'loading' })
  const attempts = useRef(0)
  const renewed = useRef(false)
  const load = async (resumeAt = 0, automatic = false) => {
    // A renewal can return the same URL. Remount the failed media element even then.
    const attempt = ++attempts.current
    renewed.current = automatic
    setPlayback({ state: 'loading' })
    try {
      const url = await freshLink()
      setPlayback({ state: 'ready', url, resumeAt, attempt })
    } catch {
      setPlayback({ state: 'failed', resumeAt })
    }
  }
  useEffect(() => {
    if (!attempts.current) void load()
  }, [message])

  const [downloadState, setDownloadState] = useState<'idle' | 'pending' | 'failed'>('idle')
  const downloadRequest = useRef<AbortController>()
  const download = async () => {
    if (downloadRequest.current) return
    const controller = new AbortController()
    downloadRequest.current = controller
    const { signal } = controller
    setDownloadState('pending')
    try {
      const url = await freshLink()
      if (signal.aborted) return
      const response = await fetch(url, { signal })
      if (!response.ok) throw new Error('CHAT_DOWNLOAD_FAILED')
      const blob = await response.blob()
      if (signal.aborted) return
      const name = fileName(studentName, message.created_at, blob.type)
      forwardBrowser.download(new File([blob], name, { type: blob.type }))
      setDownloadState('idle')
    } catch {
      if (!signal.aborted) setDownloadState('failed')
    } finally {
      downloadRequest.current = undefined
    }
  }

  useLayoutEffect(() => {
    const el = dialog.current!
    if (el.showModal) el.showModal()
    else el.open = true
    el.focus()
    return () => {
      downloadRequest.current?.abort()
      el.querySelector('video')?.pause()
      el.close?.()
      trigger.focus({ preventScroll: true })
    }
  }, [trigger])
  useGlobalKeyboardHandler(({ event }) => {
    const focused = document.activeElement?.closest('dialog[open]')
    if (focused && focused !== dialog.current) return false
    if ((event.metaKey || event.ctrlKey) && ['k', 's', 'z'].includes(event.key.toLowerCase())) event.preventDefault()
    if (event.key === 'Escape') { event.preventDefault(); onClose() }
    return true
  }, 1100)
  const downloadButton = <button type="button" disabled={downloadState === 'pending'} onClick={() => void download()}>
    {downloadState === 'pending' ? S.chat.downloading : S.chat.download}
  </button>
  return <dialog ref={dialog} role="dialog" className="chat-video-dialog" aria-label={S.chat.playVideo}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="chat-video-actions">
      {playback.state !== 'unsupported' && downloadButton}
      <button type="button" aria-label={S.video.closePlayer} onClick={onClose}>×</button>
    </div>
    {downloadState === 'failed' && <p className="chat-video-download-error" role="alert">{S.chat.downloadFailed}</p>}
    {playback.state === 'loading' && <p role="status">{S.video.gettingLink}</p>}
    {playback.state === 'failed' && <div className="chat-video-notice" role="alert">
      <p>{S.video.loadFailed}</p>
      <button type="button" onClick={() => void load(playback.resumeAt)}>{S.common.retry}</button>
    </div>}
    {playback.state === 'unsupported' && <div className="chat-video-notice" role="alert">
      <p>{S.chat.videoUnsupported}</p>
      {downloadButton}
    </div>}
    {playback.state === 'ready' && <video key={playback.attempt} src={playback.url} controls autoPlay playsInline
      onPlaying={() => { renewed.current = false }}
      onLoadedMetadata={({ currentTarget: video }) => {
        if (video.videoWidth === 0) {
          video.pause()
          setPlayback({ state: 'unsupported' })
        } else if (playback.resumeAt > 0) video.currentTime = playback.resumeAt
      }}
      onError={({ currentTarget: video }) => {
        if (renewed.current) setPlayback({ state: 'unsupported' })
        else void load(video.currentTime, true)
      }}
    />}
  </dialog>
}
