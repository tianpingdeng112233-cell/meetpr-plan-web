import { ExerciseIndex } from './exerciseIndex'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TemplateEditor } from './TemplateEditor'
import { planTemplates } from '../../api/planTemplates'
import { templateContent } from './planTemplates'
import { PlanEditor } from './PlanEditor'
import { blockWeeks, openBlockDay, blockKey } from './blockGridTestUtils'
import type { ExerciseRow, ExerciseSegment } from './types'
import type { StudentSetLog } from '../../api/types'
import { resolveLocale, setLocale } from '../../i18n/locale'

const api = vi.hoisted(() => ({ logs: vi.fn(), stats: vi.fn() }))
vi.mock('../../api/coach', () => ({ getStudentSetLogs: api.logs, getExerciseStats: api.stats }))
let host: HTMLDivElement, root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  api.logs.mockResolvedValue([])
  api.stats.mockResolvedValue({ recent_sessions: [] })
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.useRealTimers() })

async function open(count: number, locked = false, onSave = vi.fn(), patch: Partial<ExerciseRow> = {}) {
  const weeks = blockWeeks([[0]])
  Object.assign(weeks[0].days[0].rows[0], {
    serverRowId: 'exercise', hasLogs: locked, boxes: Array.from({ length: count }, () => ({ val: '120', empty: false })),
    intensity: { mode: 'rpe', value: '8', high: '' }, ...patch,
  })
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentId="student" studentName="A"
    planName="Block" weeksCount={1} planStartDate="2026-10-19" onSave={onSave} />))
  return openBlockDay(host)
}

it('keeps English day-card options and per-set toggles compact', async () => {
  const previousLocale = resolveLocale()
  setLocale('en')
  vi.stubEnv('VITE_FREE_WEIGHT_ENABLED', 'true')
  try {
    const card = await open(4)
    const labels = card.querySelectorAll('.set-controls :is(option,button)')
    expect([...labels].some(el => el.textContent === 'Set −kg')).toBe(true)
    expect([...labels].filter(el => el.textContent !== 'Set −kg' && (el.textContent ?? '').length > (el.tagName === 'OPTION' ? 9 : 6))
      .map(el => el.textContent)).toEqual([])
  } finally {
    setLocale(previousLocale)
    vi.unstubAllEnvs()
  }
})

it('switches either prescription independently and spans the unified value across planned columns', async () => {
  const card = await open(4)
  const inputs = (field: string) => card.querySelectorAll<HTMLInputElement>(`[data-guard-field="${field}"]`)
  const toggles = () => card.querySelectorAll<HTMLButtonElement>('.set-table button[aria-pressed]')
  expect(inputs('weight')).toHaveLength(1)
  expect(inputs('intensity')).toHaveLength(1)
  expect(toggles()).toHaveLength(2)
  act(() => toggles()[0].click())
  expect(toggles()[0].getAttribute('aria-pressed')).toBe('true')
  expect(inputs('intensity')).toHaveLength(4)
  expect(inputs('weight')[0].style.gridColumn).toBe('span 4')
  act(() => toggles()[1].click())
  act(() => toggles()[0].click())
  expect(inputs('weight')).toHaveLength(4)
  expect(inputs('intensity')[0].style.gridColumn).toBe('span 4')
})

it('continues the seventh through twelfth set in a second numbered band', async () => {
  const card = await open(12)
  act(() => card.querySelector<HTMLButtonElement>('[title="切换为逐组强度值"]')!.click())
  const bands = card.querySelectorAll('.set-band')
  expect(bands).toHaveLength(2)
  expect(bands[1].querySelector('.set-numbers')?.textContent).toBe('789101112')
  expect(bands[1].querySelectorAll('[data-guard-field="intensity"]')).toHaveLength(6)
  expect(bands[1].querySelector('[data-c="weight"]')).toBeNull()
})

it('aligns sparse actual efforts and loads with the prescription and +1 column on a locked row', async () => {
  api.logs.mockResolvedValue([1, 2].map(set_index => ({ plan_exercise_id: 'exercise', set_index,
    weight_kg: '120', reps: 3, completed: true, rpe: '8' } as StudentSetLog)))
  const card = await open(2, true)
  expect(card.querySelector('.set-numbers')?.textContent).toBe('12+1')
  expect(card.querySelectorAll('[data-actuals]')).toHaveLength(1)
  const slots = card.querySelector('[data-actuals]')!.children
  expect(Array.from(slots, slot => slot.textContent)).toEqual(['实际', '', '120×3@8', '120×3@8'])
  expect(card.querySelector('.exrow :is(input,select,textarea,button):enabled')).toBeNull()
})

it('shows each band’s actuals without empty prescription rows on a locked exercise', async () => {
  api.logs.mockResolvedValue([
    { set_index: 0, weight_kg: '10', reps: 8, actual_rir: '2' },
    { set_index: 1, weight_kg: null, reps: 7, rpe: '7.5' },
    { set_index: 6, weight_kg: null, reps: 8, coach_rpe: '9' },
  ].map(set => ({ ...set, plan_exercise_id: 'exercise', completed: true })))
  const card = await open(7, true, vi.fn(), { intensity: null, reps: '8',
    boxes: Array.from({ length: 7 }, () => ({ val: '', empty: true })) })
  const table = card.querySelector('.set-table')!
  expect(table.querySelector('[data-c="int"], [data-c="weight"]')).toBeNull()
  expect(Array.from(table.querySelectorAll('.actual-tag'), tag => tag.textContent)).toEqual(['实际', '实际'])
  expect(Array.from(table.querySelectorAll('.actual-chip'), chip => chip.textContent)).toEqual(['10×8@2', '×7@7.5', '×8'])
  expect(table.querySelector('.tone-off')?.textContent).toBe('×7@7.5')
})

it('keeps both empty prescription selectors available on editable exercises', async () => {
  const card = await open(1, false, vi.fn(), { intensity: null, boxes: [{ val: '', empty: true }] })
  expect(card.querySelector('[data-c="int"] select:enabled')).not.toBeNull()
  expect(card.querySelector('[data-c="weight"] select:enabled')).not.toBeNull()
})

it('opens, focuses and closes a saved prescription without marking it dirty or autosaving', async () => {
  vi.useFakeTimers()
  const save = vi.fn()
  const card = await open(4, false, save)
  act(() => card.querySelector<HTMLInputElement>('[data-guard-field="weight"]')!.focus())
  await blockKey('Escape')
  expect(host.querySelector('.is-editing')).toBeNull()
  await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
  expect(host.textContent).not.toContain('有未推送修改')
  expect(save).not.toHaveBeenCalled()
})

function change(field: HTMLInputElement | HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

it('keeps per-set weights when the current weight option is picked again, and merges the first nonempty slot on toggle', async () => {
  const card = await open(3, false, vi.fn(), {
    weightMode: 'per_set', boxes: ['', '110', '120'].map(val => ({ val, empty: !val })),
  })
  const mode = card.querySelector<HTMLSelectElement>('[data-c="weight"] select')!
  const weights = () => [...card.querySelectorAll<HTMLInputElement>('[data-guard-field="weight"]')].map(input => input.value)
  change(mode, 'fixed_weight')
  expect(weights()).toEqual(['', '110', '120'])
  act(() => card.querySelector<HTMLButtonElement>('.weight-mode-toggle')!.click())
  expect(weights()).toEqual(['110'])
  act(() => card.querySelector<HTMLButtonElement>('.weight-mode-toggle')!.click())
  expect(weights()).toEqual(['110', '110', '110'])
  change(mode, 'none')
  expect(weights()).toEqual([])
  expect(card.querySelector('.weight-mode-toggle')).toBeNull()
  change(mode, 'fixed_weight')
  expect(weights()).toEqual([''])
})

it.each(['uniform', 'per_set'] as const)('keeps the empty %s weight choice local until a value is entered', async weightMode => {
  vi.useFakeTimers()
  const save = vi.fn()
  const card = await open(3, false, save, { weightMode, boxes: Array.from({ length: 3 }, () => ({ val: '', empty: true })) })
  const option = card.querySelector<HTMLSelectElement>('[data-c="weight"] select')!
  expect(option.value).toBe('none')
  change(option, 'fixed_weight')
  expect(card.querySelectorAll('[data-guard-field="weight"]')).toHaveLength(1)
  expect(card.querySelector('.weight-mode-toggle')?.getAttribute('aria-pressed')).toBe('false')
  await blockKey('Escape')
  await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
  expect(save).not.toHaveBeenCalled()
  const reopened = openBlockDay(host)
  expect(reopened.querySelector<HTMLSelectElement>('[data-c="weight"] select')?.value).toBe('none')
})

it('retains the first four per-set values when twelve sets shrink, then extends from the last surviving set', async () => {
  const values = Array.from({ length: 12 }, (_, index) => ({ val: String(100 + index), empty: false }))
  const card = await open(12, false, vi.fn(), { weightMode: 'per_set', boxes: values })
  const count = card.querySelector<HTMLInputElement>('[data-c="sets"] input')!
  const weights = () => [...card.querySelectorAll<HTMLInputElement>('[data-guard-field="weight"]')].map(input => input.value)
  change(count, '4')
  expect(weights()).toEqual(['100', '101', '102', '103'])
  expect(card.querySelectorAll('.set-band')).toHaveLength(1)
  change(count, '7')
  expect(weights()).toEqual(['100', '101', '102', '103', '103', '103', '103'])
  expect(card.querySelectorAll('.set-band')).toHaveLength(2)
})

it('preserves the selected percentage through all references and clears it on a type change', async () => {
  const card = await open(3, false, vi.fn(), {
    intensity: { mode: 'pct', value: '72.5', high: '' },
    intensityMode: 'per_set', intensityBoxes: ['72.5', '75', '80'].map(val => ({ val, empty: false })),
  })
  const select = card.querySelector<HTMLSelectElement>('[aria-label="强度类型"]')!
  const values = () => [...card.querySelectorAll<HTMLInputElement>('[data-guard-field="intensity"]')].map(input => input.value)
  for (const anchor of ['e1rm', 'top_set', 'one_rm']) {
    change(select, anchor)
    expect(select.value).toBe(anchor)
    expect(values()).toEqual(['72.5', '75', '80'])
  }
  change(select, 'rpe')
  expect(values()).toEqual([''])
})

it('opens a historical day with its filled section only and no prescription editing affordances', async () => {
  const weeks = blockWeeks([[0]])
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Past" readOnly />))
  const card = openBlockDay(host)
  expect(card.querySelectorAll('.tierhead')).toHaveLength(1)
  expect(card.querySelector('.rowdrag,.rowdel,[data-add-tier],.day-shift-action')).toBeNull()
  expect(card.querySelector('.exrow :is(input,textarea,button,select):enabled')).toBeNull()
  expect(card.querySelector('.block-edit-date button:disabled')).not.toBeNull()
  act(() => card.querySelector<HTMLButtonElement>('.block-edit-actions button')!.click())
  expect(host.querySelector('.is-editing')).toBeNull()
})

it('marks a shared intensity and weight spanning several planned sets as one merged cell, and only then', async () => {
  // Three planned sets plus one extra the student added: the merged cell covers the planned three only.
  api.logs.mockResolvedValue([0, 1, 2, 3].map(set_index => ({ plan_exercise_id: 'exercise', set_index,
    weight_kg: '120', reps: 3, completed: true, rpe: '8' } as StudentSetLog)))
  const card = await open(3, true)
  const shared = (field: string) => card.querySelector<HTMLInputElement>(`[data-guard-field="${field}"]`)!
  expect(shared('intensity').style.gridColumn).toBe('span 3')
  expect(shared('intensity').dataset.uniform).toBe('true')
  expect(shared('weight').dataset.uniform).toBe('true')
  act(() => root.unmount()); root = createRoot(host)
  const single = await open(1, true)
  expect(single.querySelector<HTMLInputElement>('[data-guard-field="weight"]')!.dataset.uniform).toBeUndefined()
})

it('sizes logged per-set columns from the actual chips while both prescription inputs fit their tracks', async () => {
  const boxes = Array.from({ length: 6 }, () => ({ val: '8', empty: false }))
  api.logs.mockResolvedValue(boxes.map((_, set_index) => ({ plan_exercise_id: 'exercise', set_index,
    weight_kg: '172.5', reps: 3, completed: true, rpe: '8.5' })))
  const card = await open(6, true, vi.fn(), { intensityMode: 'per_set', intensityBoxes: boxes, weightMode: 'per_set' })
  const band = card.querySelector<HTMLElement>('.set-band')!
  expect(band.querySelectorAll('input[data-guard-field="intensity"]')).toHaveLength(6)
  expect(band.querySelectorAll('input[data-guard-field="weight"]')).toHaveLength(6)
  expect(band.querySelector('.actual-chip')?.textContent).toBe('172.5×3@8.5')
  expect(band.style.gridTemplateColumns).toContain('repeat(6, min-content)')
})

it('058 adds a 3×5 back-off, edits it independently and deletes only the chosen prescription', async () => {
  const card = await open(1, false, vi.fn(), { boxes: [{ val: '', empty: true }] })
  const add = [...card.querySelectorAll('button')].find(b => b.textContent === '＋ 退让组')
  expect(add).toBeDefined()
  act(() => add!.click())
  expect([...card.querySelectorAll<HTMLInputElement>('[data-c=sets] input')].map(i => i.value)).toEqual(['1', '3'])
  const reps = card.querySelectorAll<HTMLInputElement>('[data-c=reps] input')
  expect([...reps].map(i => i.value)).toEqual(['3', '5'])
  expect(card.querySelectorAll<HTMLSelectElement>('[data-c=int] select')[1].value).toBe('top_set')
  expect(card.querySelectorAll<HTMLSelectElement>('[data-c=weight] select')[1].value).toBe('none')
  change(reps[1], '4')
  act(() => add!.click())
  const remove = card.querySelectorAll<HTMLButtonElement>('[aria-label="删除退让组"]')
  expect(remove).toHaveLength(2)
  act(() => remove[1].click())
  expect([...card.querySelectorAll<HTMLInputElement>('[data-c=reps] input')].map(i => i.value)).toEqual(['3', '4'])
})

it('058 clears percentage in both directions, validates per-set drops and keeps RPE', async () => {
  const card = await open(1, false, vi.fn(), { boxes: [{ val: '', empty: true }] })
  act(() => card.querySelector<HTMLButtonElement>('.add-backoff')!.click())
  const effort = card.querySelectorAll<HTMLSelectElement>('[data-c=int] select')[1]
  const weight = card.querySelectorAll<HTMLSelectElement>('[data-c=weight] select')[1]
  const drops = () => card.querySelectorAll<HTMLInputElement>('[data-guard-field=weight]')
  change(weight, 'top_set_drop')
  expect(effort.value).toBe('')
  await blockKey('Enter')
  expect(weight.selectedOptions[0].textContent).toBe('参照组 −kg')
  change(drops()[0], '10')
  change(effort, 'rpe')
  change(card.querySelectorAll<HTMLInputElement>('[data-guard-field=intensity]')[1], '7')
  act(() => card.querySelector<HTMLButtonElement>('.weight-mode-toggle')!.click())
  expect([...drops()].map(el => el.value)).toEqual(['10','10','10'])
  for (const bad of ['0','0.25','200.5']) {
    change(drops()[1], bad)
    expect(drops()[1].getAttribute('aria-invalid')).toBe('true')
  }
  change(drops()[1], '15')
  change(drops()[2], '20')
  expect(host.textContent).not.toContain('处待核对')
  await blockKey('Escape')
  expect(host.querySelector('.block-brick code')!.textContent).toBe('1×3 @8\n3×5 @7 −10/15/20 第 1 组')
  const reopened = openBlockDay(host)
  const select = reopened.querySelectorAll<HTMLSelectElement>('[data-c=int] select')[1]
  change(select, 'e1rm')
  expect(reopened.querySelectorAll<HTMLSelectElement>('[data-c=weight] select')[1].value).toBe('none')
  expect(drops()).toHaveLength(0)
})

it('058 flags only missing top sets, counts a row once and still publishes', async () => {
  const weeks = blockWeeks([[0]], 4)
  const [top, legacy, orphan, drop] = weeks[0].days[0].rows
  for (const lift of [legacy, orphan]) Object.assign(lift, { intensity: { mode: 'pct', value: '90', high: '' },
    pctAnchor: 'top_set', boxes: [{ val: '', empty: true }] })
  Object.assign(legacy, { exerciseId: top.exerciseId, name: top.name })
  Object.assign(drop, { topSetDrop: true, boxes: [{ val: '10', empty: false }] })
  const publish = vi.fn()
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block"
    onSave={vi.fn(async () => ({ weeks, skippedRows: 0, degradedRows: 0, changedDays: 0 }))} onPublish={publish} />))
  expect(host.textContent).toContain('2 处待核对')
  expect(host.querySelectorAll('.block-brick [title="前面没有顶组"]')).toHaveLength(2)
  const card = openBlockDay(host)
  expect([...card.querySelectorAll('.exrow')].map(el => el.querySelector('.row-mark')?.textContent)).toEqual(['✓','✓','!','!'])
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === '发布给学员')!.click())
  expect(publish).toHaveBeenCalledOnce()
})

it('058 aligns actuals by original set number and appends extras only to the final locked back-off', async () => {
  api.logs.mockResolvedValue([0, 1, 3, 4].map(set_index => ({ plan_exercise_id: 'exercise', set_index,
    weight_kg: set_index ? '190' : '200', reps: set_index ? 5 : 3, completed: true, rpe: set_index ? '7' : '8' })))
  const card = await open(1, true, vi.fn(), { backoffs: [{
    mode: 'kg', reps: '5', topSetDrop: true, boxes: Array(3).fill({ val: '10', empty: false }),
  }] })
  const lines = card.querySelectorAll('[data-actuals]')
  expect([...lines].map(line => [...line.children].map(el => el.textContent))).toEqual([
    ['实际', '200×3@8'], ['实际', '190×5@7', '', '190×5@7', '190×5@7'],
  ])
  expect(card.querySelectorAll('.set-table')[1].querySelector('.set-numbers')?.textContent).toBe('234+1')
  expect(card.querySelector('.exrow :is(input,select,textarea,button):enabled')).toBeNull()
})

async function editTemplateBackoff(part: ExerciseSegment) {
  vi.useFakeTimers()
  const weeks = blockWeeks([[0]])
  Object.assign(weeks[0].days[0].rows[0], { intensity: { mode: 'rpe', value: '8', high: '' }, backoffs: [part] })
  const template = { name: 'A', id: 'a', weeks_count: 1, created_at: '', updated_at: 'v1', content: templateContent(weeks) }
  const update = vi.spyOn(planTemplates, 'update').mockResolvedValue(template)
  await act(async () => root.render(<TemplateEditor template={template} isNew={false} student="A" index={null}
    catalog={new Map()} onDone={() => {}} />))
  const card = openBlockDay(host)
  const backoff = card.querySelectorAll('.prescription-part')[1]
  const effort = backoff.querySelector<HTMLSelectElement>('[data-c=int] select')!
  return { backoff, effort, update }
}

it('058 holds incomplete template edits and lets an RPE back-off switch back to a relative load', async () => {
  const { backoff, effort, update } = await editTemplateBackoff(
    { mode: 'kg', reps: '5', boxes: [{ val: '', empty: true }], pctAnchor: 'top_set', intensity: { mode: 'pct', value: '90', high: '' } },
  )
  change(backoff.querySelector<HTMLInputElement>('[data-guard-field=intensity]')!, '')
  await act(async () => { await vi.advanceTimersByTimeAsync(900) })
  expect(update).not.toHaveBeenCalled()
  change(effort, 'rpe')
  expect([...effort.options].map(o => o.value)).toContain('top_set')
  change(backoff.querySelector<HTMLInputElement>('[data-guard-field=intensity]')!, '7')
  change(backoff.querySelector<HTMLSelectElement>('[data-c=weight] select')!, 'top_set_drop')
  await act(async () => { await vi.advanceTimersByTimeAsync(900) })
  expect(update).not.toHaveBeenCalled()
  change(backoff.querySelector<HTMLInputElement>('[data-guard-field=weight]')!, '10')
  await act(async () => { await vi.advanceTimersByTimeAsync(900) })
  expect(update.mock.calls[0][1].content.weeks[0].days[0].exercises[0].sets[1])
    .toMatchObject({ load_mode: 'free_weight', target_rpe: 7, top_set_drop_kg: 10 })
})

it('058 shows the opaque marker only for hidden settings, including those after the top set', async () => {
  const base = { target_reps_max: null, set_type: 'working' as const, rest_seconds: null, coach_note: null }
  const sets = [{ ...base, set_number: 1, target_reps: 3 }, { ...base, set_number: 2, target_reps: 5 }]
  const weeks = blockWeeks([[0]], 2)
  for (const [i, lift] of weeks[0].days[0].rows.entries()) {
    lift.backoffs = [{ mode: 'kg', reps: '5', topSetDrop: true, boxes: [{ val: '10', empty: false }] }]
    lift.opaqueSets = i ? [sets[0], { ...sets[1], rest_seconds: 60 }] : sets
  }
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block" />))
  const card = openBlockDay(host)
  expect([...card.querySelectorAll('.exrow')].map(el => !!el.querySelector('.opaque-set'))).toEqual([false, true])
})

it('058 shows every relative prescription in the template overview', async () => {
  const weeks = blockWeeks([[0]])
  Object.assign(weeks[0].days[0].rows[0], { intensity: { mode: 'rpe', value: '8', high: '' }, backoffs: [
    { mode: 'kg', reps: '5', boxes: [{ val: '', empty: true }], pctAnchor: 'top_set', intensity: { mode: 'pct', value: '90', high: '' } },
    { mode: 'kg', reps: '4', boxes: [{ val: '10', empty: false }], topSetDrop: true, intensity: { mode: 'rpe', value: '7', high: '' } },
  ] })
  const template = { name: 'A', id: 'a', weeks_count: 1, created_at: '', updated_at: 'v1', content: templateContent(weeks) }
  vi.spyOn(planTemplates, 'list').mockResolvedValue([{ ...template, training_days: [[true]] }])
  vi.spyOn(planTemplates, 'get').mockResolvedValue(template)
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A"
    planName="Base" onEditTemplate={() => {}} renderCommunication={() => null} />))
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === '模板')!.click())
  await act(async () => host.querySelector<HTMLButtonElement>('.template-card-pick')!.click())
  expect(document.querySelector('.template-overview-row code')?.textContent).toBe('1×3 @8\n1×5 90%顶组\n1×4 @7 顶组−10')
})

it('058 keeps the top-set anchor when changing a free-weight template back-off to a percentage', async () => {
  const { backoff, effort, update } = await editTemplateBackoff(
    { mode: 'kg', reps: '5', boxes: [{ val: '', empty: true }], weightMode: 'free_weight' },
  )
  change(effort, 'top_set')
  change(backoff.querySelector<HTMLInputElement>('[data-guard-field=intensity]')!, '90')
  await act(async () => { await vi.advanceTimersByTimeAsync(900) })
  expect(update.mock.calls[0][1].content.weeks[0].days[0].exercises[0].sets[1])
    .toMatchObject({ load_mode: 'pct', target_pct: 90, pct_anchor: 'top_set' })
})

it('058 retains a template review flag until a back-off with stripped RIR is filled', async () => {
  const { backoff, effort, update } = await editTemplateBackoff({
    mode: 'kg', reps: '5', topSetDrop: true, boxes: [{ val: '10', empty: false }],
    intensity: { mode: 'rir', value: '2', high: '' },
  })
  change(backoff.querySelector<HTMLInputElement>('[data-guard-field=reps]')!, '6')
  await act(async () => { await vi.advanceTimersByTimeAsync(900) })
  expect(update.mock.calls[0][1].content.weeks[0].days[0].exercises[0].needs_review).toBe(true)
  change(effort, 'rpe')
  change(backoff.querySelector<HTMLInputElement>('[data-guard-field=intensity]')!, '7')
  await act(async () => { await vi.advanceTimersByTimeAsync(900) })
  expect(update.mock.calls[1][1].content.weeks[0].days[0].exercises[0].needs_review).toBe(false)
})

it('137 labels recorded bodyweight loads on previous-day reference buttons and keeps missing set numbers', async () => {
  const weeks = blockWeeks([[0], [0]], 2)
  const edited = weeks[1].days[0].rows[1]
  Object.assign(weeks[0].days[0].rows[1], { exerciseId: edited.exerciseId, hasLogs: true, serverRowId: 'logged',
    mode: 'bodyweight', boxes: [0, 1, 2].map(() => ({ val: '', empty: true })) })
  api.logs.mockResolvedValue([null, '10.00'].map((weight_kg, set_index) => ({
    plan_exercise_id: 'logged', set_index, weight_kg, completed: true, reps: 3,
  })))
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={2} planStartDate="2026-10-19" studentId="test" studentName="A" planName="Block"/>))
  const card = openBlockDay(host, 2)
  change(card.querySelectorAll<HTMLSelectElement>('[data-c=int] select')[1], 'top_set')
  expect([...host.querySelectorAll('.pick-previous button')].map(button => button.textContent)).toEqual(['自重', '自重+10', '3'])
})

it('060 disables empty choices, highlights the nearest row, navigates and returns focus after picking', async () => {
  const weeks = blockWeeks([[0],[0]],3)
  const [a,b,c] = weeks[1].days[0].rows
  c.boxes = [{val:'',empty:true}]
  const last = weeks[0].days[0].rows[2]
  Object.assign(last, {exerciseId:c.exerciseId,hasLogs:true,serverRowId:'logged'})
  Object.assign(b,{boxes:[...b.boxes,...b.boxes]})
  api.logs.mockResolvedValue([{plan_exercise_id:'logged',set_index:0,weight_kg:'155.0',completed:true,reps:3}])
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={2} planStartDate="2026-10-19" studentId="test" studentName="A" planName="Block"/>))
  const card = openBlockDay(host,2)
  const rows = card.querySelectorAll('.exrow')
  expect(rows[0].querySelector('option[value=top_set]:disabled')).toBeTruthy()
  expect(rows[0].querySelector('option[value=top_set_drop]:disabled')).toBeTruthy()
  change(rows[2].querySelector<HTMLSelectElement>('[data-c=int] select')!, 'top_set')
  const button = () => rows[2].querySelector<HTMLButtonElement>('.set-reference')!
  expect(button().textContent).toContain(b.name+' · 第 2 组')
  expect(host.querySelector('.block-brick .pick-numbers button')?.textContent).toBe('155')
  await blockKey('ArrowLeft')
  expect(button().textContent).toContain('第 1 组')
  await blockKey('ArrowUp')
  expect(button().textContent).toContain(a.name)
  await blockKey('ArrowUp')
  expect(button().textContent).toContain('W1·D1')
  await blockKey('ArrowDown')
  await blockKey('Enter')
  expect(button().textContent).toContain(a.name)
  expect(document.activeElement).toBe(rows[2].querySelector('[data-guard-field=intensity]'))
  act(() => button().click())
  await blockKey('ArrowDown')
  await blockKey('Escape')
  expect(button().textContent).toContain(a.name)
  act(() => button().click())
  act(() => rows[1].querySelector<HTMLButtonElement>('.pick-numbers button')!.click())
  expect(button().textContent).toContain(b.name+' · 第 1 组')
  act(() => button().click())
  act(() => rows[1].querySelector<HTMLElement>('.pick-hit')!.click())
  expect(button().textContent).toContain(b.name+' · 第 2 组')
  act(() => button().click())
  act(() => document.body.click())
  expect(host.querySelector('.pick-numbers')).toBeNull()
  act(() => button().click())
  act(() => host.querySelector<HTMLButtonElement>('.pick-previous .pick-numbers button')!.click())
  expect(button().textContent).toContain('W1·D1')
  act(() => button().click())
  act(() => rows[1].querySelector<HTMLElement>('.pick-hit')!.click())
  change(rows[2].querySelector<HTMLInputElement>('[data-guard-field=intensity]')!,'92')
  await blockKey('Escape')
  expect(host.querySelector('[data-rowid="'+c.id+'"] code')?.textContent).toContain('92% '+b.name+' 第 2 组')
})

it('060 legacy percentage is quiet, new lift choice follows the number and uses the overview', async () => {
  const weeks = blockWeeks([[0]])
  Object.assign(weeks[0].days[0].rows[0],{intensity:{mode:'pct',value:'75',high:''},pctAnchor:'one_rm'})
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block"
    exerciseStatsOverview={{exercises:[],last_trained_at:null,recent_4w:{trained_days:0,total_planned_days:0,completion_rate:0},one_rm:{squat:'200.00',bench:null,deadlift:'211'},
      e1rm:{squat:{value:'206.0',computed_at:''},bench:null,deadlift:null}}}/>))
  const card = openBlockDay(host)
  expect(host.textContent).not.toContain('处待核对')
  const lift = card.querySelector<HTMLSelectElement>('[aria-label="按哪个主项算"]')!
  expect([...lift.options].map(o => o.textContent)).toEqual(['选主项','深蹲 · 1RM 200 · e1RM 206','卧推 · 1RM — · e1RM —','硬拉 · 1RM 211 · e1RM —'])
  change(card.querySelector<HTMLSelectElement>('[data-c=int] select')!, 'e1rm')
  expect(host.textContent).toContain('1 处待核对')
  const input = card.querySelector<HTMLInputElement>('[data-guard-field=intensity]')!
  act(() => { input.focus(); input.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true})) })
  expect(document.activeElement).toBe(lift)
  change(lift,'squat')
  expect(host.textContent).not.toContain('处待核对')
  await blockKey('Escape')
  expect(host.querySelector('.block-brick code')?.textContent).toContain('75%深蹲e1RM')
})

it('060 keeps a reference on the same segment when earlier counts change, flags removed sets and supports undo', async () => {
  const weeks = blockWeeks([[0]],2)
  const [a,b] = weeks[0].days[0].rows
  a.rowKey = 'base'
  a.backoffs = [{mode:'kg',reps:'2',boxes:[...a.boxes,...a.boxes]}, {mode:'kg',reps:'5',boxes:[...a.boxes]}]
  Object.assign(b, {rowKey:'dependent',topSetDrop:true,reference:{rowKey:'base',setNumber:3}})
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block"/>))
  const card = openBlockDay(host)
  const counts = card.querySelectorAll<HTMLInputElement>('[data-c=sets] input')
  const label = () => card.querySelector('.set-reference')?.textContent
  change(counts[0],'2')
  expect(label()).toContain('第 4 组')
  change(counts[1],'1')
  expect(label()).toBe('重选参照组')
  expect(host.textContent).toContain('1 处待核对')
  await blockKey('z',{metaKey:true})
  expect(label()).toContain('第 4 组')
  expect(host.textContent).not.toContain('处待核对')
})

it('060 starts multi-set back-offs, cancels outside, accepts a locked source, and permits publication after deletion', async () => {
  const weeks = blockWeeks([[0]],3)
  const [a,b,c] = weeks[0].days[0].rows
  a.hasLogs = true
  a.rowKey = 'locked'
  b.rowKey = 'chosen'
  b.boxes.push({...b.boxes[0]})
  c.rowKey = 'third'
  Object.assign(c,{intensity:{mode:'pct',value:'92',high:''},pctAnchor:'top_set',reference:{rowKey:b.rowKey,setNumber:1}})
  const publish = vi.fn()
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block"
    onSave={async weeks => ({weeks,changedDays:1,skippedRows:0,degradedRows:0})} onPublish={publish}/>))
  const card = openBlockDay(host)
  const rows = card.querySelectorAll('.exrow')
  act(() => rows[1].querySelector<HTMLButtonElement>('.add-backoff')!.click())
  expect(rows[1].querySelector('.set-reference.live')?.textContent).toContain('第 2 组')
  await blockKey('Enter')
  act(() => rows[1].querySelector<HTMLButtonElement>('.rowdel')!.click())
  const ref = rows[2].querySelector<HTMLButtonElement>('.set-reference')!
  expect(ref.textContent).toContain('重选参照组')
  expect(host.textContent).toContain('1 处待核对')
  act(() => ref.click())
  act(() => document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})))
  expect(ref.textContent).toContain('重选参照组')
  act(() => ref.click())
  act(() => rows[0].querySelector<HTMLButtonElement>('.pick-numbers button')!.click())
  expect(ref.textContent).toContain(a.name)
  expect(host.textContent).not.toContain('处待核对')
  await blockKey('z',{metaKey:true})
  expect(host.textContent).toContain('1 处待核对')
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === '发布给学员')!.click())
  expect(publish).toHaveBeenCalledOnce()
})

it('060 warns on editing a legacy variation percentage, but competition lifts remain fixed', async () => {
  const weeks = blockWeeks([[0]],3)
  const [variation, competition, accessory] = weeks[0].days[0].rows
  for (const row of [variation,competition,accessory]) {
    row.intensity = {mode:'pct',value:'75',high:''}
    row.pctAnchor = 'one_rm'
  }
  const index = new ExerciseIndex([variation,competition,accessory].map(row => ({
    id:row.exerciseId!, name:row.name, name_en:null, main_lift_family:'squat',
    is_competition_lift:row===competition, exercise_type:row===competition ? 'main_lift' : row===accessory ? 'accessory' : 'main_lift_variation',
    muscle_groups:[],equipment:[],movement_pattern:[],competition_stance:null,created_by_coach_id:null,created_at:'',
  })))
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block" exerciseIndex={index}/>))
  const card = openBlockDay(host)
  const lifts = card.querySelectorAll<HTMLSelectElement>('.lift-select')
  expect(lifts).toHaveLength(2)
  expect(lifts[1].disabled).toBe(true)
  expect(lifts[1].value).toBe('squat')
  const values = card.querySelectorAll<HTMLInputElement>('[data-guard-field=intensity]')
  change(values[1],'80')
  change(values[2],'80')
  expect(host.textContent).not.toContain('处待核对')
  change(values[0],'80')
  expect(host.textContent).toContain('1 处待核对')
})

async function openReferenceCard(count: number, sourcePatch: Partial<ExerciseRow> = {}) {
  const weeks = blockWeeks([[0], [0]], 2)
  const previous = weeks[0].days[0].rows[1]
  const [source, edited] = weeks[1].days[0].rows
  previous.exerciseId = edited.exerciseId
  Object.assign(source, sourcePatch)
  for (const row of [previous, source]) {
    row.boxes = Array.from({ length: count }, () => ({ val: '110', empty: false }))
  }
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={2} studentName="A" planName="Block" />))
  const card = openBlockDay(host, 2)
  const select = card.querySelectorAll<HTMLSelectElement>('[data-c=int] select')[1]
  return { card, start: () => change(select, 'top_set') }
}

it.each(['Enter', 'Escape'])('060 restores both scroll axes after visiting the previous day with %s', async key => {
  const { card, start } = await openReferenceCard(5)
  const scroller = card.closest<HTMLElement>('.scroller')!
  const day = card.querySelector<HTMLElement>('.daygrid')!
  scroller.scrollLeft = 32
  scroller.scrollTop = 310
  day.scrollTop = 45
  start()
  const previous = host.querySelector<HTMLElement>('.pick-previous button[data-number="5"]')!
  previous.scrollIntoView = () => {
    scroller.scrollLeft = 704
    scroller.scrollTop = 12
    day.scrollTop = 100
  }
  await blockKey('ArrowUp')
  expect([scroller.scrollLeft, scroller.scrollTop]).toEqual([704, 12])
  await blockKey(key)
  expect([scroller.scrollLeft, scroller.scrollTop, day.scrollTop]).toEqual([32, 310, 45])
  const writes = vi.spyOn(scroller, 'scrollLeft', 'set')
  act(() => card.querySelector<HTMLButtonElement>('.set-reference')!.click())
  await blockKey('Escape')
  expect(writes).not.toHaveBeenCalled()
})

it.each([false, true])('060 fits eight numbers in free space without covering controls (linked=%s)', async linked => {
  const { card, start } = await openReferenceCard(8, linked ? {
    intensity: { mode: 'pct', value: '95', high: '' }, pctAnchor: 'top_set',
  } : {})
  const source = card.querySelector('.prescription-part')!
  const weight = source.querySelector<HTMLElement>('[data-guard-field=weight]')!
  const reference = source.querySelector<HTMLElement>('.set-reference')
  expect(!!reference).toBe(linked)
  // jsdom has no layout. Supply the right edges of the editable controls and
  // note area, keeping the input at 400 even when the link extends to 600.
  const rect = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const right = this === weight ? 400 : this === reference ? 600 : this.matches('.pick-numbers') ? 810 : 0
    return right ? new DOMRect(0, 0, right, 26) : rect.call(this)
  })
  start()
  const numbers = source.querySelector<HTMLElement>('.pick-numbers')!
  expect(numbers.children).toHaveLength(8)
  const available = parseFloat(getComputedStyle(numbers).maxWidth)
  expect(available).toBeGreaterThanOrEqual(linked ? 190 : 8 * 32 + 7 * 3)
  expect(available).toBeLessThan(810 - (linked ? 600 : 400))
})

it('060 reveals the highlighted set inside long strips on open, arrow navigation and reopening the previous day', async () => {
  const { card, start } = await openReferenceCard(15)
  const scroller = card.closest<HTMLElement>('.scroller')!
  scroller.scrollLeft = 75
  scroller.scrollTop = 250
  const rect = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.matches('.pick-numbers')) return new DOMRect(8, 0, 100, 30)
    if (this.matches('.pick-numbers button')) {
      const left = 8 + (Number(this.dataset.number) - 1) * 25 - this.parentElement!.scrollLeft
      return new DOMRect(left, 0, 22, 30)
    }
    return rect.call(this)
  })
  const visible = (selector: string, n: number) => {
    const strip = host.querySelector<HTMLElement>(selector + ' .pick-numbers')!
    const selected = strip.querySelector<HTMLButtonElement>('[aria-pressed=true]')!
    expect(selected.dataset.number).toBe(String(n))
    expect(selected.getBoundingClientRect().left).toBeGreaterThanOrEqual(strip.getBoundingClientRect().left)
    expect(selected.getBoundingClientRect().right).toBeLessThanOrEqual(strip.getBoundingClientRect().right)
  }
  start()
  visible('.prescription-part', 15)
  expect([scroller.scrollLeft, scroller.scrollTop]).toEqual([75, 250])
  await blockKey('ArrowUp')
  visible('.pick-previous', 15)
  for (let n = 14; n >= 1; n--) {
    await blockKey('ArrowLeft')
    visible('.pick-previous', n)
  }
  for (let n = 2; n <= 9; n++) await blockKey('ArrowRight')
  visible('.pick-previous', 9)
  await blockKey('Enter')
  act(() => card.querySelector<HTMLButtonElement>('.set-reference')!.click())
  visible('.pick-previous', 9)
  expect([scroller.scrollLeft, scroller.scrollTop]).toEqual([75, 250])
})
