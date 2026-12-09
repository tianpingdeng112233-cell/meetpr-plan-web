import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { PlanEditor } from './PlanEditor'
import { relabelWeeksForStartDate } from './mapping'
import type { ExerciseRow, Week } from './types'
import type { CoachStudent, ExerciseStatsOverview, StudentOnboardingProfile } from '../../api/types'

// Spec 042 §7 seams 2–3: real PlanEditor, API mocked at the fetch boundary. All data is fictional.
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root, host: HTMLDivElement
let requests: { url: string; method: string }[]

const row = (id: string, fields: Partial<ExerciseRow>): ExerciseRow => ({ id, serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
  exerciseId: 'sumo', name: '相扑硬拉', ku: true, custom: false, isMain: true, aux: false, reps: '3', mode: 'kg',
  boxes: Array.from({ length: 3 }, () => ({ val: '200', empty: false })), note: '', ...fields })
const weeks: Week[] = relabelWeeksForStartDate([{ num: 1, num2: '01', range: '', isCurrent: false, vol: '', days: [
  { dow: 0, dowLabel: '', dateLabel: '', rest: false, rows: [
    row('sumo-row', {}),
    row('bench-row', { exerciseId: 'bench', name: '竞技卧推' }),
    row('loose-row', { exerciseId: null, name: '手写动作', ku: false }),
    row('logged-row', { exerciseId: 'row', name: '杠铃划船', isMain: false, aux: true, hasLogs: true }),
  ] },
  { dow: 2, dowLabel: '', dateLabel: '', rest: false, rows: [row('other-day', { exerciseId: 'bench', name: '竞技卧推' })] },
] }], '2026-10-19')
const student = (fields: Partial<CoachStudent> = {}) => ({ id: 'student', display_name: '林一', alias: null, status: 'active', evaluation: null,
  bond_status: 'active', service_until: null, ended_at: null, ...fields }) as CoachStudent
const profile = { gender: 'male', training_years: 3, training_days: [1, 3, 5], squat_stance: 'low_bar', deadlift_style: 'sumo', bench_grip: 'standard',
  squat_1rm_kg: '150', bench_1rm_kg: '105', deadlift_1rm_kg: '190', injury_areas: [], injury_notes: '', is_competing: false,
  competition_date: null, target_weight_class: null, note_to_coach: '' } as unknown as StudentOnboardingProfile
const overview = { exercises: [], one_rm: { squat: '150', bench: '105', deadlift: '190' },
  e1rm: { squat: { value: '148.50', computed_at: '2026-11-25' }, bench: { value: '104.00', computed_at: '2026-11-25' }, deadlift: { value: '142.50', computed_at: '2026-11-25' } },
  last_trained_at: null, recent_4w: { trained_days: 0, total_planned_days: 0, completion_rate: 0 } } as ExerciseStatsOverview
const session = { date: '2026-11-25', sets: [{ set_index: 0, weight_kg: '200', reps: 3, rpe: '8', completed: true, failed: false, assumed: false, has_video: true, video_id: 'clip' }] }

let changes: unknown[]
function Harness({ initialOpen = true, initialStudent = student() }: { initialOpen?: boolean; initialStudent?: CoachStudent }) {
  const [open, setOpen] = useState(initialOpen)
  const [current, setCurrent] = useState(initialStudent)
  return <PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName={current.alias ?? current.display_name} planName="Block" planStartDate="2026-10-19"
    student={current} onStudentChanged={patch => { changes.push(patch); setCurrent(value => ({ ...value, ...patch })) }}
    onboardingProfile={profile} exerciseStatsOverview={overview}
    communicationOpen={open} onCommunicationOpenChange={setOpen}
    renderCommunication={() => <textarea aria-label="draft" className="draft" defaultValue="" />} />
}

beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) })
  requests = []; changes = []
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    requests.push({ url, method: init?.method ?? 'GET' })
    const body = url.includes('/uploads/') ? { url: '/clip.mp4' }
      : url.includes('exercise-stats') ? { recent_sessions: [session], recent_bricks: [{ ...session, plan_exercise_id: 'pe', prescribed: { sets: 1, reps: 3 }, planned_sets: [] }], rep_prs: [], by_set_count: {}, e1rm: null }
      : url.includes('/alias') ? { alias: '小林' } : {}
    return new Response(JSON.stringify(body), { status: 200 })
  }))
})
afterEach(() => { act(() => root.unmount()); host.remove(); document.querySelectorAll('.student-profile-card,.student-unbind-overlay').forEach(el => el.remove()); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const click = async (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await Promise.resolve() })
const escape = async (target: Element = document.activeElement ?? document.body) => act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
const tab = (name: '沟通' | '历史') => [...host.querySelectorAll<HTMLButtonElement>('.communication-head button')].find(el => el.textContent === name)!
const activeTab = () => tab('历史').getAttribute('aria-pressed') === 'true' ? '历史' : '沟通'
const railOpen = () => !host.querySelector('[data-block-history]')!.classList.contains('collapsed')
const openDay = async (dow = 0) => click(host.querySelectorAll('[data-block-week="1"]')[dow === 0 ? 0 : 2])
const focusRow = async (rowId: string, column = 'reps') => {
  const input = host.querySelector<HTMLInputElement>(`[data-rowid="${rowId}"] [data-c="${column}"] input`)!
  await act(async () => { input.focus(); input.dispatchEvent(new FocusEvent('focusin', { bubbles: true })) })
  return input
}
const closeDay = async () => { for (let i = 0; i < 4 && host.querySelector('.daygrid'); i += 1) await escape(host.querySelector('.daygrid input') ?? document.body) }
const card = () => document.querySelector<HTMLElement>('.student-profile-card')
const trigger = () => host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!
const cardButton = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.student-profile-card button, .student-unbind-dialog button')].find(el => el.textContent === text)

it('042 §3.1/§3.6 switches to history when an exercise row gets the cursor, without moving the cursor or the draft', async () => {
  await act(async () => root.render(<Harness />))
  expect(activeTab()).toBe('沟通')
  expect(host.querySelector('[data-block-history]')!.textContent).toContain('还没选动作')
  const draft = host.querySelector<HTMLTextAreaElement>('textarea.draft')!
  await act(async () => { draft.value = '下周减量'; draft.dispatchEvent(new Event('input', { bubbles: true })) })
  await openDay()
  const input = await focusRow('sumo-row')
  expect(activeTab()).toBe('历史')
  expect(document.activeElement).toBe(input)
  expect(host.querySelector('.communication-history .history-breadcrumbs')?.textContent).toContain('相扑硬拉')
  await focusRow('bench-row')
  expect(host.querySelector('.communication-history .history-breadcrumbs')?.textContent).toContain('竞技卧推')
  // §3.1: an unbound row does not trigger, and the history keeps the last exercise.
  await click(tab('沟通'))
  await closeDay(); await openDay()
  await focusRow('loose-row', 'name')
  expect(activeTab()).toBe('沟通')
  await click(tab('历史'))
  expect(host.querySelector('.communication-history .history-breadcrumbs')?.textContent).toContain('竞技卧推')
  await click(tab('沟通'))
  expect(host.querySelector<HTMLTextAreaElement>('textarea.draft')!.value).toBe('下周减量')
})

it('042 §3.2 expands a collapsed rail to history', async () => {
  await act(async () => root.render(<Harness initialOpen={false} />))
  expect(railOpen()).toBe(false)
  await openDay()
  await focusRow('sumo-row')
  expect(railOpen()).toBe(true)
  expect(activeTab()).toBe('历史')
})

it('042 §3.4 respects the coach choosing communication or collapsing until the day card closes', async () => {
  await act(async () => root.render(<Harness />))
  await openDay()
  await focusRow('sumo-row')
  expect(activeTab()).toBe('历史')
  await click(tab('沟通'))
  await focusRow('bench-row')
  expect(activeTab()).toBe('沟通')
  await closeDay()
  await openDay()
  await focusRow('sumo-row')
  expect(activeTab()).toBe('历史')
  // Collapsing by hand holds the same way.
  await click(host.querySelector('[aria-label="收起侧栏"]')!)
  expect(railOpen()).toBe(false)
  await focusRow('bench-row')
  expect(railOpen()).toBe(false)
  await closeDay()
  await openDay()
  await focusRow('bench-row')
  expect(railOpen()).toBe(true)
  expect(activeTab()).toBe('历史')
})

it('042 §3.3/§3.5 returns to communication for a video and when the day card closes, and does not switch under a floating video', async () => {
  await act(async () => root.render(<Harness />))
  await openDay()
  await focusRow('sumo-row')
  expect(activeTab()).toBe('历史')
  await click(host.querySelector('.communication-history .history-video button')!)
  expect(host.querySelector('[role="dialog"][aria-label="训练视频"]')).not.toBeNull()
  expect(activeTab()).toBe('沟通')
  await focusRow('bench-row')
  expect(activeTab()).toBe('沟通')
  await click(host.querySelector('[aria-label="关闭播放"]')!)
  expect(host.querySelector('[role="dialog"][aria-label="训练视频"]')).toBeNull()
  await focusRow('sumo-row')
  expect(activeTab()).toBe('历史')
  await closeDay()
  expect(activeTab()).toBe('沟通')
  await click(tab('历史'))
  expect(host.querySelector('.communication-history .history-breadcrumbs')?.textContent).toContain('相扑硬拉')
})

it('042 §1 opens the profile card from the student name and closes it by toggle, outside click and Escape only', async () => {
  const style = document.createElement('style'); style.textContent = readFileSync('src/features/plan-editor/components/block-history.css', 'utf8')
  document.head.append(style)
  try {
    await act(async () => root.render(<Harness />))
    expect(trigger().textContent).toContain('▾')
    expect(host.querySelector('[data-block-history]')!.textContent).not.toContain('解绑')
    await click(trigger())
    const opened = card()!
    expect(opened.getAttribute('role')).toBe('dialog')
    expect(opened.textContent).toContain('林一')
    expect(opened.textContent).toContain('S 150 / B 105 / D 190')
    expect(opened.textContent).toContain('148.5')
    expect(opened.textContent).not.toContain('备注只有你看得到')
    expect(cardButton('解绑')).toBeDefined()
    // §1.4: one pill style for the three edit buttons.
    for (const label of ['修改学员备注', '设置服务期']) {
      const pill = cardButton(label)!
      expect(getComputedStyle(pill).borderRadius).toBe('999px')
      expect(getComputedStyle(pill).whiteSpace).toBe('nowrap')
    }
    await click(trigger())
    expect(card()).toBeNull()
    await click(trigger())
    await click(document.body)
    expect(card()).toBeNull()
    // Escape closes only the card, not the open day card.
    await openDay()
    await focusRow('sumo-row')
    // A real click moves focus to the name button, so Escape starts there.
    await act(async () => trigger().focus())
    await click(trigger())
    expect(card()).not.toBeNull()
    await escape()
    expect(card()).toBeNull()
    expect(host.querySelector('.daygrid')).not.toBeNull()
  } finally { style.remove() }
})

it('042 §1 edits the alias and the service term from the card', async () => {
  await act(async () => root.render(<Harness initialStudent={student({ service_until: '2027-01-31' })} />))
  await click(trigger())
  expect(cardButton('修改')).toBeDefined()
  await click(cardButton('修改学员备注')!)
  expect(card()!.textContent).toContain('备注只有你看得到，学员 App 里的名字不变')
  const input = card()!.querySelector<HTMLInputElement>('.student-alias-form input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '小林')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => { card()!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(changes).toContainEqual({ id: 'student', alias: '小林' })
  expect(trigger().textContent).toContain('小林')
  expect(card()!.textContent).not.toContain('备注只有你看得到')
  await click(cardButton('修改')!)
  expect(card()!.querySelector('input[type=date]')).not.toBeNull()
})

it('042 §1.3.5/§1.5 unbinds through the confirmation, closes the card and reopens it read-only', async () => {
  await act(async () => root.render(<Harness />))
  await click(trigger())
  await click(cardButton('解绑')!)
  expect(document.querySelector('.student-unbind-dialog')).not.toBeNull()
  expect(card()).not.toBeNull()
  await act(async () => { cardButton('确认解绑')!.click(); await Promise.resolve() })
  await act(async () => { await Promise.resolve() })
  expect(requests.some(request => request.url.includes('/coach/students/student/unbind') && request.method === 'POST')).toBe(true)
  expect(changes).toContainEqual(expect.objectContaining({ id: 'student', bond_status: 'ended' }))
  expect(card()).toBeNull()
  await click(trigger())
  expect(card()!.textContent).toContain('已解绑 · ')
  expect(cardButton('解绑')).toBeUndefined()
  expect(cardButton('修改学员备注')!.disabled).toBe(true)
  expect(cardButton('设置服务期')).toBeUndefined()
})

it('042 §3.1/§6.20 a logged (locked) row also brings up its history when clicked', async () => {
  await act(async () => root.render(<Harness />))
  await openDay()
  const cell = host.querySelector('[data-rowid="logged-row"] [data-c="name"]')!
  expect(cell.querySelector('input')!.disabled).toBe(true)
  await click(cell)
  expect(activeTab()).toBe('历史')
  expect(host.querySelector('.communication-history .history-breadcrumbs')?.textContent).toContain('杠铃划船')
})
