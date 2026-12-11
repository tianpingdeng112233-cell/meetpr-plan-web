import { meetMarkerWidth } from './wallLayout'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getRosterStats, type RosterMonth } from '../../api/coach'
import { resolveLocale } from '../../i18n/locale'
import { monthLabel, w, wallDate } from '../../i18n/strings-wall'
import { daysBetween } from './overviewWallModel'
import { addServiceMonths } from './serviceTerm'
export function WallStats({
  count,
  added,
  lost,
  due,
  today,
  meets,
  onEnded,
  onFilter,
  locate,
}: {
  count: number
  added: number
  lost: number
  due: number
  today: string
  meets: Map<string, { id: string; name: string }[]>
  onEnded: () => void
  onFilter: (k: string) => void
  locate: (id: string) => void
}) {
  const [sample, setSample] = useState<{
    months: RosterMonth[]
    count: number
    added: number
    lost: number
  } | null>(null)
  const months =
    sample?.months.map((month, i) =>
      i === sample.months.length - 1
        ? {
            ...month,
            active_at_end: month.active_at_end + count - sample.count,
            added: month.added + added - sample.added,
            ended: month.ended + lost - sample.lost,
          }
        : month,
    ) ?? []
  const [hover, setHover] = useState<number | null>(null)
  const axis = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(500)
  useEffect(() => {
    let alive = true
    void getRosterStats(6).then(
      (r) => {
        if (alive) setSample({ months: r.months ?? [], count, added, lost })
      },
      () => {
        if (alive) setSample(null)
      },
    )
    return () => {
      alive = false
    }
  }, [count, added, lost, today])
  useEffect(() => {
    if (!axis.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    observer.observe(axis.current)
    return () => observer.disconnect()
  }, [])
  const bars = useRef<HTMLDivElement>(null)
  const [chartWidth, setChartWidth] = useState(240)
  const hasMonths = months.length > 0
  useLayoutEffect(() => {
    const element = bars.current
    if (!element) return
    const measure = (width: number) => {
      if (width > 0) setChartWidth(width)
    }
    measure(element.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [hasMonths])
  const min = Math.min(...months.map((m) => m.active_at_end)) - 2,
    max = Math.max(...months.map((m) => m.active_at_end))
  const points = months.map((m, i) => ({
    x: (chartWidth * (i + 0.5)) / months.length,
    y: 16 + ((max - m.active_at_end) / (max - min)) * 80,
  }))
  const line = points.map((p) => p.x + ',' + p.y).join(' ')
  const last = months.at(-1),
    tip = hover === null ? undefined : months[hover]
  const end = addServiceMonths(today, 4),
    span = daysBetween(today, end),
    x = (d: string, trackWidth: number) => (daysBetween(today, d) / span) * (trackWidth - 14)
  const ticks = Array.from({ length: 5 }, (_, i) => addServiceMonths(today.slice(0, 7) + '-01', i)).filter(
    (d) => d >= today && d <= end,
  )
  const groups = [...meets].filter(([date]) => date >= today && date <= end).sort(([a], [b]) => a.localeCompare(b))
  // Pack labels into two lanes and reserve room for every later label in its lane.
  const rights = [0, 0]
  const markers = groups.map(([date, people]) => {
    const names = people.map((p) => p.name)
    const label =
      names.length > 2
        ? w('group', names.slice(0, 2).join(resolveLocale() === 'en' ? ', ' : '、'), names.length)
        : names.join(resolveLocale() === 'en' ? ', ' : '、')
    const dotSize = people.length > 1 ? 16 : 8
    const { dateWidth, preferred } = meetMarkerWidth(label, wallDate(date), dotSize)
    const size = Math.max(dateWidth, Math.min(width, preferred))
    const at = x(date, width)
    const ideal = Math.min(at, width - size)
    const lane = rights[0] <= ideal ? 0 : rights[1] <= ideal ? 1 : Number(rights[1] < rights[0])
    rights[lane] = Math.max(ideal, rights[lane]) + size + 3
    return { date, people, names, label, dateWidth, size, dotSize, lane, start: 0 }
  })
  const lanes = [0, 1].map((lane) => markers.filter((m) => m.lane === lane))
  // Shorten names first. Scroll within the timeline only when even the dates cannot fit.
  const trackWidth = Math.max(width, ...lanes.map((items) => items.reduce((sum, m) => sum + m.dateWidth + 3, -3)))
  for (const items of lanes) {
    const minimum = items.reduce((sum, m) => sum + m.dateWidth + 3, -3)
    const flexible = items.reduce((sum, m) => sum + m.size - m.dateWidth, 0)
    const ratio = flexible > 0 ? Math.min(1, (trackWidth - minimum) / flexible) : 0
    for (const m of items) m.size = m.dateWidth + (m.size - m.dateWidth) * ratio
    let previous = 0
    let remaining = items.reduce((sum, m) => sum + m.size + 3, -3)
    for (const m of items) {
      m.start = Math.max(previous, Math.min(x(m.date, trackWidth), trackWidth - remaining))
      previous = m.start + m.size + 3
      remaining -= m.size + 3
    }
  }
  return (
    <section className="stats">
      <div className="panel">
        <h3>
          {w('normal')} <span className="pill">{w('scale')}</span>
        </h3>
        <div className="scale">
          <div className="big">
            {count}
            <small>{w('people')}</small>
          </div>
          {!!months.length && (
            <div className="bars" ref={bars}>
              <svg viewBox={`0 0 ${chartWidth} 112`}>
                <polygon points={points[0].x + ',112 ' + line + ' ' + points.at(-1)!.x + ',112'} fill="#e9e8e5" />
                <polyline points={line} fill="none" stroke="#111827" />
                {points.map(({ x, y }, i) => (
                  <g key={i}>
                    <circle
                      cx={x}
                      cy={y}
                      r="3"
                      stroke="#111827"
                      fill={i === points.length - 1 ? '#111827' : 'white'}
                    />
                    <text
                      x={x}
                      y={y - 6}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight={i === points.length - 1 ? 700 : 400}
                    >
                      {months[i].active_at_end}
                    </text>
                  </g>
                ))}
              </svg>
              <div className="xl">
                {months.map((m) => (
                  <span key={m.month} className={m === last ? 'cur' : ''}>
                    {monthLabel(m.month)}
                  </span>
                ))}
              </div>
              <div className="hz" onMouseLeave={() => setHover(null)}>
                {months.map((m, i) => (
                  <div key={m.month} onMouseEnter={() => setHover(i)} />
                ))}
              </div>
              {tip && (
                <div
                  className="tip"
                  style={
                    hover! >= months.length - 2 ? { right: 0 } : { left: Math.max(0, (hover! - 1) * 12) + '%' }
                  }
                >
                  {monthLabel(tip.month)}
                  {tip === last ? w('current') : ''} · {w('normal')} {tip.active_at_end} {w('people')}
                  <br />
                  <span className="add">
                    {w('plus')} {tip.added}
                  </span>{' '}
                  ·{' '}
                  <span className="drop">
                    {w('minus')} {tip.ended}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="facts">
          <span>
            {w('added')} <b>{last?.added ?? added}</b>
          </span>
          <button onClick={onEnded}>
            {w('lost')} <b>{last?.ended ?? lost}</b>
          </button>
          <button onClick={() => onFilter('term')}>
            {w('within')} <b>{due}</b>
          </button>
        </div>
      </div>
      <div className="panel">
        <h3>
          {w('meetStatsTitle')} <span className="pill">{w('meets')}</span>
        </h3>
        <div className="timeline-scroll" ref={axis}>
          <div className="tl" style={{ minWidth: trackWidth }}>
            <div className="axis" />
            <div className="now" />
            {ticks.map((d) => (
              <span key={d} className="mon" style={{ left: Math.min(x(d, trackWidth), trackWidth - 32) }}>
                {monthLabel(d.slice(0, 7))}
              </span>
            ))}
            {!groups.length && <span className="none">{w('noMeets')}</span>}
            {markers.map(({ date, people, names, label, size, dotSize, lane, start }) => {
              const bottom = 38 + lane * 66
              return (
                <div key={date}>
                  <i className="stem" style={{ left: start + dotSize / 2, bottom: 16, height: bottom + 14 - 16 }} />
                  <button
                    className={'mt ' + (people.length > 1 ? 'multi' : '')}
                    style={{ left: start, bottom, width: size, transform: 'none', overflow: 'hidden' }}
                    title={names.join(resolveLocale() === 'en' ? ', ' : '、')}
                    onClick={() => (people.length === 1 ? locate(people[0].id) : onFilter(date))}
                  >
                    <span>
                      <i className="dot" aria-hidden="true">
                        {people.length > 1 ? people.length : null}
                      </i>
                      {label}
                    </span>
                    <small>{wallDate(date)}</small>
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}
