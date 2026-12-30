import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmt, S } from '../../i18n/strings'
import { dowLabel, isoDate, mdLabel } from '../plan-editor/mapping'
import { useVipReminder } from '../vip/context'
import type { SkipCard, SetAlertCard, TrainingAlertCard } from './trainingAlertsModel'

type EndingCard = Extract<TrainingAlertCard, { kind: 'plan_ending' }>
interface AlertProps {
  cards: TrainingAlertCard[]
  exerciseName: (id: string) => string
  onSkip?: (request: SkipCard['request']) => void
  onView: (card: SetAlertCard) => void
  onPlanNext: (card: EndingCard) => void
}

function Details({ card, exerciseName }: Pick<AlertProps, 'exerciseName'> & { card: TrainingAlertCard }) {
  const copy = S.workspace.trainingAlerts
  if (card.kind === 'plan_ending') return <div>{copy.endingDetail(mdLabel(fmt.parseDate(card.endDate)))}</div>
  if (card.kind === 'skip') {
    const request = card.request
    const date = fmt.parseDate(request.date)
    const first = request.first_exercise_id && request.exercise_count ? exerciseName(request.first_exercise_id) : ''
    return <>
      <div>W{request.week_number} D{request.day_number} · {dowLabel(date)} {mdLabel(date)}
        {first && ' · ' + first + (request.exercise_count > 1 ? copy.exercises(request.exercise_count) : '')}</div>
      <div className="skip-reason">{request.reason}</div>
    </>
  }
  return <>{card.items.slice(0, 2).map((item, i) => {
    const result = item.type === 'incomplete' ? copy.failedDetail : copy.rpeDetail(item.actual_rpe, item.target_rpe)
    const line = [dowLabel(fmt.parseDate(item.date)), exerciseName(item.exercise_id), S.workspace.overview.setNumber(item.set_index + 1), result].join(' ')
    return <div key={`${item.plan_exercise_id}:${item.set_index}:${i}`} className="training-alert-line">
      <span title={line}>{line}</span>
      {i === 1 && card.items.length > 2 && <small>{copy.moreSets(card.items.length)}</small>}
    </div>
  })}</>
}

function AlertAction({ card, banner, onView, onPlanNext, onSkip }: Pick<AlertProps, 'onSkip' | 'onView' | 'onPlanNext'> & { card: TrainingAlertCard; banner?: boolean }) {
  const copy = S.workspace.trainingAlerts
  if (card.kind === 'skip') return <button type="button" className="training-alert-action" onClick={() => onSkip?.(card.request)}>{copy.viewDay}</button>
  return card.kind === 'plan_ending'
    ? <button type="button" className="training-alert-action" onClick={() => onPlanNext(card)}>{copy.planNext}</button>
    : <button type="button" className="training-alert-action" onClick={() => onView(card)}>{banner ? copy.locate : copy.view}</button>
}

export function TrainingAlertBanners({ cards, exerciseName, ...actions }: AlertProps) {
  if (!cards.length) return null
  return <section className="training-alert-banners" aria-label={S.workspace.trainingAlerts.label}>
    {cards.map(card => <div key={card.kind} className="training-alert-banner" data-kind={card.kind}>
      <strong>{card.title}</strong>
      <div className="training-alert-details"><Details {...{ card, exerciseName }} /></div>
      <AlertAction card={card} banner {...actions} />
    </div>)}
  </section>
}

// A native modal makes everything outside its subtree inert, even at a higher
// z-index. Fullscreen players similarly own their own presentation surface.
function useAlertSurface() {
  const [surface, setSurface] = useState<Element>(document.body)
  useLayoutEffect(() => {
    let current: Element
    const update = () => {
      current = document.activeElement?.closest('dialog[open]') ?? [...document.querySelectorAll('dialog[open]')].at(-1)
        ?? document.fullscreenElement ?? document.body
      setSurface(current)
    }
    update()
    const observer = new MutationObserver(records => {
      if (!current.isConnected || records.some(record => record.type === 'attributes')) update()
    })
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] })
    document.addEventListener('fullscreenchange', update)
    return () => { observer.disconnect(); document.removeEventListener('fullscreenchange', update) }
  }, [])
  return surface
}

function timeLabel(at: string) {
  const date = fmt.parseDate(at)
  if (at.length <= 10 || isoDate(date) !== isoDate(new Date())) return mdLabel(date)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

interface CardProps extends AlertProps {
  studentName: (id: string) => string
  onDismiss: (card: TrainingAlertCard) => void
}

function AlertCard({ card, studentName, exerciseName, onDismiss, ...actions }: Omit<CardProps, 'cards'> & { card: TrainingAlertCard }) {
  const name = studentName(card.studentId)
  return <article className="training-alert-card" data-kind={card.kind}>
    <span className="training-alert-avatar" aria-hidden="true">{Array.from(name.trim())[0]?.toUpperCase()}</span>
    <div className="training-alert-body">
      <div className="training-alert-heading">
        <strong title={name}>{name}</strong><span>{card.title}</span><time dateTime={card.at}>{timeLabel(card.at)}</time>
        <button type="button" className="training-alert-close" aria-label={`${S.common.close} · ${name} · ${card.title}`} onClick={() => onDismiss(card)}>×</button>
      </div>
      <div className="training-alert-details"><Details {...{ card, exerciseName }} /></div>
      <AlertAction card={card} {...actions} />
    </div>
  </article>
}

interface StackProps extends CardProps {
  pinned: boolean
  onCollapse: () => void
  onClear: () => void
}

function AlertStack({ cards, vip, pinned, onCollapse, onClear, ...props }: StackProps & { vip: ReturnType<typeof useVipReminder>['reminder'] }) {
  const [hovered, setHovered] = useState(false)
  const surface = useAlertSurface()
  const stack = useRef<HTMLElement>(null)
  const inTopLayer = surface !== document.body
  useLayoutEffect(() => {
    if (inTopLayer && stack.current?.isConnected) stack.current.showPopover?.()
  }, [surface, inTopLayer])
  const count = cards.length + (vip ? 1 : 0)
  const batch = cards.map(card => card.alertKey).join('|')
  useEffect(() => {
    if (pinned || hovered) return
    let animation: Animation | undefined
    const timer = window.setTimeout(() => {
      const el = stack.current
      if (!el?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return onCollapse()
      animation = el.animate([{ transform: 'translate(12px, -24px) scale(.92)', opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' })
      animation.onfinish = onCollapse
    }, 5000)
    return () => { window.clearTimeout(timer); animation?.cancel() }
  }, [batch, vip?.key, pinned, hovered, onCollapse])

  useLayoutEffect(() => {
    if (stack.current) stack.current.scrollTop = 0
  }, [vip?.key, cards[0]?.alertKey, pinned])
  useEffect(() => {
    if (!pinned) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      onCollapse()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [pinned, onCollapse])

  const copy = S.workspace.trainingAlerts
  return createPortal(<aside ref={stack} {...(inTopLayer ? { popover: 'manual' } : {})}
    className="training-alert-stack" aria-label={copy.label}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
    {pinned && count > 1 && <div className="training-alert-tools">
      <button type="button" onClick={() => {
        vip?.dismiss()
        onClear()
        if (cards.some(card => card.kind === 'skip')) onCollapse()
      }}>{copy.clear}</button>
    </div>}
    {!count && <div className="training-alert-empty">{copy.empty}</div>}
    {vip && <article className="training-alert-card" data-kind="vip">
      <div className="training-alert-body">
        <div className="training-alert-heading">
          <strong>{vip.title}</strong>
          <button type="button" className="training-alert-close" aria-label={`${S.common.close} · ${vip.title}`} onClick={vip.dismiss}>×</button>
        </div>
        <div className="training-alert-details">{vip.detail}</div>
        <button type="button" className="training-alert-action" onClick={() => { if (pinned) onCollapse(); vip.open() }}>{vip.action}</button>
      </div>
    </article>}
    {cards.map(card => <AlertCard key={card.alertKey} card={card} {...props} />)}
  </aside>, surface)
}

export function TrainingAlertToasts({ coachId, cards, batch, onCollapse, onView, onPlanNext, onDismiss, onClear, onSkip, ...props }: Omit<StackProps, 'pinned'> & { coachId: string; batch: string[] }) {
  const { reminder, collapse: collapseVip } = useVipReminder(coachId)
  const [pinned, setPinned] = useState(false)
  const close = useCallback(() => { setPinned(false); collapseVip(); onCollapse() }, [collapseVip, onCollapse])
  const copy = S.workspace.trainingAlerts
  const count = cards.length + (reminder ? 1 : 0)
  const vip = pinned || reminder?.automatic ? reminder : null
  // Arrival order can differ from training dates. Keep older, already shown
  // cards below the active batch while the bell is open.
  const remaining = new Map(cards.map(card => [card.alertKey, card]))
  const listed: TrainingAlertCard[] = []
  for (const key of batch) {
    const card = remaining.get(key)
    if (card) listed.push(card)
    remaining.delete(key)
  }
  if (pinned) listed.push(...remaining.values())

  return <div className="training-alert-entry">
    <button type="button" className="training-alert-bell" aria-label={`${copy.label} (${count})`} aria-expanded={pinned}
      onClick={() => pinned ? close() : setPinned(true)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
      </svg>
      {count > 0 && <span className="training-alert-count" data-single={count < 10}>{count > 99 ? '99+' : count}</span>}
    </button>
    {(pinned || vip || listed.length > 0) && <AlertStack {...props} vip={vip} cards={listed} pinned={pinned} onCollapse={close}
      onDismiss={card => {
        if (card.kind === 'skip' && pinned) close()
        else onDismiss(card)
      }}
      onClear={onClear}
      onSkip={request => { close(); onSkip?.(request) }}
      onView={card => { if (pinned) close(); onView(card) }}
      onPlanNext={card => { if (pinned) close(); onPlanNext(card) }} />}
  </div>
}
