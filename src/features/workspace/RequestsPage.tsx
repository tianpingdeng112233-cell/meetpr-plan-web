import { useVip, acceptGate } from '../vip/context'
import { showVipGate } from '../../api/vipGate'
import { ApiException } from '../../api/client'
import { addServiceMonths, localDate } from './serviceTerm'
import { previouslyEnded } from './studentRailModel'
import { useEffect, useRef, useState } from 'react'
import { acceptBindRequest, rejectBindRequest } from '../../api/coach'
import type { CoachBindRequest } from '../../api/types'
import { kg, profileLine, shortDate, techniqueStyleLine } from './WorkspaceCommon'
import { resolveLocale, S } from '../../i18n/strings'

export const REQUEST_POLL_INTERVAL_MS = 60_000

interface Props {
  requests: CoachBindRequest[]
  onRequestsChanged: (rows: CoachBindRequest[]) => void
  onAccepted: (request: CoachBindRequest) => void | Promise<void>
}

function requestTime(value: string): string {
  const parts = new Intl.DateTimeFormat(resolveLocale() !== 'en' ? 'zh-CN' : 'en-US', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(value))
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '—'
  return resolveLocale() !== 'en'
    ? `${part('month')}-${part('day')} ${part('hour')}:${part('minute')}`
    : `${part('month')} ${part('day')}, ${part('hour')}:${part('minute')}`
}

function requestSummary(request: CoachBindRequest, compact = false): string {
  const profile = request.onboarding
  const training = profile.training_years == null ? S.workspace.requests.experienceMissing : S.workspace.trainingYears(profile.training_years)
  const squat = kg(profile.squat_1rm_kg), bench = kg(profile.bench_1rm_kg), deadlift = kg(profile.deadlift_1rm_kg)
  return compact ? `S ${squat} / B ${bench} / D ${deadlift} · ${training}`
    : S.workspace.requests.selfReportSummary(squat, bench, deadlift, training)
}

type Decision = 'accept' | 'reject'
type Term = 'one' | 'three' | 'custom' | 'skip'

function RequestDecision({ request, decision, onClose, onConfirm }: {
  request: CoachBindRequest; decision: Decision; onClose: () => void
  onConfirm: (date?: string) => Promise<void>
}) {
  const { enforced } = useVip()
  const dialog = useRef<HTMLDialogElement>(null)
  const [term, setTerm] = useState<Term>('skip')
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal?.() }, [])
  const copy = S.workspace.requests
  const accepting = decision === 'accept'
  const title = accepting ? copy.acceptTitle : copy.rejectConfirm(request.display_name)
  const until = term === 'custom' ? custom : term === 'skip' ? '' : addServiceMonths(localDate(), term === 'one' ? 1 : 3)
  const date = until ? new Date(until + 'T12:00:00') : null
  const submit = async () => {
    if (busy || (term === 'custom' && !until)) return
    setBusy(true)
    setError('')
    try { await onConfirm(until || undefined) }
    catch (cause) {
      if (cause instanceof ApiException && cause.code === 'ENTITLEMENT_REQUIRED') {
        if (enforced) { onClose(); return }
        setError(S.editor.saveFailureReasons.rejected)
      } else {
        setError(cause instanceof Error ? cause.message : S.common.retry)
      }
      setBusy(false)
    }
  }
  return <dialog ref={dialog} role="dialog" aria-label={title} aria-modal="true" className={`request-dialog ${decision}`}
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }} onKeyDown={event => event.stopPropagation()}>
    <header><h2>{title}</h2><button type="button" aria-label={S.common.close} disabled={busy} onClick={onClose}>×</button></header>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      {accepting && <>
        <div className="request-dialog-student"><span className="request-avatar">{request.display_name.slice(0, 1)}</span>
          <span><b>{request.display_name}</b><small>{requestSummary(request, true)}</small></span></div>
        <fieldset disabled={busy}><legend>{copy.term}</legend><div className="request-term-options">
          {(['one', 'three', 'custom', 'skip'] as const).map((option, i) => <button key={option} type="button"
            aria-pressed={term === option} onClick={() => setTerm(option)}>{copy.months[i]}</button>)}
        </div></fieldset>
        {term !== 'skip' && <label className="request-until">{S.workspace.serviceTerm.label}
          {term === 'custom' ? <input type="date" required value={custom} disabled={busy} onChange={e => setCustom(e.target.value)} />
            : date && <b>{resolveLocale() === 'en' ? date.toLocaleDateString('en-US', { dateStyle: 'long' })
              : `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`}</b>}
        </label>}
      </>}
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" onClick={onClose} disabled={busy}>{S.common.cancel}</button>
        <button type="submit" disabled={busy || (term === 'custom' && !until)}>{busy ? copy.processing : copy[decision]}</button></footer>
    </form>
  </dialog>
}

export function RequestsPanel({ requests, onRequestsChanged, onAccepted }: Props) {
  const vip = useVip()
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [choice, setChoice] = useState<{ id: string; decision: Decision } | null>(null)
  const request = requests.find(row => row.id === choice?.id)
  const latest = useRef(requests)
  latest.current = requests
  const confirm = async (date?: string) => {
    if (!request || !choice) return
    if (choice.decision === 'accept') await acceptBindRequest(request.id, date, request.display_name)
    else await rejectBindRequest(request.id)
    onRequestsChanged(latest.current.filter(row => row.id !== request.id))
    setChoice(null)
    if (choice.decision === 'accept') await onAccepted(request)
  }

  const toggle = (id: string) => {
    setOpen((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <section className="requests-page overview-requests">
      <header className="requests-head">
        <h1>{S.workspace.nav.requests}</h1>
        {requests.length > 0 && <span className="requests-count">{S.workspace.requests.requestCount(requests.length)}</span>}
        <span className="requests-refresh">
          <i aria-hidden="true" />
          {S.workspace.overview.refresh}
        </span>
      </header>

      <div className="request-list">
        {requests.length === 0 && (
          <div className="requests-empty">
            <span>{S.workspace.overview.requestsEmpty}</span>
          </div>
        )}
        {requests.map((request) => {
          const endedDate = previouslyEnded(request)
          const profile = request.onboarding
          const expanded = open.has(request.id)
          return (
            <section className={`request-card${expanded ? ' expanded' : ''}`} key={request.id}>
              <div
                className="request-row"
                role="button"
                tabIndex={0}
                aria-expanded={expanded}
                onClick={() => toggle(request.id)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  event.preventDefault()
                  toggle(request.id)
                }}
              >
                <span className="request-avatar">{request.display_name.slice(0, 1)}</span>
                <span className="request-who">
                  <b>{request.display_name}{endedDate && <span className="returning-student">{S.workspace.studentRail.returningStudent(endedDate)}</span>}</b>
                  <small>{request.masked_phone || S.workspace.requests.phoneMissing} · {requestTime(request.submitted_at)}</small>
                  <span>{requestSummary(request)}</span>
                </span>
              </div>
              {expanded && (
                <div className="request-detail">
                  <h3>{S.workspace.requests.onboarding}</h3>
                  <div>
                    <span><small>{S.workspace.requests.basics}</small><b>{profileLine(profile)}</b></span>
                    <span><small>{S.workspace.requests.experience}</small><b>{profile.training_years != null ? S.workspace.requests.yearsAndDays(profile.training_years, profile.training_days?.length ?? '—') : S.common.notProvided}</b></span>
                    <span><small>{S.workspace.requests.selfReported1rm}</small><b>S {kg(profile.squat_1rm_kg)} / B {kg(profile.bench_1rm_kg)} / D {kg(profile.deadlift_1rm_kg)}</b></span>
                    <span><small>{S.workspace.requests.techniqueStyle}</small><b>{techniqueStyleLine(profile)}</b></span>
                    <span><small>{S.workspace.requests.injuries}</small><b>{profile.injury_notes || profile.injury_areas?.join('、') || S.common.noInjury}</b></span>
                    <span><small>{S.workspace.requests.competition}</small><b>{profile.is_competing ? `${shortDate(profile.competition_date)} · ${profile.target_weight_class || S.workspace.requests.levelMissing}` : S.workspace.requests.notCompeting}</b></span>
                  </div>
                  {profile.note_to_coach && <blockquote>“{profile.note_to_coach}”</blockquote>}
                </div>
              )}
              <div className="request-actions request-decision-buttons">
                <button type="button" className="request-reject" onClick={() => setChoice({ id: request.id, decision: 'reject' })}>{S.workspace.requests.reject}</button>
                <button type="button" className="accept" onClick={() => {
                  const gate = vip.enforced && acceptGate(vip.state, request.display_name)
                  if (gate) showVipGate(gate)
                  else setChoice({ id: request.id, decision: 'accept' })
                }}>{S.workspace.requests.accept}</button>
              </div>
            </section>
          )
        })}
      </div>
      {choice && request && <RequestDecision key={choice.id} decision={choice.decision} request={request}
        onClose={() => setChoice(null)} onConfirm={confirm} />}
    </section>
  )
}
