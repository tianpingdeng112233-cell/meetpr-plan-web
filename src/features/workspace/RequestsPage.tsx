import { wallDate } from '../../i18n/strings-wall'
import { useVip, acceptGate } from '../vip/context'
import { showVipGate } from '../../api/vipGate'
import { ApiException } from '../../api/client'
import { localDate } from './serviceTerm'

import { useEffect, useRef, useState } from 'react'
import { acceptBindRequest, rejectBindRequest } from '../../api/coach'
import type { CoachBindRequest } from '../../api/types'
import { kg, profileLine, techniqueStyleLine } from './WorkspaceCommon'
import { resolveLocale, S } from '../../i18n/strings'

export const REQUEST_POLL_INTERVAL_MS = 60_000

import { requestAge } from './overviewWallModel'

interface Props {
  locate?: (id:string)=>void
  visibleRequests?: CoachBindRequest[]
  cards?: boolean
  requests: CoachBindRequest[]
  onRequestsChanged: (rows: CoachBindRequest[]) => void
  onAccepted: (request: CoachBindRequest) => void | Promise<void>
}

function requestTime(value: string): string {
  const date = new Date(value)
  return (
    wallDate(localDate(date)) +
    ' ' +
    date.toLocaleTimeString(resolveLocale(), { hour: '2-digit', minute: '2-digit', hour12: false })
  )
}

function requestSummary(request: CoachBindRequest): string {
  const profile = request.onboarding
  const training =
    profile.training_years == null
      ? S.workspace.requests.experienceMissing
      : S.workspace.trainingYears(profile.training_years)
  const squat = kg(profile.squat_1rm_kg),
    bench = kg(profile.bench_1rm_kg),
    deadlift = kg(profile.deadlift_1rm_kg)
  return S.workspace.requests.selfReportSummary(squat, bench, deadlift, training)
}

function RequestDecision({
  request,
  onClose,
  onConfirm,
}: {
  request: CoachBindRequest
  onClose: () => void
  onConfirm: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    dialog.current?.showModal?.()
  }, [])
  const copy = S.workspace.requests
  const title = copy.rejectConfirm(request.display_name)
  const submit = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await onConfirm()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : S.common.retry)
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-label={title}
      aria-modal="true"
      className="request-dialog reject"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" aria-label={S.common.close} disabled={busy} onClick={onClose}>
          ×
        </button>
      </header>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={onClose} disabled={busy}>
            {S.common.cancel}
          </button>
          <button type="submit" disabled={busy}>
            {busy ? copy.processing : copy.reject}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

export function RequestsPanel({ locate, cards, requests, visibleRequests = requests, onRequestsChanged, onAccepted }: Props) {
  const vip = useVip()
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [choice, setChoice] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const request = requests.find((r) => r.id === choice)
  const latest = useRef(requests)
  latest.current = requests
  const remove = (id: string) => onRequestsChanged(latest.current.filter((row) => row.id !== id))
  const confirm = async () => {
    if (!request) return
    await rejectBindRequest(request.id)
    remove(request.id)
    setChoice(null)
  }
  const accept = async (row: CoachBindRequest) => {
    if (busyId) return
    const gate = vip.enforced && acceptGate(vip.state, row.display_name)
    if (gate) {
      showVipGate(gate)
      return
    }
    setBusyId(row.id)
    setError('')
    try {
      await acceptBindRequest(row.id, undefined, row.display_name)
      remove(row.id)
      await onAccepted(row)
    } catch (cause) {
      if (cause instanceof ApiException && cause.code === 'ENTITLEMENT_REQUIRED') {
        if (!vip.enforced) setError(S.editor.saveFailureReasons.rejected)
      } else setError(cause instanceof Error ? cause.message : S.common.retry)
    } finally {
      setBusyId(null)
    }
  }

  const toggle = (id: string) => {
    setOpen((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (cards)
    return (
      <>
        {visibleRequests.map((request) => (
          <article key={request.id} className="trow reqcard">
            <span className="av">{request.display_name[0]}</span>
            <button className="tn" onClick={()=>locate?.(request.student_id)}>{request.display_name}</button>
            <small>{requestAge(request.submitted_at,localDate())}</small>
            <div className="reqact">
              <button className="btn" onClick={() => setChoice(request.id)}>
                {S.workspace.requests.reject}
              </button>
              <button className="btn p" disabled={!!busyId} onClick={() => void accept(request)}>
                {S.workspace.requests.accept}
              </button>
            </div>
          </article>
        ))}
        {error && <p role="alert">{error}</p>}
        {choice && request && (
          <RequestDecision request={request} onClose={() => setChoice(null)} onConfirm={confirm} />
        )}
      </>
    )
  return (
    <section className="requests-page overview-requests">
      <header className="requests-head">
        <h1>{S.workspace.nav.requests}</h1>
        {requests.length > 0 && (
          <span className="requests-count">{S.workspace.requests.requestCount(requests.length)}</span>
        )}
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
          const endedDate = request.previously_ended_at ? wallDate(request.previously_ended_at, true) : null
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
                  <b>
                    {request.display_name}
                    {endedDate && (
                      <span className="returning-student">{S.workspace.studentRail.returningStudent(endedDate)}</span>
                    )}
                  </b>
                  <small>
                    {request.masked_phone || S.workspace.requests.phoneMissing} · {requestTime(request.submitted_at)}
                  </small>
                  <span>{requestSummary(request)}</span>
                </span>
              </div>
              {expanded && (
                <div className="request-detail">
                  <h3>{S.workspace.requests.onboarding}</h3>
                  <div>
                    <span>
                      <small>{S.workspace.requests.basics}</small>
                      <b>{profileLine(profile)}</b>
                    </span>
                    <span>
                      <small>{S.workspace.requests.experience}</small>
                      <b>
                        {profile.training_years != null
                          ? S.workspace.requests.yearsAndDays(
                              profile.training_years,
                              profile.training_days?.length ?? '—',
                            )
                          : S.common.notProvided}
                      </b>
                    </span>
                    <span>
                      <small>{S.workspace.requests.selfReported1rm}</small>
                      <b>
                        S {kg(profile.squat_1rm_kg)} / B {kg(profile.bench_1rm_kg)} / D {kg(profile.deadlift_1rm_kg)}
                      </b>
                    </span>
                    <span>
                      <small>{S.workspace.requests.techniqueStyle}</small>
                      <b>{techniqueStyleLine(profile)}</b>
                    </span>
                    <span>
                      <small>{S.workspace.requests.injuries}</small>
                      <b>{profile.injury_notes || profile.injury_areas?.join('、') || S.common.noInjury}</b>
                    </span>
                    <span>
                      <small>{S.workspace.requests.competition}</small>
                      <b>
                        {profile.is_competing
                          ? `${profile.competition_date ? wallDate(profile.competition_date, true) : '—'} · ${profile.target_weight_class || S.workspace.requests.levelMissing}`
                          : S.workspace.requests.notCompeting}
                      </b>
                    </span>
                  </div>
                  {profile.note_to_coach && <blockquote>“{profile.note_to_coach}”</blockquote>}
                </div>
              )}
              <div className="request-actions request-decision-buttons">
                <button type="button" className="request-reject" onClick={() => setChoice(request.id)}>
                  {S.workspace.requests.reject}
                </button>
                <button type="button" className="accept" disabled={!!busyId} onClick={() => void accept(request)}>
                  {S.workspace.requests.accept}
                </button>
              </div>
            </section>
          )
        })}
      </div>
      {error && <p role="alert">{error}</p>}
      {choice && request && (
        <RequestDecision key={choice} request={request} onClose={() => setChoice(null)} onConfirm={confirm} />
      )}
    </section>
  )
}
