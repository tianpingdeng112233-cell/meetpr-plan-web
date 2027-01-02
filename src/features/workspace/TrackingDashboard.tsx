import { formatActualReps } from '../plan-editor/actualReps'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CoachStudent, ExerciseStatsOverview, LiftFamily, TrackingDaily } from '../../api/types'
import { fmt, S } from '../../i18n/strings'
import type { loadCoachInvitation } from '../onboarding/invitation'
import { OverviewInvite } from './OverviewInvite'
import { sampleTracking } from './sampleTracking'
import { localDate } from './serviceTerm'
import { trackingAggregate, type TrackingSummary } from './trackingAggregate'
import { DAY_MS, normalizeRange, readRange, saveRange, utcDate, type TrackingCardId, type TrackingRange } from './trackingRanges'
import { PageTop } from './WorkspaceCommon'

const FAMILIES: LiftFamily[] = ['squat', 'bench', 'deadlift']
const COLORS = { squat: '#276FBF', bench: '#18855B', deadlift: '#F5A623' }
const PLOT_L = 30
const PLOT_R = 290
const PLOT_T = 16
const PLOT_B = 84
const WIDTH = PLOT_R - PLOT_L
const HEIGHT = PLOT_B - PLOT_T
const decimal = (value: number) => fmt.decimal(value, 1)
const tonnes = (kg: number) => decimal(kg / 1000)
const light = (color: string, white: number) => `color-mix(in srgb, ${color}, white ${white}%)`

function dateLabel(value: string): string {
  const [year, month, day] = value.split('-').map(Number)
  return fmt.monthDay(new Date(year, month - 1, day), () => `${month}/${day}`)
}

function ChartEmpty() {
  return <div className="tracking-chart-empty">{S.stats.tracking.noData}</div>
}

function YAxis({ min, max, format }: { min: number; max: number; format: (value: number) => string }) {
  return <>{[0, .5, 1].map(t => {
    const y = PLOT_B - t * HEIGHT
    return <g key={t}>
      <line className="tracking-grid-line" x1={PLOT_L} y1={y} x2={PLOT_R} y2={y} />
      <text className="tick" x={PLOT_L - 4} y={y + 3} textAnchor="end">{format(min + t * (max - min))}</text>
    </g>
  })}</>
}

const slotX = (slot: number, length: number) => PLOT_L + WIDTH * (slot + .5) / length

function WeekAxis({ labels }: { labels: string[] }) {
  const dense = labels.length > 7
  const indices = dense ? [0, Math.floor((labels.length - 1) / 2), labels.length - 1] : labels.map((_, i) => i)
  return <>{indices.map((slot, i) =>
    <text key={slot} className="tick" x={slotX(slot, labels.length)} y={PLOT_B + 16}
      textAnchor={dense ? (['start', 'middle', 'end'] as const)[i] : 'middle'}>{labels[slot]}</text>)}</>
}

function DateAxis({ start, end }: TrackingRange) {
  const days = (Date.parse(end) - Date.parse(start)) / DAY_MS
  const mid = utcDate(Date.parse(start) + Math.round(days / 2) * DAY_MS)
  return <g className="tick">
    {days > 0 && <text x={PLOT_L} y={PLOT_B + 16}>{dateLabel(start)}</text>}
    {days !== 1 && <text x={(PLOT_L + PLOT_R) / 2} y={PLOT_B + 16} textAnchor="middle">{dateLabel(mid)}</text>}
    {days > 0 && <text x={PLOT_R} y={PLOT_B + 16} textAnchor="end">{dateLabel(end)}</text>}
  </g>
}

interface ChartDatum {
  value: number
  slot: number
  backfilled: boolean
  display: string
  tip: string
  x: number
}

function showValue(index: number, length: number) {
  return (length - 1 - index) % Math.ceil(length / 8) === 0
}

function LineChart({ points, color, label, axis, tick }: {
  points: ChartDatum[]
  color: string
  label: string
  axis: React.ReactNode
  tick: (value: number) => string
}) {
  if (!points.length) return <ChartEmpty />
  const values = points.map(p => p.value)
  const high = Math.max(...values)
  const low = Math.min(...values)
  const pad = (high - low) * .12 || 1
  const min = low - pad
  const max = high + pad
  const ys = values.map(v => PLOT_B - (v - min) / (max - min) * HEIGHT)
  const coords = points.map((p, i) => `${p.x},${ys[i]}`)
  return <svg className="tracking-chart tracking-line-chart" viewBox="0 0 300 116" role="img" aria-label={label}>
    <YAxis min={min} max={max} format={tick} />
    {points.length > 1 && <path d={`M${coords.join(' L')} L${points.at(-1)!.x},${PLOT_B} L${points[0].x},${PLOT_B} Z`}
      fill={light(color, 90)} opacity=".55" />}
    {points.slice(1).map((point, i) => {
      const prev = points[i]
      const pale = point.backfilled || prev.backfilled
      return <polyline key={i} points={`${coords[i]} ${coords[i + 1]}`} fill="none"
        className={point.slot - prev.slot > 1 ? 'tracking-line-dash' : undefined}
        stroke={pale ? light(color, 55) : color} strokeWidth={pale ? 1.4 : 1.8} />
    })}
    {points.map((point, i) => (
      <g key={i}>
        {point.backfilled
          ? <circle cx={point.x} cy={ys[i]} r="2.4" fill="#fff" stroke={light(color, 45)} strokeWidth="1.2" />
          : <circle cx={point.x} cy={ys[i]} r={i === points.length - 1 ? 3.5 : 2.2} fill={color} />}
        <circle className="tracking-hit" cx={point.x} cy={ys[i]} r="7" data-tip={point.tip} tabIndex={0} aria-label={point.tip} />
        {showValue(i, points.length) && <text className={point.backfilled ? 'val tracking-backfilled' : 'val'}
          x={point.x} y={ys[i] - 6} textAnchor="middle">{tick(point.value)}</text>}
      </g>
    ))}
    {axis}
  </svg>
}

type Weeks = TrackingSummary['squat']['weeks']

function BarChart({ weeks, labels, color, label }: {
  weeks: Weeks; labels: string[]; color: string; label: string
}) {
  const max = Math.max(...weeks.map(w => w.real + w.backfilled)) * 1.15
  if (!max) return <ChartEmpty />
  const width = Math.min(WIDTH / weeks.length * .62, 40)
  const copy = S.stats.tracking
  return <svg className="tracking-chart tracking-bar-chart" viewBox="0 0 300 116" role="img" aria-label={label}>
    <YAxis min={0} max={max} format={tonnes} />
    {weeks.map(({ real, backfilled, date }, slot) => {
      const total = real + backfilled
      if (!total) return null
      const cx = slotX(slot, weeks.length)
      const x = cx - width / 2
      const y = PLOT_B - total / max * HEIGHT
      const split = PLOT_B - real / max * HEIGHT
      const detail = !backfilled ? '' : real ? copy.breakdown(tonnes(real), tonnes(backfilled)) : copy.onlyBackfilled
      const tip = `${labels[slot]} · ${copy.tonnes(tonnes(total))}${detail}`
      return <g key={date}>
        {real > 0 && <rect x={x} y={split} width={width} height={PLOT_B - split} rx="2" fill={color} opacity=".85" />}
        {backfilled > 0 && <rect className="tracking-backfilled" x={x} y={y} width={width} height={split - y} rx="2" fill={light(color, 62)} />}
        <rect className="tracking-hit" x={x} y={PLOT_T} width={width} height={HEIGHT} data-tip={tip} tabIndex={0} aria-label={tip} />
        {showValue(slot, weeks.length) && <text className="val" x={cx} y={y - 4} textAnchor="middle">{tonnes(total)}</text>}
      </g>
    })}
    <WeekAxis labels={labels} />
  </svg>
}

function FamilyHead({ family, value, difference }: { family: LiftFamily; value?: string; difference?: number }) {
  const tone = difference ? (difference > 0 ? 'trend-up' : 'trend-down') : ''
  return <header className="tracking-family-head">
    <span><i style={{ background: COLORS[family] }} />{S.common.liftFamily[family]}</span>
    <b>{value}</b>
    <small className={tone}>{difference != null && S.stats.tracking.comparedStart(`${difference > 0 ? '+' : ''}${decimal(difference)} kg`)}</small>
  </header>
}

function ShareRow({ label, percent, detail, color }: { label: string; percent: number; detail: string; color: string }) {
  return <div className="tracking-dist-row">
    <span>{label}</span>
    <div className="tracking-bar-track"><div style={{ width: `${percent}%`, background: color }} /></div>
    <span>{detail}</span>
  </div>
}

function FamilyChart({ summary, family, card, title }: {
  summary: TrackingSummary; family: LiftFamily; card: TrackingCardId; title: string
}) {
  const { weeks, e1rm, volume, intensity, reps } = summary[family]
  const color = COLORS[family]
  const lift = S.common.liftFamily[family]
  const copy = S.stats.tracking
  if (card === 'share') {
    const share = summary.totalVolume ? volume / summary.totalVolume * 100 : 0
    return <>
      <FamilyHead family={family} value={summary.totalVolume ? `${Math.round(share)}%` : undefined} />
      {summary.totalVolume
        ? <div role="img" aria-label={copy.volumeShareChart(lift)}>
            <ShareRow label={copy.volume} percent={share} detail={copy.tonnes(tonnes(volume))} color={color} />
          </div>
        : <ChartEmpty />}
    </>
  }
  if (card === 'intensityDist' || card === 'repsDist') {
    const counts = card === 'intensityDist' ? intensity : reps
    const total = counts.reduce((sum, n) => sum + n, 0)
    return <>
      <FamilyHead family={family} />
      {total ? <div role="group" aria-label={copy.barChart(lift, title)}>
        {counts.map((count, i) => {
          const label = card === 'intensityDist' ? ['<70%', '70–80%', '80–90%', '≥90%'][i] : S.common.countReps(i === 7 ? '8+' : i + 1)
          const percent = count / total * 100
          return <ShareRow key={label} label={label} percent={percent} detail={copy.setShare(String(Math.round(percent)), count)} color={color} />
        })}
      </div> : <ChartEmpty />}
    </>
  }
  const marker = (backfilled: boolean) => backfilled ? ` · ${copy.backfilled}` : ''
  if (card === 'e1rm') {
    const { start, end } = summary.range
    const span = Date.parse(end) - Date.parse(start)
    const points = e1rm.map(point => {
      const display = `${decimal(point.value)} kg`
      return {
        ...point, display, tip: `${dateLabel(point.date)}${marker(point.backfilled)} · ${display}`,
        x: PLOT_L + WIDTH * (span ? (Date.parse(point.date) - Date.parse(start)) / span : .5),
      }
    })
    const latest = points.at(-1)
    return <>
      <FamilyHead family={family} value={latest?.display} difference={points.length > 1 ? latest!.value - points[0].value : undefined} />
      <LineChart points={points} color={color} label={copy.e1rmChart(lift)} tick={v => String(Math.round(v))}
        axis={<DateAxis {...summary.range} />} />
    </>
  }
  const labels = weeks.map(w => copy.weekLabel(dateLabel(w.date)))
  if (card === 'volume') {
    const latest = weeks.filter(w => w.real + w.backfilled > 0).at(-1)
    return <>
      <FamilyHead family={family} value={latest && copy.tonnes(tonnes(latest.real + latest.backfilled))} />
      <BarChart weeks={weeks} labels={labels} color={color} label={copy.barChart(lift, title)} />
    </>
  }
  const points: ChartDatum[] = []
  weeks.forEach(({ top, avgRpe, count }, slot) => {
    const x = slotX(slot, weeks.length)
    if (card === 'rpe' && avgRpe != null) {
      const display = `RPE ${decimal(avgRpe)}`
      points.push({ value: avgRpe, slot, x, backfilled: false, display, tip: `${labels[slot]} · ${display} · ${S.common.countSets(count)}` })
    } else if (card === 'intensity' && top?.intensity != null) {
      const value = Number(top.intensity)
      const display = `${decimal(value)}%`
      const tip = `${labels[slot]}${marker(top.backfilled)} · ${Number(top.weight_kg)} kg × ${formatActualReps(top)} · ${display}`
      points.push({ value, slot, x, backfilled: top.backfilled, display, tip })
    }
  })
  return <>
    <FamilyHead family={family} value={points.at(-1)?.display} />
    <LineChart points={points} color={color} label={copy.lineChart(lift, title)} axis={<WeekAxis labels={labels} />}
      tick={card === 'rpe' ? decimal : v => `${Math.round(v)}%`} />
  </>
}

function TrackingCard({ card, title, subtitle, daily, coachId, today }: {
  card: TrackingCardId; title: string; subtitle: string; daily?: TrackingDaily; coachId: string | null; today: string
}) {
  const [saved, setSaved] = useState(() => coachId ? readRange(coachId, card) : null)
  const summary = useMemo(() => daily && trackingAggregate(daily, saved ?? { start: '', end: '' }, today), [daily, saved, today])
  const copy = S.stats.tracking
  function change(field: keyof TrackingRange, value: string) {
    if (!coachId) return
    const next = normalizeRange({ ...(saved ?? { start: '', end: '' }), [field]: value }, today)
    setSaved(next)
    saveRange(coachId, card, next)
  }
  return <article className="tracking-card" data-card-title={title}>
    <header className="tracking-card-head">
      <div><h2>{title}</h2><p>{subtitle}</p></div>
      {summary && <div className="tracking-range">
        <input type="date" aria-label={copy.start(title)} value={summary.range.start}
          min={summary.earliest} max={summary.range.end} onChange={e => change('start', e.target.value)} />
        –
        <input type="date" aria-label={copy.end(title)} value={summary.range.end}
          min={summary.range.start} max={today} onChange={e => change('end', e.target.value)} />
      </div>}
    </header>
    {summary ? <>
      <div className="tracking-family-grid">{FAMILIES.map(family =>
        <section className="tracking-family" data-family={family} key={family}>
          <FamilyChart summary={summary} family={family} card={card} title={title} />
        </section>)}</div>
      {card === 'e1rm' && <footer className="tracking-card-note">{copy.gapHint}</footer>}
    </> : <div className="tracking-version-placeholder">{copy.backendOld}</div>}
  </article>
}

function TrackingTooltip() {
  const [target, setTarget] = useState<SVGElement | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const show = (event: Event) => {
      setTarget(event.target instanceof SVGElement && event.target.matches('.tracking-hit') ? event.target : null)
    }
    const hide = () => setTarget(null)
    const hover = (event: PointerEvent) => { if (event.pointerType !== 'touch') show(event) }
    const leave = (event: PointerEvent) => { if (event.pointerType !== 'touch') hide() }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') hide() }
    document.addEventListener('pointerover', hover)
    document.addEventListener('pointerout', leave)
    document.addEventListener('click', show)
    document.addEventListener('focusin', show)
    document.addEventListener('focusout', hide)
    document.addEventListener('keydown', escape)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      document.removeEventListener('pointerover', hover)
      document.removeEventListener('pointerout', leave)
      document.removeEventListener('click', show)
      document.removeEventListener('focusin', show)
      document.removeEventListener('focusout', hide)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [])
  useLayoutEffect(() => {
    const tip = ref.current
    if (!tip || !target) return
    const box = target.getBoundingClientRect()
    const center = box.left + box.width / 2
    const half = tip.offsetWidth / 2
    const left = Math.max(half + 4, Math.min(center, window.innerWidth - half - 4))
    tip.style.left = `${left}px`
    tip.style.top = `${Math.max(tip.offsetHeight + 10, box.top)}px`
    tip.style.setProperty('--arrow', `${center - left + half}px`)
  }, [target])
  return target && createPortal(<div className="tracking-tip" role="tooltip" ref={ref}>{target.dataset.tip}</div>, document.body)
}

export interface TrackingDashboardProps {
  coachId: string
  loadInvitation?: typeof loadCoachInvitation
  students: CoachStudent[]
  selectedStudentId: string
  onStudentChange: (studentId: string) => void
  /** Workspace-owned overview cache entry: undefined = not fetched yet, null = fetch failed. */
  overview: ExerciseStatsOverview | null | undefined
  /** Ask the workspace to fetch (once) — dedup/caching lives in PlanWorkspace, not here. */
  onEnsureOverview: (studentId: string) => void
}

export function TrackingDashboard({ coachId, students, selectedStudentId, onStudentChange, overview, onEnsureOverview, loadInvitation }: TrackingDashboardProps) {
  const preview = students.length === 0
  const sample = useMemo(() => preview ? sampleTracking() : null, [preview])
  useEffect(() => {
    if (!preview && selectedStudentId) onEnsureOverview(selectedStudentId)
  }, [preview, selectedStudentId, onEnsureOverview])

  const data = sample ?? overview
  const sampleStudent = { id: 'sample', display_name: S.workspace.plan.sampleStudent, status: 'active' as const, evaluation: null }
  const today = localDate()
  const copy = S.stats.tracking
  const cards: [TrackingCardId, string, string][] = [
    ['e1rm', copy.e1rmTrend, copy.competition],
    ['volume', copy.volumeTrend, copy.weeklyTonnage],
    ['rpe', copy.averageRpe, copy.averageRpeHint],
    ['intensity', copy.intensityTrend, copy.topSetE1rm],
    ['intensityDist', copy.intensityDistribution, copy.intensityShare],
    ['repsDist', copy.repsDistribution, copy.repsShare],
    ['share', copy.bigThreeVolume, copy.totalShare],
  ]
  const dashboard = <main className="tracking-page data-page" aria-label={S.stats.tracking.dashboard}>
    <PageTop title={S.stats.tracking.tracking} students={preview ? [sampleStudent] : students} studentId={preview ? sampleStudent.id : selectedStudentId} onStudent={onStudentChange} />
    {data === null ? <div className="tracking-load-state">{copy.loadFailed}</div>
      : data === undefined ? <div className="tracking-load-state">{copy.loading}</div>
      : <div className="tracking-card-list" key={coachId}>
        {cards.map(([card, title, subtitle]) => <TrackingCard key={card} card={card} title={title} subtitle={subtitle}
          daily={data.tracking_daily} coachId={preview ? null : coachId} today={today} />)}
        <article className="tracking-card" data-card-title={copy.bodyweight}>
          <header className="tracking-card-head"><div><h2>{copy.bodyweight}</h2><p>{copy.bodyweightTrend}</p></div></header>
          <div className="tracking-bodyweight-empty"><b>{copy.noBodyData}</b><span>{copy.wellnessPending}</span></div>
        </article>
        {!preview && <TrackingTooltip key={selectedStudentId} />}
      </div>}
  </main>
  return preview ? <div className="workspace-preview">
    <div className="preview-content" {...{ inert: '' }}>{dashboard}</div>
    <OverviewInvite preview loadInvitation={loadInvitation} />
  </div> : dashboard
}
