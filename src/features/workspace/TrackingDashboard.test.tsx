import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoachStudent, ExerciseStatsOverview, TrackingDay } from '../../api/types'
import { TrackingDashboard } from './TrackingDashboard'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const students: CoachStudent[] = [
  { id: 'student-a', display_name: '甲学员', status: 'active', evaluation: null },
  { id: 'student-b', display_name: '乙学员', status: 'active', evaluation: null },
]

function day(date: string, backfilled = false, value = '163'): TrackingDay {
  const top = { weight_kg: '150', reps: 5, intensity: '83.4' }
  return {
    date, e1rm: { value, backfilled },
    volume_real_kg: backfilled ? '0' : '4000', volume_backfilled_kg: backfilled ? '2000' : '0',
    rpe_sum_real: backfilled ? '0' : '97', rpe_count_real: backfilled ? 0 : 12,
    top_real: backfilled ? null : top, top_backfilled: backfilled ? top : null,
    intensity_buckets: { lt70: 0, b70_80: 1, b80_90: 2, gte90: 0 },
    rep_buckets: [0, 0, 0, 0, 3, 0, 0, 0],
  }
}

function overview(squat = [day('2026-12-02', true), day('2026-12-14', false, '175')]): ExerciseStatsOverview {
  return {
    exercises: [], one_rm: { squat: null, bench: null, deadlift: null },
    last_trained_at: '2026-12-14',
    recent_4w: { trained_days: 8, total_planned_days: 10, completion_rate: .8 },
    tracking_daily: { squat, bench: [day('2026-10-01')], deadlift: [] },
  }
}

function Harness({ cache, ensure, coachId = 'coach-a' }: {
  coachId?: string
  cache: Record<string, ExerciseStatsOverview | null | undefined>
  ensure: (studentId: string) => void
}) {
  const [studentId, setStudentId] = useState('student-a')
  return <TrackingDashboard
    coachId={coachId} students={students}
    selectedStudentId={studentId}
    onStudentChange={setStudentId}
    overview={cache[studentId]}
    onEnsureOverview={ensure}
  />
}

describe('TrackingDashboard', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 21, 0, 15))
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    })
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('shows a read-only sample with local charts and never requests a student overview', async () => {
    const ensure = vi.fn()
    await act(async () => root.render(<TrackingDashboard coachId="coach-a" loadInvitation={async () => ({ email: null, name: null, code: null })} students={[]} selectedStudentId="previous" onStudentChange={vi.fn()}
      overview={undefined} onEnsureOverview={ensure} />))
    expect(host.querySelector('select')?.textContent).toBe('示例学员')
    expect(host.querySelector('select')?.closest('[inert]')).toBeTruthy()
    expect(host.querySelectorAll('.tracking-card')).toHaveLength(8)
    expect(host.querySelectorAll('.tracking-card:first-child polyline').length).toBeGreaterThanOrEqual(3)
    expect(ensure).not.toHaveBeenCalled()
  })

  function show(data = overview(), coachId = 'coach-a') {
    const ensure = vi.fn()
    act(() => root.render(<Harness key={coachId} coachId={coachId} cache={{ 'student-a': data, 'student-b': overview() }} ensure={ensure} />))
    return ensure
  }

  const squat = (title: string) => host.querySelector(`[data-card-title="${title}"] [data-family="squat"]`)!
  const start = (title = 'e1RM 趋势') => host.querySelector<HTMLInputElement>(`[data-card-title="${title}"] input`)!
  function change(input: HTMLInputElement | HTMLSelectElement, value: string) {
    expect(input).toBeTruthy()
    act(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }

  it('057 #1 shows hollow points and light volume only, with no RPE for backfilled sets', () => {
    show(overview([day('2026-12-02', true)]))
    for (const title of ['e1RM 趋势', '强度趋势']) {
      expect(squat(title)?.querySelector('circle[stroke]')).toBeTruthy()
    }
    const bars = squat('容量趋势').querySelectorAll('rect[fill]')
    expect(bars).toHaveLength(1)
    expect(bars[0].classList.contains('tracking-backfilled')).toBe(true)
    expect(squat('平均 RPE 趋势').textContent).toContain('暂无数据')
  })

  it('057 #3 skips a backfilled week, dashes the gap and shows the real RPE count', () => {
    show(overview([day('2026-12-02'), day('2026-12-07', true), day('2026-12-14')]))
    const chart = squat('平均 RPE 趋势')
    expect(chart?.querySelectorAll('circle[fill]') ?? []).toHaveLength(2)
    expect(chart.querySelector('.tracking-line-dash')).toBeTruthy()
    expect(chart.querySelector('[data-tip]')?.getAttribute('data-tip')).toBe('11/30 周 · RPE 8.1 · 12 组')
  })

  it('057 #5 defaults seven cards to the local last 30 days and leaves bodyweight alone', () => {
    show()
    const dates = host.querySelectorAll<HTMLInputElement>('input[type=date]')
    expect(dates).toHaveLength(14)
    dates.forEach((input, i) => expect(input.value).toBe(i % 2 ? '2026-12-21' : '2026-11-22'))
    expect(host.textContent).not.toContain('近 90 天')
    expect(host.querySelector('[data-card-title="体重"] input')).toBeNull()
    expect(host.textContent).toContain('暂无体态打卡数据')
  })

  it('057 #6 changes only one range and recomputes locally', () => {
    const ensure = show()
    expect(squat('e1RM 趋势')?.textContent ?? '').toContain('较起点 +12.0 kg')
    change(start(), '2026-12-10')
    expect(squat('e1RM 趋势').textContent).not.toContain('较起点')
    expect(squat('e1RM 趋势').textContent).toContain('175.0 kg')
    expect(start('容量趋势').value).toBe('2026-11-22')
    expect(squat('容量趋势').querySelectorAll('rect[fill]')).toHaveLength(2)
    expect(ensure).toHaveBeenCalledTimes(1)
  })

  it('057 #7 restores per coach after reload and keeps ranges when switching students', () => {
    show()
    change(start(), '2026-12-01')
    change(start('容量趋势'), '2026-10-05')
    show(overview(), 'coach-b')
    expect(start().value).toBe('2026-11-22')
    show()
    expect(start().value).toBe('2026-12-01')
    change(host.querySelector('select')!, 'student-b')
    expect(start('容量趋势').value).toBe('2026-10-05')
    expect(start().value).toBe('2026-12-01')
  })

  it('057 #2 stacks both segments, labels the total and opens the breakdown on tap', () => {
    show(overview([day('2026-12-14'), day('2026-12-15', true)]))
    const chart = squat('容量趋势')
    const [real, back] = chart.querySelectorAll('rect[fill]')
    expect(real.getAttribute('x')).toBe(back.getAttribute('x'))
    expect(Number(real.getAttribute('y'))).toBeCloseTo(Number(back.getAttribute('y')) + Number(back.getAttribute('height')))
    expect(chart.querySelector('text.val')?.textContent).toBe('6.0')
    act(() => chart.querySelector('[data-tip]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('12/14 周 · 6.0 吨（实练 4.0 · 补记 2.0）')
    act(() => document.body.click())
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('057 #4 includes backfilled sets in both distributions and shows empty lifts without bars', () => {
    show(overview([day('2026-12-02', true)]))
    expect(squat('强度分布').textContent).toContain('67% · 2 组')
    expect(squat('次数分布').textContent).toContain('100% · 3 组')
    expect(squat('三项容量占比').textContent).toContain('2.0 吨')
    expect(host.querySelector('[data-card-title="强度分布"] [data-family="deadlift"]')?.textContent).toContain('暂无数据')
  })

  it('057 #8 clips to the first day across lifts without overwriting the saved start', () => {
    show()
    change(start(), '2026-10-05')
    const data = overview()
    data.tracking_daily!.bench = [day('2026-12-01')]
    show(data)
    expect(start().min).toBe('2026-12-01')
    expect(start().value).toBe('2026-12-01')
    expect(start().max).toBe('2026-12-21')
    const end = host.querySelectorAll<HTMLInputElement>('input')[1]
    expect(end.min).toBe('2026-12-01')
    expect(end.max).toBe('2026-12-21')
    change(host.querySelector('select')!, 'student-b')
    expect(start().value).toBe('2026-10-05')
  })

  it('057 #9 clears, swaps and clips the native date fields', () => {
    show()
    const end = host.querySelectorAll<HTMLInputElement>('input')[1]
    change(start(), '2026-12-10')
    change(end, '2026-12-01')
    expect([start().value, end.value]).toEqual(['2026-12-01', '2026-12-10'])
    change(start(), '')
    change(end, '2027-01-01')
    expect([start().value, end.value]).toEqual(['2026-11-22', '2026-12-21'])
  })

  it('057 #11 starts with local defaults if storage reads throw', () => {
    const denied = () => { throw new Error('denied') }
    vi.stubGlobal('localStorage', { getItem: denied, setItem: denied })
    show()
    expect(start().value).toBe('2026-11-22')
    expect(squat('e1RM 趋势').textContent).toContain('较起点 +12.0 kg')
  })

  it('057 #11 keeps the selected dates and chart range when storage writes throw', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('denied') })
    show()
    const end = host.querySelectorAll<HTMLInputElement>('[data-card-title="e1RM 趋势"] input')[1]
    change(start(), '2026-12-11')
    change(end, '2026-12-15')
    expect.soft([start().value, end.value]).toEqual(['2026-12-11', '2026-12-15'])
    const points = squat('e1RM 趋势').querySelectorAll<SVGElement>('[data-tip]')
    expect([...points].map(point => point.dataset.tip)).toEqual(['12/14 · 175.0 kg'])
  })

  it('shows a point tooltip on hover or tap and preserves the gap across an empty calendar week', () => {
    show()
    const chart = squat('e1RM 趋势')
    expect(chart.querySelector('.tracking-line-dash')).toBeTruthy()
    const [first, last] = chart.querySelectorAll('[data-tip]')
    act(() => first.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })))
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('12/2 · 补记 · 163.0 kg')
    act(() => first.dispatchEvent(new MouseEvent('pointerout', { bubbles: true })))
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    act(() => last.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('12/14 · 175.0 kg')
    act(() => window.dispatchEvent(new Event('scroll')))
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('aligns the same week across lifts and leaves the final empty week on the axis', () => {
    const data = overview()
    data.tracking_daily!.bench.push(day('2026-12-14'))
    show(data)
    const bench = host.querySelector('[aria-label="卧推容量趋势柱状图"]')!
    const bars = squat('容量趋势').querySelectorAll('rect[fill]')
    expect(bench.querySelector('rect[fill]')?.getAttribute('x')).toBe(bars[1].getAttribute('x'))
    expect(bench.textContent).toContain('12/21 周')
    expect(squat('容量趋势').textContent).toContain('4.0 吨')
    expect(squat('强度趋势').querySelector('[data-tip]')?.getAttribute('data-tip')).toBe('11/30 周 · 补记 · 150 kg × 5 · 83.4%')
  })

  it('leaves all 21 charts empty when no sets exist and does not require an earliest day', () => {
    const data = overview([])
    data.tracking_daily!.bench = []
    show(data)
    expect(host.querySelectorAll('.tracking-chart-empty')).toHaveLength(21)
    expect(start().min).toBe('')
    expect(start().value).toBe('2026-11-22')
  })

  it('keeps backfill visible in the inert preview even after selecting a historical range', async () => {
    show()
    change(start(), '2026-10-01')
    change(host.querySelectorAll<HTMLInputElement>('input')[1], '2026-10-02')
    await act(async () => root.render(<TrackingDashboard coachId="coach-a" students={[]} selectedStudentId=""
      loadInvitation={async () => ({ email: null, name: null, code: null })} onStudentChange={vi.fn()}
      overview={undefined} onEnsureOverview={vi.fn()} />))
    expect(squat('e1RM 趋势').querySelector('circle[stroke]')).toBeTruthy()
    expect(start().value).toBe('2026-11-22')
    show()
    expect(start().value).toBe('2026-10-01')
  })

  it('shows a separate old-backend placeholder on every affected card', () => {
    const data = overview()
    delete data.tracking_daily
    show(data)

    expect(host.querySelectorAll('.tracking-card')).toHaveLength(8)
    expect(host.querySelectorAll('.tracking-version-placeholder')).toHaveLength(7)
    expect([...host.querySelectorAll('.tracking-version-placeholder')].every((node) => node.textContent === '后端版本过旧')).toBe(true)
    expect(host.textContent).toContain('暂无体态打卡数据')
  })

  it('renders loading and failure states from the workspace cache entry', () => {
    const ensure = vi.fn()
    act(() => root.render(<Harness cache={{}} ensure={ensure} />))
    expect(host.textContent).toContain('加载追踪数据…')

    act(() => root.render(<Harness cache={{ 'student-a': null }} ensure={ensure} />))
    expect(host.textContent).toContain('追踪数据加载失败')
  })

  it('asks the workspace to ensure the overview once per student selection', () => {
    const ensure = vi.fn()
    act(() => root.render(<Harness cache={{ 'student-a': overview() }} ensure={ensure} />))
    act(() => root.render(<Harness cache={{ 'student-a': overview() }} ensure={ensure} />))
    expect(ensure).toHaveBeenCalledTimes(1)
    expect(ensure).toHaveBeenCalledWith('student-a')

    const select = host.querySelector<HTMLSelectElement>('.student-select')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, 'student-b')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(ensure).toHaveBeenCalledTimes(2)
    expect(ensure).toHaveBeenLastCalledWith('student-b')
  })
})
