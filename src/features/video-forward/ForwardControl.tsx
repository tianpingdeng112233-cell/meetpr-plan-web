import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { currentUser } from '../../api/auth'
import { getUploadUrl } from '../../api/coach'
import type { StudentVideo } from '../../api/types'
import { formatActualReps } from '../plan-editor/actualReps'
import { localDate } from '../workspace/serviceTerm'
import { S } from '../../i18n/strings'
import { forwardBrowser, maxSourceBytes, probeForwardSupport, type ForwardDependencies } from './browser'
import './forward.css'

function consentKey() {
  const id = currentUser()?.id
  return id && 'mpw.videoForward.consent.' + id
}
function hasConsent() {
  try { const key = consentKey(); return !!key && localStorage.getItem(key) === '1' }
  catch { return false }
}
function rememberConsent() {
  try { const key = consentKey(); if (key) localStorage.setItem(key, '1') }
  catch { /* A restricted browser asks again next time. */ }
}
function wechatHintKey() {
  try {
    const id = currentUser()?.id
    return id ? 'mpw.videoForward.wechatHint.' + id : null
  } catch { return null }
}

// A 'show' claims one of this coach's three appearances. Storage is best effort.
function recordWechatHint(key: string | null, event: 'show' | 'close') {
  if (!key) return true
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    const shown = Number.isInteger(saved?.shown) ? saved.shown : 0
    if (event === 'show' && (saved?.closed || shown >= 3)) return false
    localStorage.setItem(key, JSON.stringify({
      shown: event === 'show' ? shown + 1 : shown,
      closed: event === 'close',
    }))
  } catch { /* Without storage, show the hint on every share. */ }
  return true
}

type ForwardVideo = Pick<StudentVideo, 'id' | 'created_at' | 'exercise_name' | 'weight_kg' | 'reps' | 'to_failure' | 'rpe'> & { size_bytes?: number }

function fileName(video: ForwardVideo, student: string) {
  const name = video.exercise_name?.trim()
  const weight = video.weight_kg?.trim()
  const load = weight && Number.isFinite(+weight) ? String(+weight) + (video.reps == null ? '' : 'x' + formatActualReps(video)) : ''
  const hasSet = name || load || video.reps != null || video.rpe != null
  return [student || S.common.student, hasSet ? name : video.created_at.slice(0, 10), load].filter(Boolean)
    .join('-').replace(/[/\\:*?"<>|]/g, '-') + '.mp4'
}

function chatFileName(student: string, createdAt: string, type: string) {
  const mov = /^video\/(quicktime|mov)(;|$)/i.test(type)
  return (student.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '').trim() || S.chat.unnamedStudent)
    + '-' + localDate(new Date(createdAt)) + (mov ? '.mov' : '.mp4')
}

function TransferProgress({ percent }: { percent: number }) {
  return <><span className="forward-ring" style={{ background: `conic-gradient(white ${percent}%, #ffffff38 0)` }} />{percent}%</>
}

export function ChatVideoDownload({ student, createdAt, renewChatUrl, deps = forwardBrowser }: {
  student: string; createdAt: string; renewChatUrl: () => Promise<string>; deps?: ForwardDependencies
}) {
  const [state, setState] = useState<'idle' | 'failed' | number>('idle')
  const job = useRef<AbortController>()
  useLayoutEffect(() => () => job.current?.abort(), [])

  async function download() {
    if (job.current) return
    job.current = new AbortController()
    const { signal } = job.current
    setState(0)
    try {
      const url = await renewChatUrl()
      signal.throwIfAborted()
      const blob = await deps.fetchSource(url, renewChatUrl, signal, fraction => {
        if (!signal.aborted) setState(Math.round(100 * fraction))
      })
      signal.throwIfAborted()
      deps.download(new File([blob], chatFileName(student, createdAt, blob.type), { type: blob.type }))
      setState('idle')
    } catch {
      if (!signal.aborted) setState('failed')
    } finally {
      job.current = undefined
    }
  }

  const busy = typeof state === 'number'
  return <div className="forward-controls">
    <button type="button" className={'forward-button ' + (busy ? 'busy' : state)}
      aria-live="polite" disabled={busy} onClick={download}>
      {busy ? <TransferProgress percent={state} /> : <>
        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 2v8m-3.5-3.5L8 10l3.5-3.5M2.5 13.5h11" />
        </svg>{state === 'failed' ? S.common.retry : S.chat.download}</>}
    </button>
  </div>
}

function ConsentDialog({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const title = useId()
  const description = useId()
  const cancel = useRef<HTMLButtonElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    cancel.current?.focus()
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onCancel() }
      if (event.key === 'Tab') {
        event.preventDefault()
        const next = document.activeElement === cancel.current ? confirm : cancel
        next.current?.focus()
      }
      // Keep player shortcuts from acting underneath the modal. Preserve native button activation.
      event.stopPropagation()
    }
    window.addEventListener('keydown', keydown, true)
    return () => window.removeEventListener('keydown', keydown, true)
  }, [onCancel])
  return <div className="forward-shade">
    <div className="forward-dialog" role="dialog" aria-modal="true" aria-labelledby={title} aria-describedby={description}>
      <strong id={title}>{S.video.forwardTitle}</strong><p id={description}>{S.video.forwardConsent}</p>
      <footer><button type="button" ref={cancel} onClick={onCancel}>{S.common.cancel}</button>
        <button type="button" ref={confirm} onClick={onConfirm}>{S.video.forwardConfirm}</button></footer>
    </div>
  </div>
}

type WechatHint = { coachKey: string | null; phase: 'panel' | 'linger' | 'find' }

export function ForwardControl({ video, url, student, hidden, deps = forwardBrowser, renewChatUrl }: {
  renewChatUrl?: () => Promise<string>
  video: ForwardVideo; url: string; student: string; hidden: boolean; deps?: ForwardDependencies
}) {
  const [supported, setSupported] = useState(false)
  const [asking, setAsking] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'delivering' | 'failed'>('idle')
  const [toast, setToast] = useState<WechatHint | 'downloaded' | 'windowsDownloaded' | null>(null)
  const [percent, setPercent] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  const job = useRef<AbortController>()
  const fetching = useRef<Promise<Blob> | null>(null)
  const cached = useRef<File | null>(null)
  const fetchPercent = 40
  const fetchFraction = useRef(0)
  const busy = useRef(false)
  useEffect(() => {
    if (!toast || toast === 'windowsDownloaded' || (toast !== 'downloaded' && toast.phase === 'panel')) return
    const delay = toast === 'downloaded' ? 4000 : toast.phase === 'find' ? 15_000 : 8000
    const timer = window.setTimeout(() => setToast(null), delay)
    return () => clearTimeout(timer)
  }, [toast])

  useLayoutEffect(() => {
    const lifetime = new AbortController()
    job.current = lifetime
    return () => {
      lifetime.abort()
      fetching.current = null
      cached.current = null
    }
  }, [])
  useEffect(() => {
    const { signal } = job.current!
    void probeForwardSupport().then(ok => { if (!signal.aborted) setSupported(ok) })
  }, [])

  function source() {
    if (!fetching.current) {
      const { signal } = job.current!
      fetchFraction.current = 0
      const renew = renewChatUrl ?? (async () => (await getUploadUrl(video.id)).url)
      const fetchClip = (link: string) => {
        signal.throwIfAborted()
        return deps.fetchSource(link, renew, signal, fraction => {
          if (signal.aborted) return
          fetchFraction.current = fraction
          if (busy.current) setPercent(Math.round(fetchPercent * fraction))
        })
      }
      const request = (video.size_bytes ?? 0) > maxSourceBytes ? Promise.reject(Error('Source exceeds 300 MB'))
        : renewChatUrl ? renewChatUrl().then(fetchClip) : fetchClip(url)
      fetching.current = request
      // A hover failure stays silent. A subsequent click may start a fresh request.
      void request.catch(() => { if (fetching.current === request) fetching.current = null })
    }
    return fetching.current
  }

  async function forward() {
    if (busy.current) return
    busy.current = true
    const coachKey = wechatHintKey()
    const { signal } = job.current!
    setAsking(false)
    try {
      let file = cached.current
      if (!file) {
        setState('busy')
        setPercent(Math.round(fetchPercent * fetchFraction.current))
        const blob = await source()
        signal.throwIfAborted()
        setPercent(fetchPercent)
        const output = await deps.compose(blob, video, signal, fraction => {
          if (!signal.aborted) setPercent(fetchPercent + Math.round((100 - fetchPercent) * fraction))
        })
        signal.throwIfAborted()
        const name = renewChatUrl ? chatFileName(student, video.created_at, 'video/mp4') : fileName(video, student)
        file = new File([output], name, { type: 'video/mp4' })
        cached.current = file
        fetching.current = null
      }
      // No await between a cached-file click, checking activation, and opening the panel.
      setState('delivering')
      const windows = deps.isWindows()
      let shared = false
      let showHint = false
      try {
        if (!windows && deps.isActive() && navigator.canShare?.({ files: [file] })) {
          const mac = deps.isMac()
          showHint = mac && !!button.current && coachKey === wechatHintKey() && recordWechatHint(coachKey, 'show')
          // Commit the hint before the native panel takes focus, including on cached-file clicks.
          if (showHint) flushSync(() => setToast({ coachKey, phase: 'panel' }))
          await deps.share(file)
          shared = true
          if (mac) recordWechatHint(coachKey, 'close')
        }
      } catch (error) {
        if (typeof error === 'object' && error && 'name' in error && error.name === 'AbortError') shared = true
      }
      if (signal.aborted) return
      if (!shared) {
        setToast(null)
        deps.download(file)
        setToast(windows ? 'windowsDownloaded' : 'downloaded')
      } else if (showHint) {
        setToast(current => current && typeof current === 'object' && current.phase === 'panel'
          ? { ...current, phase: 'linger' } : current)
      }
      setState('idle')
    } catch {
      if (!signal.aborted) {
        fetching.current = null
        setState('failed')
      }
    } finally {
      busy.current = false
    }
  }

  const dismiss = useCallback(() => {
    setAsking(false)
    button.current?.focus()
  }, [])
  if (!url || !supported || hidden) return null
  const prefetch = () => { if (!cached.current && !busy.current) void source() }
  const dialogHost = document.fullscreenElement ?? button.current?.closest('.history-player')
  const downloaded = toast === 'downloaded'
  const hint = toast && typeof toast === 'object' && toast.coachKey === wechatHintKey() ? toast : null
  return <>
    <div className="forward-controls">
      <a className="forward-help" href={import.meta.env.BASE_URL + 'help/forward-wechat.html'}
        target="_blank" rel="noopener" aria-label={S.video.forwardHelp}>?</a>
      <button ref={button} type="button" className={'forward-button ' + state}
        aria-label={state === 'busy' ? S.video.forwardProgress(percent) : undefined}
        aria-live="polite" disabled={state === 'busy' || state === 'delivering'}
        onMouseEnter={prefetch} onClick={() => {
          if (toast) flushSync(() => setToast(null))
          if (hasConsent()) void forward()
          else { prefetch(); setAsking(true) }
        }}>
        {state === 'busy' ? <TransferProgress percent={percent} /> : <>
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 2.5h4.5V7m0-4.5-6 6M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" />
          </svg>{state === 'failed' ? S.common.retry : S.video.forward}</>}
      </button>
    </div>
    {hint?.phase === 'find' && <div className="forward-toast" role="status">{S.video.forwardWechatFind}</div>}
    {hint && hint.phase !== 'find' && <div className="forward-toast wechat-hint" role="status">
      {S.video.forwardWechatHint}<button type="button" onClick={() => {
        recordWechatHint(hint.coachKey, 'close')
        setToast({ ...hint, phase: 'find' })
        deps.openShareSettings()
      }}>{S.video.forwardWechatTurnOn}</button>
    </div>}
    {toast === 'windowsDownloaded' && <button type="button" className="forward-toast ok" onClick={() => setToast(null)}>
      <i aria-hidden="true">✓</i>{S.video.forwardDownloadedWindows}
    </button>}
    {(downloaded || state === 'failed') && <div className={'forward-toast ' + (downloaded ? 'ok' : 'bad')} role="status">
      <i aria-hidden="true">{downloaded ? '✓' : '!'}</i>{downloaded ? S.video.forwardDownloaded : S.video.forwardFailed}
    </div>}
    {asking && dialogHost && createPortal(<ConsentDialog onCancel={dismiss} onConfirm={() => {
      rememberConsent()
      void forward()
    }} />, dialogHost)}
  </>
}
