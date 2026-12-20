import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmt, S } from '../../i18n/strings'
import { dowLabel, isoDate, mdLabel } from '../plan-editor/mapping'
import type { SetAlertCard, TrainingAlertCard } from './trainingAlertsModel'

type EndingCard = Extract<TrainingAlertCard, { kind: 'plan_ending' }>
interface AlertProps {
  cards: TrainingAlertCard[]
  exerciseName: (id: string) => string
  onView: (card: SetAlertCard) => void
  onPlanNext: (card: EndingCard) => void
}

function Details({ card, exerciseName }: Pick<AlertProps, 'exerciseName'> & { card: TrainingAlertCard }) {
  const copy = S.workspace.trainingAlerts
  if (card.kind === 'plan_ending') return <div>{copy.endingDetail(mdLabel(fmt.parseDate(card.endDate)))}</div>
  return <>{card.items.slice(0, 2).map((item, i) => {
    const result = item.type === 'incomplete' ? copy.failedDetail : copy.rpeDetail(item.actual_rpe, item.target_rpe)
    const line = [dowLabel(fmt.parseDate(item.date)), exerciseName(item.exercise_id), S.workspace.overview.setNumber(item.set_index + 1), result].join(' ')
    return <div key={`${item.plan_exercise_id}:${item.set_index}:${i}`} className="training-alert-line">
      <span title={line}>{line}</span>
      {i === 1 && card.items.length > 2 && <small>{copy.moreSets(card.items.length)}</small>}
    </div>
  })}</>
}

function AlertAction({ card, banner, onView, onPlanNext }: Pick<AlertProps, 'onView' | 'onPlanNext'> & { card: TrainingAlertCard; banner?: boolean }) {
  const copy = S.workspace.trainingAlerts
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
function useAlertSurface(enabled: boolean) {
  const [surface, setSurface] = useState<Element>(document.body)
  useLayoutEffect(() => {
    if (!enabled) return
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
  }, [enabled])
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

function useCloseOutside(open: boolean, ref: React.RefObject<HTMLElement>, close: () => void) {
  useEffect(() => {
    if (!open) return
    const click = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      // Consume Esc before the dialog or editor beneath the alerts.
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    document.addEventListener('click', click, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('click', click, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open, ref, close])
}

export function TrainingAlertToasts({ cards, onCollapse, ...props }: CardProps & { onCollapse: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const [hovered, setHovered] = useState(false)
  const surface = useAlertSurface(cards.length > 0)
  const stack = useRef<HTMLElement>(null)
  const inTopLayer = surface !== document.body && cards.length > 0
  useLayoutEffect(() => {
    if (inTopLayer && stack.current?.isConnected) stack.current.showPopover?.()
  }, [surface, inTopLayer])
  useCloseOutside(expanded, stack, onCollapse)
  const batch = cards.map(card => card.alertKey).join('|')
  useEffect(() => {
    if (!batch || expanded || hovered) return
    let animation: Animation | undefined
    const timer = window.setTimeout(() => {
      const el = stack.current
      if (!el?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return onCollapse()
      animation = el.animate([{ transform: 'translate(12px, -24px) scale(.92)', opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' })
      animation.onfinish = onCollapse
    }, 5000)
    return () => { window.clearTimeout(timer); animation?.cancel() }
  }, [batch, expanded, hovered, onCollapse])

  if (!cards.length) return null
  const pile = !expanded && cards.length > 1
  const copy = S.workspace.trainingAlerts
  return createPortal(<aside ref={stack} {...(inTopLayer ? { popover: 'manual' } : {})}
    className="training-alert-stack" aria-label={copy.label}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
    {pile ? <div className="training-alert-pile" onClick={event => {
      if (!(event.target as Element).closest('button')) setExpanded(true)
    }}>
      <button type="button" className="training-alert-expand" aria-label={copy.expand} onClick={() => setExpanded(true)} />
      <AlertCard card={cards[0]} {...props} />
    </div> : cards.map(card => <AlertCard key={card.alertKey} card={card} {...props} />)}
  </aside>, surface)
}

export function TrainingAlertBell({ cards, onClear, onOpen, onView, onPlanNext, ...props }: CardProps & {
  onClear: () => void
  onOpen: () => void
}) {
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  useCloseOutside(open, container, () => setOpen(false))
  const copy = S.workspace.trainingAlerts
  const count = cards.length
  const today = isoDate(new Date())
  const groups = [{ title: copy.today, items: [] as TrainingAlertCard[] }, { title: copy.earlier, items: [] as TrainingAlertCard[] }]
  if (open) {
    for (const card of cards) groups[isoDate(fmt.parseDate(card.at)) === today ? 0 : 1].items.push(card)
  }
  return <div className="training-alert-entry" ref={container}>
    <button type="button" className="training-alert-bell" aria-label={`${copy.label} (${count})`} aria-expanded={open}
      onClick={() => { if (!open) onOpen(); setOpen(!open) }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
      </svg>
      {count > 0 && <span className="training-alert-count" data-single={count < 10}>{count > 99 ? '99+' : count}</span>}
    </button>
    {open && <section className="training-alert-panel" aria-label={copy.label}>
      <header>{copy.label}<button type="button" disabled={!count} onClick={onClear}>{copy.clear}</button></header>
      <div className="training-alert-list">
        {!count && <p>{copy.empty}</p>}
        {groups.map(group => group.items.length > 0 && <div key={group.title}>
          <h4>{group.title}</h4>
          {group.items.map(card => <AlertCard key={card.alertKey} card={card} {...props}
            onView={item => { setOpen(false); onView(item) }}
            onPlanNext={item => { setOpen(false); onPlanNext(item) }} />)}
        </div>)}
      </div>
    </section>}
  </div>
}
