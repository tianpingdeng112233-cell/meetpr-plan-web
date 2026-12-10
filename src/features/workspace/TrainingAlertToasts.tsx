import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmt, S } from '../../i18n/strings'
import { dowLabel, isoDate, mdLabel } from '../plan-editor/mapping'
import { visibleTrainingAlerts, type SetAlertCard, type TrainingAlertCard } from './trainingAlertsModel'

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

export function TrainingAlertToasts({ cards, dismissed, studentName, exerciseName, onDismiss, ...actions }: AlertProps & {
  dismissed: ReadonlySet<string>
  studentName: (id: string) => string
  onDismiss: (card: TrainingAlertCard) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const visible = visibleTrainingAlerts(cards, dismissed, expanded)
  const surface = useAlertSurface(visible.cards.length > 0)
  const stack = useRef<HTMLElement>(null)
  const inTopLayer = surface !== document.body && visible.cards.length > 0
  useLayoutEffect(() => {
    if (inTopLayer && stack.current?.isConnected) stack.current.showPopover?.()
  }, [surface, inTopLayer])
  if (!visible.cards.length) return null
  return createPortal(<aside ref={stack} {...(inTopLayer ? { popover: 'manual' } : {})} className="training-alert-stack" aria-label={S.workspace.trainingAlerts.label}>
    {visible.cards.map(card => {
      const name = studentName(card.studentId)
      return <article className="training-alert-card" data-kind={card.kind} key={card.studentId + ':' + card.kind}>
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
    })}
    {visible.remaining > 0 && <button type="button" className="training-alert-more" onClick={() => setExpanded(true)}>{S.workspace.trainingAlerts.more(visible.remaining)}</button>}
  </aside>, surface)
}
