import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CoachMeetResultsProvider } from './CoachMeetResults'
import { StudentProfileCard } from './StudentProfile'
import { ContextRailView, Profile } from './ContextRail'
import { RequestsPanel } from '../../workspace/RequestsPage'
import { WallMeetPrompt } from '../../workspace/WallMeetPrompt'
import { setLocale } from '../../../i18n/strings'
import type { DayCol } from '../types'
import type { CoachStudent, ExerciseStatsOverview, StudentOnboardingProfile } from '../../../api/types'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const profile = {
  gender: 'male', training_years: 3, training_days: [1, 2, 3],
  squat_stance: 'high_bar', deadlift_style: 'sumo', bench_grip: 'standard',
  squat_1rm_kg: '240', bench_1rm_kg: '100', deadlift_1rm_kg: '270',
  injury_areas: [], injury_notes: '', is_competing: false,
  competition_date: null, target_weight_class: null, note_to_coach: '',
} as unknown as StudentOnboardingProfile

const overview = {
  exercises: [], one_rm: { squat: '240', bench: '100', deadlift: '270' },
  e1rm: {
    squat: { value: '221.50', computed_at: '2026-07-27' },
    bench: null,
    deadlift: { value: '228.50', computed_at: '2026-07-27' },
  },
  last_trained_at: null,
  recent_4w: { trained_days: 0, total_planned_days: 0, completion_rate: 0 },
} as ExerciseStatsOverview

const day: DayCol = { dow: 0, dowLabel: '周一', dateLabel: '8/3', rest: false, rows: [] }

describe('context rail view at day level', () => {
  it('leads the band with rolling e1RMs and labels training 1RMs in the profile', () => {
    const host = document.createElement('div')
    const root = createRoot(host)

    act(() => root.render(
      <ContextRailView studentName="史俊义" day={day} row={null}
        profile={profile} detail={null} overview={overview} onClose={() => {}} />,
    ))

    const band = host.querySelector('[data-metric-band]')!
    expect(band.textContent).toContain('221.5')
    expect(band.textContent).toContain('深蹲 e1RM')
    expect(band.textContent).toContain('硬拉 e1RM')
    // Untrained family reads a dash instead of the self-reported number.
    expect(band.textContent).toContain('—')
    expect(band.textContent).not.toContain('100')

    // The profile row names the training baseline.
    const body = host.querySelector('.rail-body')!
    expect([...body.querySelectorAll('dt')].map(term => term.textContent)).toContain('1RM')
    expect(body.textContent).toContain('S 240 / B 100 / D 270')

    act(() => root.unmount())
  })
})

const meet = {
  id: 'meet-1', meet_date: '2026-12-05', name: '全国力量举锦标赛', federation: 'IPF',
  weight_class: '83', equipment: 'raw', place: 3, entry_mode: 'best', squat_best_kg: '245.00',
  bench_best_kg: '100.00', deadlift_best_kg: '275.00', total_kg: '620.00', gl_points: '94.26', is_total_pr: true,
}
const items = [meet, { ...meet, id: 'meet-2', meet_date: '2026-06-14', name: '公开赛', place: null, total_kg: null, gl_points: null }]
const meetPath = '/api/coach/students/student-1/meet-results'

const prompt = {
  meet_result_id: meet.id, meet_date: meet.meet_date, name: meet.name,
  lifts: [
    { lift: 'squat', current_one_rm_kg: '240.00', meet_kg: '245.00' },
    { lift: 'deadlift', current_one_rm_kg: '270.00', meet_kg: '275.00' },
  ],
}

const deadliftMeet = {
  id: 'pull', name: '硬拉公开赛', meet_date: '2026-12-12', event: 'deadlift',
  place: null, result_kg: '275.00', result_gl: null, total_kg: null, gl_points: null,
}
const mixedResults = {
  items: [deadliftMeet, ...items],
  one_rm_prompt: {
    meet_result_id: deadliftMeet.id, meet_date: deadliftMeet.meet_date, name: deadliftMeet.name,
    lifts: [
      { ...prompt.lifts[0], meet_date: meet.meet_date },
      { ...prompt.lifts[1], meet_date: deadliftMeet.meet_date },
    ],
  },
}

function StudentHistory({ studentId }: { studentId: string }) {
  const [current, setCurrent] = useState(profile)
  return <CoachMeetResultsProvider studentId={studentId} onAdopted={(_id, values) => setCurrent(p => ({ ...p, ...values }))}>
    {/* Spec 042: the profile (with meet results) moved from the history tab to the top-bar card. */}
    <StudentProfileCard student={{ id: studentId, display_name: '李同学', alias: null, bond_status: 'active', service_until: null, ended_at: null } as unknown as CoachStudent}
      studentName="李同学" profile={current} />
  </CoachMeetResultsProvider>
}

describe('coach history rail meet results', () => {
  const fetchMock = vi.fn<typeof fetch>()
  let host: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    vi.stubGlobal('localStorage', { getItem: () => null })
    vi.stubGlobal('fetch', fetchMock.mockReset())
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    setLocale('zh')
    vi.unstubAllGlobals()
  })
  const showRail = async (studentId = 'student-1') => {
    await act(async () => root.render(
      <StudentHistory key={studentId} studentId={studentId} />,
    ))
    await act(async () => host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!.click())
  }
  const button = (name: string) => [...document.body.querySelectorAll('button')].find(el => el.textContent === name)

  it.each([
    ['zh', 'bench', ' · 卧推'],
    ['zh-Hant', 'deadlift', ' · 硬舉'],
    ['en', 'bench', ' · Bench'],
    ['zh', 'three_lift', ''],
    ['zh', undefined, ''],
  ] as const)('142 C1/C3 shows the same competition event in the profile and expanded request (%s, %s)', (locale, event, suffix) => {
    setLocale(locale)
    const target = { ...profile, is_competing: true, competition_date: '2027-01-09', target_weight_class: 'IPF · 76 kg', competition_event: event }
    const request = {
      id: 'request', student_id: 'student-1', display_name: '李同学',
      submitted_at: '2026-12-28T10:00:00Z', expired_at: '2027-01-04T10:00:00Z',
      onboarding: { ...target, completed: true, upload_count: 0 },
    }
    act(() => root.render(<>
      <Profile profile={target} compact />
      <RequestsPanel requests={[request]} onRequestsChanged={() => {}} onAccepted={() => {}} />
    </>))
    act(() => host.querySelector<HTMLElement>('[role="button"][aria-expanded="false"]')!.click())
    const detail = ` · IPF · 76 kg${suffix}`
    expect([...host.querySelectorAll('dd')].map(el => el.textContent)).toContain((locale === 'en' ? 'Jan 9' : '01/09') + detail)
    expect([...host.querySelectorAll('b')].map(el => el.textContent)).toContain((locale === 'en' ? 'Jan 9, 2027' : '2027年1月9日') + detail)
  })

  it.each([
    ['zh', '卧推', '硬拉'],
    ['zh-Hant', '臥推', '硬舉'],
    ['en', 'Bench', 'Deadlift'],
  ] as const)('142 C1 labels only single-lift meets and shows their result and available GL in %s', async (locale, bench, deadlift) => {
    setLocale(locale)
    const single = { total_kg: null, gl_points: null, place: null }
    fetchMock.mockResolvedValueOnce(Response.json({ items: [
      { ...single, id: 'b', name: 'Open', meet_date: '2026-12-05', event: 'bench', place: 2, result_kg: '105.00', result_gl: '80.87' },
      { ...single, id: 'd', name: 'Cup', meet_date: '2026-09-19', event: 'deadlift', result_kg: '222.50', result_gl: null },
      { ...meet, event: 'three_lift', meet_date: '2026-06-14', place: null, result_kg: '620.00', result_gl: '94.26' },
      { ...single, id: 'miss', name: 'Classic', meet_date: '2026-03-28', event: 'bench', result_kg: null, result_gl: null },
    ], one_rm_prompt: null }))
    await showRail()
    const rows = document.body.querySelectorAll('[role="dialog"] li')
    expect([...rows].map(row => [...row.children].map(cell => cell.textContent))).toEqual([
      ['12/05', `Open · ${locale === 'en' ? '#2' : '第 2'}${bench}`, '105', 'GL 80.87'],
      ['09/19', `Cup${deadlift}`, '222.5'],
      ['06/14', '全国力量举锦标赛', '620', 'GL 94.26'],
      ['03/28', `Classic${bench}`, '—'],
    ])
  })

  it('C1 shows dated read-only scores after competition status, including a meet without a total', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ items, one_rm_prompt: null }))
    await showRail()
    expect(fetchMock).toHaveBeenCalledWith(meetPath, expect.objectContaining({ method: 'GET' }))
    const list = document.body.querySelector('section[aria-label="比赛成绩"]')!
    expect(list.textContent).toContain('2 场')
    const [latest, older] = list.querySelectorAll('li')
    expect(latest.querySelector('time')?.textContent).toBe('12/05')
    expect(latest.textContent).toContain('全国力量举锦标赛 · 第 3')
    expect(latest.textContent).toContain('620')
    expect(latest.textContent).toContain('GL 94.3')
    expect(older.textContent).toContain('06/14公开赛—')
    expect(older.textContent).not.toMatch(/GL|第/)
    expect(list.querySelector('button, input, a')).toBeNull()
    expect(document.body.textContent!.indexOf('备赛')).toBeLessThan(document.body.textContent!.indexOf('比赛成绩'))
    expect(button('采纳')).toBeUndefined()
  })

  it('142 C3 keeps legacy scores and omits lift dates when the new fields are absent', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ items, one_rm_prompt: prompt }))
    await showRail()
    expect(document.body.textContent).toContain('12/05 比赛成绩更高')
    const latest = document.body.querySelector('[role="dialog"] li')!
    expect([...latest.children].map(cell => cell.textContent)).toEqual(['12/05', '全国力量举锦标赛 · 第 3', '620', 'GL 94.3'])
    expect(document.body.querySelector('form')?.textContent?.match(/\d\d\/\d\d/g)).toEqual(['12/05'])
  })

  it('142 C2 dates only the earlier lift and adopts edited weights against the latest meet', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(mixedResults))
    await showRail()
    expect(document.body.textContent).toContain('12/12 比赛成绩更高')
    const squat = document.body.querySelector<HTMLInputElement>('[aria-label="深蹲 1RM"]')!
    const deadlift = document.body.querySelector<HTMLInputElement>('[aria-label="硬拉 1RM"]')!
    expect(squat.closest('label')?.textContent).toContain('12/05')
    expect(document.getElementById(squat.getAttribute('aria-describedby')!)?.textContent).toBe('12/05')
    expect(deadlift.closest('label')?.textContent).not.toMatch(/\d\d\/\d\d/)
    expect(deadlift.hasAttribute('aria-describedby')).toBe(false)
    expect(squat.valueAsNumber).toBe(245)
    expect(deadlift.valueAsNumber).toBe(275)
    expect(document.body.querySelector('[aria-label="卧推 1RM"]')).toBeNull()
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(squat, '242.5')
      squat.dispatchEvent(new Event('input', { bubbles: true }))
    })
    fetchMock.mockResolvedValueOnce(Response.json({ one_rm: {
      squat_1rm_kg: '242.50', bench_1rm_kg: '100.00', deadlift_1rm_kg: '275.00',
    } }))
    await act(async () => button('采纳')!.click())
    const [url, init] = fetchMock.mock.calls[1]
    expect([url, init?.method, JSON.parse(String(init?.body))]).toEqual([
      meetPath + '/pull/one-rm-prompt', 'POST',
      { action: 'adopt', one_rm: { squat_1rm_kg: '242.5', deadlift_1rm_kg: '275' } },
    ])
    expect(document.body.textContent).toContain('S 242.5 / B 100 / D 275')
    expect(button('采纳')).toBeUndefined()
    expect(document.body.textContent).toContain(meet.name)
  })

  it('142 C2 also identifies the earlier lift when updating 1RM from the overview', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(mixedResults))
    await act(async () => root.render(
      <WallMeetPrompt prompt={{ ...mixedResults.one_rm_prompt, student_id: 'student-1' }}
        name="李同学" anchor={host} close={() => {}} done={() => {}} />,
    ))
    const [squat, deadlift] = host.querySelectorAll('label')
    expect(squat.textContent).toContain('12月5日')
    expect(deadlift.textContent).not.toContain('12月12日')
  })

  it('142 C2 dismisses both dates without sending weights, including after reloading the student', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(mixedResults))
    await showRail()
    fetchMock.mockResolvedValueOnce(Response.json({ one_rm: null }))
    await act(async () => button('忽略')!.click())
    const [url, init] = fetchMock.mock.calls[1]
    expect([url, init?.method, JSON.parse(String(init?.body))]).toEqual([
      meetPath + '/pull/one-rm-prompt', 'POST', { action: 'dismiss' },
    ])
    expect(button('忽略')).toBeUndefined()
    expect(document.body.textContent).toContain('S 240 / B 100 / D 270')
    act(() => root.render(null))
    fetchMock.mockResolvedValueOnce(Response.json({ ...mixedResults, one_rm_prompt: null }))
    await showRail()
    expect(button('忽略')).toBeUndefined()
    expect(document.body.textContent).toContain(meet.name)
  })

  it.each([200, 404])('C3 quietly hides the entire meet section for an empty or unavailable list (HTTP %i)', async (status) => {
    fetchMock.mockResolvedValueOnce(Response.json({ items: [], one_rm_prompt: null }, { status }))
    await showRail()
    expect(fetchMock).toHaveBeenCalledWith(meetPath, expect.objectContaining({ method: 'GET' }))
    expect(document.body.textContent).not.toContain('比赛成绩')
    expect(button('采纳')).toBeUndefined()
    expect(document.body.querySelector('[role="alert"]')).toBeNull()
    expect(document.body.textContent).toContain('S 240 / B 100 / D 270')
  })

  it('keeps the prompt after a failed adoption and hides the section if the write endpoint is unavailable', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ items, one_rm_prompt: prompt }))
    await showRail()
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 500 }))
    await act(async () => button('采纳')!.click())
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('处理失败')
    expect(document.body.textContent).toContain('S 240 / B 100 / D 270')
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 404 }))
    await act(async () => button('采纳')!.click())
    expect(document.body.textContent).not.toContain('比赛成绩')
    expect(document.body.querySelector('[role="alert"]')).toBeNull()
  })

  it('waits for a pending decision before reloading the same student’s history', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ items, one_rm_prompt: prompt }))
    await showRail()
    let complete!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
    act(() => button('忽略')!.click())
    act(() => root.render(null))
    fetchMock.mockResolvedValueOnce(Response.json({ items, one_rm_prompt: null }))
    await showRail()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await act(async () => complete(Response.json({ one_rm: null })))
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(document.body.textContent).toContain(meet.name)
    expect(button('忽略')).toBeUndefined()
  })

})
