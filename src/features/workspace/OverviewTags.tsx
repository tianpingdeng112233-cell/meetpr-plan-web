import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { overviewTagLabel, splitOverviewTags, type OverviewTag } from './overviewBoard'

function TagText({ tag }: { tag: OverviewTag }) {
  return <>{overviewTagLabel(tag).split(/(\d+)/).map((part, i) => /^\d+$/.test(part) ? <b key={i}>{part}</b> : part)}</>
}

export function OverviewTags({ tags, onOpen }: { tags: readonly OverviewTag[]; onOpen: (tag: OverviewTag) => void }) {
  const { actions, first, overflow } = splitOverviewTags(tags)
  const overflowRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLSpanElement>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const closeTimer = useRef(0)
  const close = () => setPosition(null)
  const cancelClose = () => window.clearTimeout(closeTimer.current)
  const deferClose = () => { cancelClose(); closeTimer.current = window.setTimeout(close, 120) }
  const show = () => {
    cancelClose()
    const rect = overflowRef.current?.getBoundingClientRect()
    if (!rect) return
    const height = Math.min(overflow.length * 28 + 16, window.innerHeight - 16)
    setPosition({ top: Math.max(8, rect.bottom + height > window.innerHeight - 8 ? rect.top - height : rect.bottom), left: Math.max(8, Math.min(rect.left, window.innerWidth - 240)) })
  }
  useEffect(() => () => window.clearTimeout(closeTimer.current), [])
  useEffect(() => {
    if (!position) return
    const onScroll = (event: Event) => { if (!popoverRef.current?.contains(event.target as Node)) close() }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', close) }
  }, [position])
  const button = (tag: OverviewTag, tone: 'action' | 'yellow' | 'red') => <button key={tag.kind} type="button" className={`overview-tag ${tone}`} data-alert-kind={tag.kind}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
    onDoubleClick={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); close(); onOpen(tag) }}><TagText tag={tag} /></button>
  const stateButton = (tag: OverviewTag) => button(tag, (tag.kind === 'service_term' || tag.kind === 'plan_ending') && (tag.daysLeft ?? 0) > 0 ? 'yellow' : 'red')
  return <div className="overview-tags">
    {actions.map(tag => button(tag, 'action'))}
    {first && stateButton(first)}
    {!actions.length && !first && <span className="roster-missing">—</span>}
    {overflow.length > 0 && <span className="overview-overflow" onMouseEnter={show} onMouseLeave={deferClose} onDoubleClick={event => event.stopPropagation()}>
      <button ref={overflowRef} type="button" className="overview-more" aria-expanded={!!position} title={overflow.map(overviewTagLabel).join(' · ')}
        onKeyDown={event => { if (event.key === 'Tab' && !event.shiftKey && popoverRef.current) {
          event.preventDefault()
          popoverRef.current.querySelector('button')?.focus()
        } else if (event.key === 'Escape') { event.stopPropagation(); close() } else if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
        onFocus={show} onBlur={deferClose} onClick={event => { event.stopPropagation(); show() }}>+{overflow.length}</button>
      {position && createPortal(<span ref={popoverRef} className="overview-tag-popover" style={position}
        onMouseEnter={cancelClose} onMouseLeave={deferClose} onFocus={cancelClose} onBlur={deferClose}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); overflowRef.current?.focus(); close() } }}>
        {overflow.map(stateButton)}
      </span>, document.body)}
    </span>}
  </div>
}
