import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExerciseStatsDetail, StudentOnboardingProfile } from '../../api/types'
import { PlanEditor } from './PlanEditor'
import { SessionDetail } from '../workspace/StatsViews'
import { ContextRailView, DayHeaderContext, recentSessionSummary } from './components/ContextRail'
import type { DayCol, ExerciseRow, Week } from './types'

const api = vi.hoisted(() => ({ getExerciseStats: vi.fn() }))

vi.mock('../../api/coach', () => ({ getExerciseStats: api.getExerciseStats }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Weight left blank by default: an in-progress row keeps the exercise context in
// the header, while a filled row (see the completion test) hands it back to the
// student profile.
function row(id = 'squat', name = '竞技深蹲', isMain = true, weight = ''): ExerciseRow {
  return {
    id, serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
    exerciseId: id, name, ku: true, custom: false, isMain, aux: false,
    reps: '5', mode: 'kg', boxes: [{ val: weight, empty: false }], note: '',
  }
}

function week(rows: ExerciseRow[] = [row(), row('bench', '竞技卧推', false)]): Week {
  const days: DayCol[] = [{
    dow: 0, dowLabel: '周一', dateLabel: '7/27', rest: false, rows,
  }]
  return { num: 1, num2: '01', range: '7/27–8/2', isCurrent: false, vol: '', days }
}

const profile = {
  gender: 'male', training_years: 7, training_days: [1, 2, 3],
  squat_1rm_kg: '240', bench_1rm_kg: '100', deadlift_1rm_kg: '270',
  squat_stance: 'high_bar', deadlift_style: 'sumo', bench_grip: 'standard',
  injury_areas: [], injury_notes: '', is_competing: false,
  competition_date: null, target_weight_class: null, note_to_coach: '',
} as unknown as StudentOnboardingProfile

function detail(recent = true): ExerciseStatsDetail {
  return {
    one_rm_reference: '240',
    e1rm: recent ? { value: '221.5', computed_at: '2026-07-27' } : null,
    rep_prs: recent ? [
      { reps: 1, weight_kg: '230', logged_at: '2026-06-14', source: 'imported' },
      { reps: 5, weight_kg: '200', logged_at: '2026-07-20', source: 'logged' },
    ] : [],
    // The fixture rows carry one set box, so the bucket key is '1'.
    by_set_count: recent ? {
      '1': [
        { date: '2026-07-27', set_count: 1, best_weight_kg: '185', total_reps: 5, completed_sets: 1 },
        { date: '2026-07-20', set_count: 1, best_weight_kg: '180', total_reps: 5, completed_sets: 1 },
        { date: '2026-07-13', set_count: 1, best_weight_kg: '175', total_reps: 5, completed_sets: 1 },
      ],
    } : {},
    recent_sessions: recent ? [{
      date: '2026-07-27',
      // set_index is 0-based on the wire; the header must render ordinals from 1.
      sets: [
        { set_index: 0, weight_kg: '185', reps: 5, rpe: '8', completed: true, failed: false, assumed: false, has_video: false },
        { set_index: 1, weight_kg: '185', reps: 5, rpe: '8.5', completed: true, failed: false, assumed: false, has_video: false },
        { set_index: 2, weight_kg: '185', reps: 5, rpe: '9', completed: true, failed: false, assumed: false, has_video: false },
      ],
    }] : [],
  }
}

// Retain the standalone legacy view coverage while card B owns its replacement.
// PlanEditor no longer mounts this view inside the block edit card (SPEC 011 §2).
describe('retained day-header context view', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    api.getExerciseStats.mockReset()
    api.getExerciseStats.mockResolvedValue(detail())
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true })
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
  })

  let contextRows: ExerciseRow[]
  function renderEditor(weeks: Week[] = [week()]) {
    contextRows = weeks[0].days[0].rows
    act(() => root.render(
      <PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student-1" studentName="吕子豪"
        planName="Monster" onboardingProfile={profile} />,
    ))
  }

  function selectDay() {
    act(() => root.render(<DayHeaderContext studentId="student-1" studentName="吕子豪" row={null} profile={profile} />))
  }

  async function selectRow(id = 'squat') {
    await act(async () => root.render(<DayHeaderContext studentId="student-1" studentName="吕子豪" row={contextRows.find(row => row.id === id)!} profile={profile} />))
  }

  it('072 shows flagged reps in recent training, the rail and the student overview', async () => {
    const stats = detail()
    const session = stats.recent_sessions[0]
    session.sets = session.sets.map((set, i) => ({ ...set, reps: [0, 1, 12][i], to_failure: true, failed: i === 1 }))
    api.getExerciseStats.mockResolvedValue(stats)
    await act(async () => root.render(<>
      <DayHeaderContext studentId="student-1" studentName="学员" row={row()} profile={profile} />
      <ContextRailView studentName="学员" day={week().days[0]} row={{ ...row(), boxes: [] }}
        profile={profile} detail={stats} onClose={() => {}} />
      <SessionDetail detail={stats} />
    </>))
    expect(recentSessionSummary(stats)).toContain('3×力竭/力竭/12')
    expect(Array.from(host.querySelectorAll('.dayhead-panel-sets b'), el => el.textContent))
      .toEqual(['185×力竭', '185×力竭', '185×12'])
    for (const group of ['.rail-sessions', '.sessions']) {
      expect(Array.from(host.querySelectorAll(group + ' .set-line b'), el => el.textContent))
        .toEqual(['185kg × 力竭', '185kg × 力竭', '185kg × 12'])
      expect(host.querySelector(group + ' .failed')?.textContent).toBe('失败')
    }
  })

  it('shows the full student profile inline in the day header when no row is selected', () => {
    renderEditor()
    expect(host.querySelector('[data-dayhead-context]')).toBeNull()

    selectDay()

    const context = host.querySelector<HTMLElement>('[data-dayhead-context]')!
    expect(context.dataset.contextState).toBe('student')

    const inline = context.querySelector<HTMLElement>('.dayhead-profile-inline')!
    expect(inline.textContent).toContain('吕子豪')
    expect(inline.textContent).toContain('深蹲240卧推100硬拉270')
    expect(inline.textContent).toContain('7 年 · 每周 3 天')
    expect(inline.textContent).toContain('暂不备赛')

    // The popover <details> fallback stays mounted for rest-day headers.
    expect(context.querySelector('details.dayhead-profile')).not.toBeNull()
  })

  it('returns the header to the student profile once the selected row is complete', async () => {
    renderEditor([week([row('squat', '竞技深蹲', true, '100')])])
    selectDay()
    await selectRow()

    const context = host.querySelector<HTMLElement>('[data-dayhead-context]')!
    expect(context.dataset.contextState).toBe('student')
    expect(context.querySelector('.dayhead-profile-inline')?.textContent).toContain('深蹲240卧推100硬拉270')
    expect(api.getExerciseStats).not.toHaveBeenCalled()
  })

  it('shows the selected exercise recent-session summary and e1RM in the day header', async () => {
    renderEditor()
    selectDay()
    await selectRow()

    const context = host.querySelector<HTMLElement>('[data-dayhead-context]')!
    expect(context.dataset.contextState).toBe('exercise')
    expect(context.textContent).toContain('竞技深蹲')
    expect(context.textContent).toContain('e1RM 221.5kg')
    // The one-line 上次 summary is replaced by the per-set panel when it renders.
    expect(context.textContent).not.toContain('上次 07/27')
    expect(api.getExerciseStats).toHaveBeenCalledWith('student-1', 'squat')

    // History depth panels: rep PRs, last session per-set, set-count bucket ×2.
    const panels = [...context.querySelectorAll<HTMLElement>('.dayhead-panel')]
    expect(panels.map((p) => p.querySelector('h4')?.textContent)).toEqual([
      '次数 PR', '最近一次 · 07/27', '1 组 · 最近 2 次',
    ])
    expect(panels[0]?.textContent).toContain('1RM')
    expect(panels[0]?.textContent).toContain('230kg')
    expect(panels[0]?.textContent).toContain('06/14 导')
    const setLines = [...panels[1]!.querySelectorAll('.dayhead-panel-line')]
    expect(setLines).toHaveLength(3)
    expect(setLines.map((l) => l.querySelector('span')?.textContent)).toEqual(['1', '2', '3'])
    expect(panels[1]?.textContent).toContain('185×5')
    expect(panels[1]?.textContent).toContain('@9 ✓')
    expect(panels[2]?.querySelectorAll('.dayhead-panel-line')).toHaveLength(2)
    expect(panels[2]?.textContent).toContain('顶组 185kg')
    expect(panels[2]?.textContent).not.toContain('07/13')
  })

  it('shows the no-history empty state for an exercise without records', async () => {
    api.getExerciseStats.mockResolvedValue(detail(false))
    renderEditor()
    selectDay()
    await selectRow()

    const context = host.querySelector<HTMLElement>('[data-dayhead-context]')!
    expect(context.textContent).toContain('竞技深蹲')
    expect(context.textContent).toContain('暂无训练记录')
    // Without RPE logs there is no rolling e1RM; the registered 1RM fills in.
    expect(context.textContent).not.toContain('e1RM')
    expect(context.textContent).toContain('登记 1RM 240kg')
  })

  it('does not render the retired rail or its recall/placement controls', async () => {
    renderEditor()
    selectDay()
    await selectRow()

    expect(host.querySelector('[data-context-rail]')).toBeNull()
    expect(host.querySelector('.context-recall')).toBeNull()
    expect(host.querySelector('.plan-with-rail.rail-open')).toBeNull()
    expect(host.textContent).not.toContain('显示撰写上下文')
  })
})
