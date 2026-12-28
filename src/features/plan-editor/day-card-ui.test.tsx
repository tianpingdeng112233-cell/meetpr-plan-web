import { installLocalStorageMock } from '../../test/localStorageMock'
import { readFileSync } from 'node:fs'
import { ExerciseIndex } from './exerciseIndex'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TemplateEditor } from './TemplateEditor'
import { warmupTemplates } from '../../api/warmups'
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
  api.logs.mockReset().mockResolvedValue([])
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

it('keeps an unfinished day editable at prescription height after the only set is cancelled', async () => {
  const weeks = blockWeeks([[0]])
  const day = weeks[0].days[0]
  day.serverDayId = 'day'
  Object.assign(day.rows[0], { serverRowId: 'exercise', hasLogs: false })
  api.logs.mockResolvedValue([{ plan_exercise_id: 'exercise', set_index: 0,
    weight_kg: '170', reps: 8, completed: false, failed: false }])
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentId="student" studentName="A"
    planName="Block" weeksCount={1} planStartDate="2026-10-19" />))
  expect(api.logs).toHaveBeenCalledOnce()
  const card = openBlockDay(host)
  expect(card.querySelector('[data-actuals], .tone-missed, .has-actuals, .set-numbers')).toBeNull()
  const weight = card.querySelector<HTMLInputElement>('[data-guard-field="weight"]:enabled')!
  change(weight, '125')
  expect(weight.value).toBe('125')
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

function keyOn(input: HTMLElement, key: string, init: KeyboardEventInit = {}) {
  act(() => { input.dispatchEvent(new KeyboardEvent('keydown',{ key,bubbles:true,cancelable:true,...init })) })
}
const tempoBox = () => host.querySelector<HTMLInputElement>('input[aria-label^="节奏 "]')!
const phase = (n: number) => document.querySelector<HTMLInputElement>(`[aria-label="第 ${n} 个阶段"]`)!
const numberAt = (n: number) => document.querySelector<HTMLInputElement>(`[aria-label="第 ${n} 个数字"]`)!

it('138 fits the name beside a fixed tempo box, keeps marks right and expands for editing', async () => {
  // jsdom has no font metrics. Check flex sizing in both states with the shipped styles.
  const sheet = document.createElement('style')
  sheet.textContent = readFileSync('src/features/plan-editor/components/tempo.css', 'utf8')
  host.before(sheet)
  try {
    const weeks = blockWeeks([[0]], 2)
    const long = '扶手安全杆暂停深蹲（加长动作名称）'
    weeks[0].days[0].rows[0].name = '节奏深蹲'
    weeks[0].days[0].rows[1].name = long
    await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentName="A" planName="Block" weeksCount={1}/>))
    const fields = openBlockDay(host).querySelectorAll<HTMLInputElement>('[data-c=name] input:first-of-type')
    expect(fields[1].title).toBe(long)
    // Without field-sizing, the native character width must still follow the name.
    expect(fields[0].size).toBeLessThan(fields[1].size)
    expect(fields[0].size).toBeGreaterThanOrEqual(4)
    expect(getComputedStyle(fields[1]).textOverflow).toBe('ellipsis')
    expect(getComputedStyle(fields[0]).flexGrow).toBe('0')
    expect(getComputedStyle(tempoBox()).flexShrink).toBe('0')
    expect(getComputedStyle(tempoBox()).marginRight).toBe('auto')
    expect(tempoBox().nextElementSibling?.textContent).toBe('✓')
    act(() => fields[0].focus())
    expect(getComputedStyle(fields[0]).flexGrow).toBe('1')
  } finally {
    sheet.remove()
  }
})

it('138 tabs name to tempo to sets and back without intercepting cross-row Tab', async () => {
  const weeks = blockWeeks([[0]], 2)
  weeks[0].days[0].rows[1].name = '暂停深蹲'
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentName="A" planName="Block" weeksCount={1}/>))
  const [first, second] = openBlockDay(host).querySelectorAll('.exrow')
  const name = second.querySelector<HTMLInputElement>('[data-c=name] input')!
  const sets = second.querySelector<HTMLInputElement>('[data-c=sets] input')!
  const last = first.querySelector<HTMLInputElement>('[data-c=weight] input')!
  act(() => name.focus())
  for (const [next, reverse] of [[tempoBox(), false], [sets, false], [tempoBox(), true], [name, true]] as const) {
    keyOn(document.activeElement as HTMLElement, 'Tab', { shiftKey: reverse })
    expect(document.activeElement).toBe(next)
  }
  act(() => last.focus())
  keyOn(last, 'Tab')
  await act(async () => { await new Promise(done => setTimeout(done, 0)) })
  expect(document.activeElement).toBe(sets)
  keyOn(sets, 'Tab', { shiftKey: true })
  await act(async () => { await new Promise(done => setTimeout(done, 0)) })
  expect(document.activeElement).toBe(last)
})

it('138 previews on each input, formats on blur and tabs between name and sets, outside the grid selection', async () => {
  const card = await open(1,false,vi.fn(),{name:'节奏深蹲'})
  const name = card.querySelector<HTMLInputElement>('[data-c=name] input')!
  await act(async () => name.focus())
  keyOn(name,'Tab')
  expect(tempoBox()).toBeTruthy()
  expect(document.activeElement).toBe(tempoBox())
  for (const [raw,preview] of [['310','控制下降3秒，底部暂停1秒，站起'],['500','控制下降5秒，底部不停，站起'],['020','下降，底部暂停2秒，站起']]) {
    change(tempoBox(),raw)
    expect(document.body.textContent).toContain('学员看到：'+preview)
    expect(numberAt(2).value).toBe(raw[1])
  }
  keyOn(tempoBox(),'Tab')
  expect(document.activeElement).toBe(card.querySelector('[data-c=sets] input'))
  expect(tempoBox().value).toBe('0-2-0')
  expect(phase(1)).toBeNull()
  keyOn(document.activeElement as HTMLElement,'Tab',{shiftKey:true})
  expect(tempoBox().value).toBe('020')
  expect(tempoBox().selectionEnd).toBe(3)
  keyOn(tempoBox(),'Escape')
  expect(phase(1)).toBeNull()
  expect(card.querySelector('.exrow')).toBeTruthy()
})

it('138 changes a paused bench from seconds to a full sequence and marks invalid input for review', async () => {
  await open(1,false,vi.fn(),{name:'暂停卧推'})
  act(() => tempoBox().focus())
  change(tempoBox(),'2')
  expect(document.body.textContent).toContain('触胸暂停2秒')
  act(() => tempoBox().blur())
  expect(tempoBox().value).toBe('2 秒')
  act(() => tempoBox().focus())
  change(tempoBox(),'320')
  expect(document.body.textContent).toContain('控制下降3秒，触胸暂停2秒，推起')
  change(tempoBox(),'320oops')
  act(() => tempoBox().blur())
  expect(tempoBox().value).toBe('320oops')
  expect(tempoBox().getAttribute('aria-invalid')).toBe('true')
  expect(host.textContent).toContain('1 处待核对')
  act(() => tempoBox().focus())
  change(tempoBox(),'')
  expect(host.textContent).not.toContain('处待核对')
})

it.each(['2', '310'])('138 clearing all panel numbers removes %s and keeps explicit zero', async raw => {
  const save = vi.fn(async weeks => ({ weeks, skippedRows: 0, degradedRows: 0, changedDays: 1 }))
  vi.useFakeTimers()
  await open(1, false, save, { name: '暂停卧推', tempo: [...raw].map(n => ({ seconds: Number(n), phase: '停' })) })
  act(() => tempoBox().focus())
  act(() => numberAt(1).focus())
  change(numberAt(1), '')
  expect(numberAt(1).value).toBe('')
  if (raw.length > 1) {
    expect(tempoBox().value).toBe('0-1-0')
    act(() => numberAt(2).focus())
    change(numberAt(2), '')
    expect(tempoBox().value).toBe('0-0-0')
    act(() => numberAt(3).focus())
    change(numberAt(3), '')
  }
  expect(tempoBox().value).toBe('')
  expect(document.querySelector('.tempo-preview')).toBeNull()
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(save.mock.calls[0][0][0].days[0].rows[0].tempo).toBeUndefined()
})

it('138 disables tempo on logged movements', async () => {
  await open(1,true,vi.fn(),{name:'暂停卧推',tempo:[{seconds:2,phase:'触胸暂停'}]})
  expect(tempoBox().disabled).toBe(true)
  expect(tempoBox().value).toBe('2 秒')
})

it('138 empty deadlift examples stay gray and unsaved, Enter respects IME, add and remove keep seconds aligned', async () => {
  const save = vi.fn()
  await open(1,false,save,{name:'相扑节奏硬拉'})
  act(() => tempoBox().focus())
  expect(numberAt(1).placeholder).toBe('3')
  expect(phase(1).placeholder).toBe('如 离地到膝盖')
  expect(phase(1).value).toBe('')
  expect(tempoBox().value).toBe('')
  expect(save).not.toHaveBeenCalled()
  change(tempoBox(),'300')
  keyOn(tempoBox(),'Enter')
  expect(document.activeElement).toBe(phase(1))
  keyOn(phase(1),'Enter',{isComposing:true})
  expect(document.activeElement).toBe(phase(1))
  change(phase(1),'离地到膝盖')
  keyOn(phase(1),'Enter')
  expect(document.activeElement).toBe(phase(2))
  change(phase(2),'快速锁定')
  change(phase(3),'下降')
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="加一个阶段"]')!.click())
  expect(document.activeElement).toBe(phase(4))
  expect(tempoBox().value).toBe('3-0-0-0')
  change(phase(4),'落地停')
  change(numberAt(4),'1')
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="删掉第 2 个阶段"]')!.click())
  expect(numberAt(3).value).toBe('1')
  expect(phase(2).value).toBe('下降')
  expect(document.body.textContent).toContain('离地到膝盖3秒，下降，落地停1秒')
  act(() => phase(3).focus())
  keyOn(phase(3),'Enter')
  expect(phase(1)).toBeNull()
})

it('138 clears inferred weights only on the directly edited tempo row', async () => {
  const weeks = blockWeeks([[0], [0], [0]])
  weeks.forEach((week, i) => Object.assign(week.days[0].rows[0], {
    name: '节奏硬拉', exerciseId: 'dl', importDoubts: ['inferred'],
    tempo: [{ seconds: 2, phase: ['慢拉', '离地', '拉'][i] }],
  }))
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentName="A" planName="Block" weeksCount={3}/>))
  openBlockDay(host)
  act(() => tempoBox().focus())
  expect(host.textContent).toContain('3 处待核对')
  change(phase(1), '慢拉 ')
  expect(host.textContent).toContain('3 处待核对')
  change(phase(1), '离地')
  expect(host.textContent).toContain('2 处待核对')
  expect(host.querySelector('.import-doubt-label')).toBeNull()
})

it('138 a phase edit affects matching unlocked rows together, a number edit stays local and undo restores both rows', async () => {
  const weeks = blockWeeks([[0]],3)
  weeks[0].days[0].rows.forEach((r,i) => Object.assign(r,{name:'节奏硬拉',exerciseId:'dl',hasLogs:i===2,
    tempo:[{seconds:i+1,phase:'起'},{seconds:0,phase:'落'}]}))
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentName="A" planName="Block" weeksCount={1}/>))
  openBlockDay(host)
  const values = () => [...host.querySelectorAll<HTMLInputElement>('input[aria-label^="节奏 "]')].map(i => i.value)
  act(() => tempoBox().focus())
  change(numberAt(1),'5')
  change(phase(2),'下降')
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="删掉第 1 个阶段"]')!.click())
  expect(values()).toEqual(['0 秒','0 秒','3-0'])
  keyOn(document.activeElement as HTMLElement,'z',{metaKey:true})
  expect(values()).toEqual(['5-0','2-0','3-0'])
  const second = host.querySelectorAll<HTMLInputElement>('input[aria-label^="节奏 "]')[1]
  act(() => second.focus())
  expect(phase(2).value).toBe('下降')
  act(() => second.blur())
  await blockKey('z',{metaKey:true})
  act(() => second.focus())
  expect(phase(2).value).toBe('落')
})

function tempoCatalog(names:string[]) {
  return new ExerciseIndex(names.map(name => ({id:name,name,name_en:null,main_lift_family:null,
    is_competition_lift:false,exercise_type:'main_lift_variation',muscle_groups:[],equipment:[],movement_pattern:[],
    competition_stance:null,created_by_coach_id:name.endsWith('500') ? 'coach' : null,created_at:''})))
}
it('138 rebinding the same suffix keeps freshly edited local phases', async () => {
  const weeks = blockWeeks([[0]])
  const lift = '传统节奏硬拉'
  Object.assign(weeks[0].days[0].rows[0], { name: lift, exerciseId: lift })
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A"
    planName="Block" exerciseIndex={tempoCatalog([lift])} onCreateExercise={vi.fn()}/>))
  const name = openBlockDay(host).querySelector<HTMLInputElement>('[data-c=name] input')!
  act(() => tempoBox().focus())
  change(tempoBox(), '310')
  change(phase(1), '离地')
  change(phase(2), '锁定')
  change(phase(3), '放下')
  act(() => name.focus())
  for (const suffix of ['4', '41', '410']) change(name, lift + suffix)
  keyOn(name, 'Enter')
  expect(tempoBox().value).toBe('4-1-0')
  act(() => tempoBox().focus())
  expect([1, 2, 3].map(n => phase(n).value)).toEqual(['离地', '锁定', '放下'])
})

it('138 binds a typed suffix on Enter or blur, respects custom names and rebinds phases on movement changes', async () => {
  vi.useFakeTimers()
  const index = tempoCatalog(['节奏卧推','节奏卧推 500','节奏深蹲','普通'])
  await act(async () => root.render(<PlanEditor initialWeeks={blockWeeks([[0]])} weeksCount={1} studentName="A"
    planName="Block" exerciseIndex={index} onCreateExercise={vi.fn()}/>))
  const name = openBlockDay(host).querySelector<HTMLInputElement>('[data-c=name] input')!
  const type = (value:string, enter=false) => {
    act(() => name.focus())
    change(name,value)
    if (enter) keyOn(name,'Enter')
    else {
      act(() => name.blur())
      act(() => vi.advanceTimersByTime(180))
    }
  }
  type('节奏卧推 500')
  expect(name.value).toBe('节奏卧推 500')
  expect(tempoBox().value).toBe('')
  type('节奏卧推310',true)
  expect(name.value).toBe('节奏卧推')
  expect(tempoBox().value).toBe('3-1-0')
  type('节奏深蹲')
  expect(tempoBox().value).toBe('3-1-0')
  act(() => tempoBox().focus())
  expect(phase(2).value).toBe('底部暂停')
  type('普通')
  expect(tempoBox()).toBeNull()
  type('节奏卧推')
  expect(tempoBox().value).toBe('')
  type('节奏卧推 3-1-0')
  expect(tempoBox().value).toBe('3-1-0')
})

it('138 offers local deadlift phases and remembers another plan’s phases without changing the numbers', async () => {
  const weeks = blockWeeks([[0]],3)
  const names = ['节奏罗马尼亚硬拉','传统节奏硬拉','相扑节奏硬拉']
  weeks[0].days[0].rows.forEach((r,i) => Object.assign(r,{name:names[i],exerciseId:names[i]}))
  weeks[0].days[0].rows[2].tempo = [{seconds:5,phase:'离地'},{seconds:2,phase:'锁定'},{seconds:1,phase:'下降'}]
  installLocalStorageMock()
  const fetch = vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({
    items:[{exercise_id:names[1],count:3,phases:['拉','停','放']}],
  })))
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block" exerciseIndex={tempoCatalog(names)}/>))
  openBlockDay(host)
  await act(async () => {})
  expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/coach/tempo-phases'))).toBe(true)
  act(() => tempoBox().focus())
  change(tempoBox(),'300')
  const choice = [...document.querySelectorAll<HTMLButtonElement>('.tempo-choice')].find(b => b.textContent === '离地 · 锁定 · 下降')
  act(() => choice!.click())
  expect(document.body.textContent).toContain('离地3秒，锁定，下降')
  const second = host.querySelectorAll<HTMLInputElement>('input[aria-label^="节奏 "]')[1]
  act(() => second.focus())
  change(second,'410')
  expect(document.body.textContent).toContain('拉4秒，停1秒，放')
})

it('138 opening a published legacy plan with history and custom names does not create edits', async () => {
  vi.useFakeTimers()
  const weeks = blockWeeks([[0]],2)
  weeks[0].days[0].rows[0].hasLogs = true
  Object.assign(weeks[0].days[0].rows[1],{name:'节奏卧推 310',custom:true,note:'节奏310',ku:false})
  const save = vi.fn()
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block"
    exerciseIndex={tempoCatalog(['节奏卧推','节奏卧推 310'])} initialPublished planStatus="published" onSave={save}/>))
  const card = openBlockDay(host)
  act(() => tempoBox().focus())
  expect(tempoBox().value).toBe('')
  expect(card.querySelector<HTMLTextAreaElement>('textarea:enabled')?.value).toBe('节奏310')
  keyOn(tempoBox(),'Escape')
  await blockKey('Escape')
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(host.textContent).toContain('节奏卧推 310')
  expect(host.textContent).not.toContain('未发布的修改')
  expect(save).not.toHaveBeenCalled()
})

it.each(['310','invalid'])('138 saves and publishes %s, preserving rejected text in the editor only',async value => {
  const weeks = blockWeeks([[0]])
  weeks[0].days[0].rows[0].name = '节奏深蹲'
  const save = vi.fn(async (current:typeof weeks) => ({weeks:current,changedDays:1,skippedRows:0,degradedRows:0}))
  const publish = vi.fn()
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Block"
    onSave={save} onPublish={publish}/>))
  openBlockDay(host)
  act(() => tempoBox().focus())
  change(tempoBox(),value)
  act(() => tempoBox().blur())
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === '发布给学员')!.click())
  expect(publish).toHaveBeenCalledOnce()
  const saved = save.mock.lastCall![0][0].days[0].rows[0]
  if (value === '310') expect(saved.tempo?.map(s => s.seconds)).toEqual([3,1,0])
  else {
    expect(saved.tempo).toBeUndefined()
    expect(saved.tempoRaw).toBe(value)
  }
})

it('138 keeps 10 unambiguous during sequential typing and a real panel mouse down keeps the card open', async () => {
  await open(1,false,vi.fn(),{name:'节奏深蹲'})
  act(() => tempoBox().focus())
  change(tempoBox(),'1')
  change(tempoBox(),'10')
  expect(numberAt(2)?.value).toBe('0')
  act(() => { numberAt(1).dispatchEvent(new MouseEvent('mousedown',{bubbles:true})) })
  expect(phase(1)).toBeTruthy()
  act(() => phase(1).focus())
  act(() => tempoBox().focus())
  expect(tempoBox().selectionEnd).toBe(2)
  expect(tempoBox().selectionStart).toBe(0)
})

it('138 selecting a combination before typing keeps the numbers empty until supplied', async () => {
  const weeks = blockWeeks([[0]],2)
  const names = ['传统节奏硬拉','相扑节奏硬拉']
  weeks[0].days[0].rows.forEach((r,i) => Object.assign(r,{name:names[i],exerciseId:names[i]}))
  weeks[0].days[0].rows[1].tempo = [{seconds:2,phase:'拉'},{seconds:1,phase:'放'}]
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentName="A" planName="Block" weeksCount={1}/>))
  openBlockDay(host)
  act(() => tempoBox().focus())
  act(() => document.querySelector<HTMLButtonElement>('.tempo-choice')!.click())
  expect(tempoBox().value).toBe('')
  expect(numberAt(1).value).toBe('')
  expect(phase(1).value).toBe('拉')
  act(() => tempoBox().focus())
  change(tempoBox(),'3')
  change(tempoBox(),'30')
  expect(document.body.textContent).toContain('拉3秒，放')
})

function delayedDeadliftHistory() {
  installLocalStorageMock()
  let resolve!: (value: Response) => void
  vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>(done => { resolve = done }))
  const lift = '传统节奏硬拉'
  const respond = () => act(async () => resolve(new Response(JSON.stringify({
    items: [{ exercise_id: lift, count: 3, phases: ['拉', '停', '放'] }],
  }))))
  return { lift, respond }
}

it.each(['suffix', 'box'])('138 keeps late phases while continuing to type after binding via %s', async mode => {
  const { lift, respond } = delayedDeadliftHistory()
  await act(async () => root.render(<PlanEditor initialWeeks={blockWeeks([[0]])} weeksCount={1} studentName="A"
    planName="Block" exerciseIndex={tempoCatalog([lift])}/>))
  const name = openBlockDay(host).querySelector<HTMLInputElement>('[data-c=name] input')!
  act(() => name.focus())
  change(name, mode === 'suffix' ? lift + '310' : lift)
  keyOn(name, 'Enter')
  act(() => tempoBox().focus())
  if (mode === 'box') change(tempoBox(), '310')
  expect(phase(1).value).toBe('')
  await respond()
  expect(phase(1).value).toBe('拉')
  for (const value of ['4', '41', '410']) change(tempoBox(), value)
  expect([1, 2, 3].map(n => phase(n).value)).toEqual(['拉', '停', '放'])
})

it('138 completes the pending binding even after closing the card', async () => {
  const { lift, respond } = delayedDeadliftHistory()
  const changes = vi.fn()
  await act(async () => root.render(<PlanEditor initialWeeks={blockWeeks([[0]])} weeksCount={1} studentName="A"
    planName="Block" exerciseIndex={tempoCatalog([lift])} onTemplateChange={changes}/>))
  const name = openBlockDay(host).querySelector<HTMLInputElement>('[data-c=name] input')!
  act(() => name.focus())
  change(name, lift + '310')
  keyOn(name, 'Enter')
  await blockKey('Escape')
  expect(host.querySelector('.is-editing')).toBeNull()
  await respond()
  expect(changes.mock.calls.at(-1)![0][0].days[0].rows[0].tempo[0]).toEqual({ seconds: 3, phase: '拉' })
})

it.each([false, true])('138 late history fills only the new binding, phase touched=%s', async touched => {
  const { lift, respond } = delayedDeadliftHistory()
  const weeks = blockWeeks([[0], [0]])
  const previous = weeks[1].days[0].rows[0]
  Object.assign(previous, { name: lift, exerciseId: lift, tempo: [3, 1, 0].map(seconds => ({ seconds, phase: null })) })
  const changes = vi.fn()
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={2} studentName="A"
    planName="Block" exerciseIndex={tempoCatalog([lift])} onTemplateChange={changes}/>))
  const name = openBlockDay(host).querySelector<HTMLInputElement>('[data-c=name] input')!
  act(() => name.focus())
  change(name, lift + '310')
  keyOn(name, 'Enter')
  act(() => tempoBox().focus())
  expect(phase(1).value).toBe('')
  if (touched) {
    change(phase(1), '手填')
    change(phase(1), '')
  } else change(numberAt(1), '4')
  await respond()
  expect([1, 2, 3].map(n => phase(n).value)).toEqual(touched ? ['', '', ''] : ['拉', '停', '放'])
  expect(numberAt(1).value).toBe(touched ? '3' : '4')
  expect(changes.mock.calls.at(-1)![0][1].days[0].rows[0].tempo).toEqual(previous.tempo)
})

it('138 honors phase history arriving after focus and propagates renames to a pending row without writing zeros', async () => {
  const weeks = blockWeeks([[0]],2)
  const [source,pending] = weeks[0].days[0].rows
  for (const row of [source,pending]) Object.assign(row,{name:'传统节奏硬拉',exerciseId:'dl'})
  pending.tempoDraft = [null,null,null]
  installLocalStorageMock()
  let resolve!: (value:Response) => void
  vi.spyOn(globalThis,'fetch').mockReturnValue(new Promise<Response>(done => {resolve = done}))
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentName="A" planName="Block" weeksCount={1}/>))
  openBlockDay(host)
  act(() => tempoBox().focus())
  await act(async () => resolve(new Response(JSON.stringify({items:[{exercise_id:'dl',count:3,phases:['拉','停','放']}]}))))
  change(tempoBox(),'300')
  expect(phase(1).value).toBe('拉')
  change(phase(2),'锁定')
  const second = host.querySelectorAll<HTMLInputElement>('.tempo-box')[1]
  act(() => second.focus())
  expect(phase(2).value).toBe('锁定')
  expect(second.value).toBe('')
})

const warmupList = ['通用热身','早安','手动'].map((name,i) => ({
  id:String(i),name,families:i < 2 ? ['all' as const] : [],created_at:name,updated_at:name,content:{items:[]},
}))
it('139 单日摘加和键盘调序仅改当天，撤销重做、保存，无预览', async () => {
  vi.useFakeTimers()
  vi.spyOn(warmupTemplates,'list').mockResolvedValue(warmupList)
  const weeks = blockWeeks([[0,1]])
  const onSave = vi.fn(async (saved: typeof weeks) => ({weeks:saved,changedDays:1,degradedRows:0,skippedRows:0}))
  await act(async () => root.render(<PlanEditor coachId="coach" initialWeeks={weeks} studentName="A" planName="B" weeksCount={1} onSave={onSave}/>))
  const card = openBlockDay(host)
  const chips = () => [...card.querySelectorAll<HTMLButtonElement>('.warmup-chip')]
  expect(chips().map(b => b.textContent)).toEqual(['通用热身自动×','早安自动×','＋ 手动'])
  expect(card.textContent).not.toMatch(/预览|学员看到的/)
  act(() => chips()[0].click())
  act(() => chips().find(c => c.textContent?.includes('手动'))!.click())
  act(() => chips()[1].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',altKey:true,bubbles:true})))
  expect(chips()[0].textContent).toContain('手动')
  await blockKey('z',{metaKey:true})
  expect(chips()[0].textContent).toContain('早安')
  await blockKey('z',{metaKey:true,shiftKey:true})
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(onSave.mock.calls[0][0][0].days[0].warmupOverrides).toEqual({added:['2'],removed:['0'],order:['2','1']})
  expect(onSave.mock.calls[0][0][0].days[1].warmupOverrides).toBeUndefined()
})
it.each([true,false,null])('139 定格当时的名字与已做状态 %s，旧历史不显示', async done => {
  vi.spyOn(warmupTemplates,'list').mockResolvedValue(warmupList)
  const weeks = blockWeeks([[0]])
  weeks[0].days[0].warmupFrozen = {names: done === null ? [] : ['原名'],done:!!done}
  await act(async () => root.render(<PlanEditor coachId="coach" initialWeeks={weeks} studentName="A" planName="B" weeksCount={1}/>))
  const card = openBlockDay(host)
  if (done === null) expect(card.querySelector('.warmup-day')).toBeNull()
  else {
    expect(card.textContent).toContain(done ? '✓ 已做' : '没做')
    expect(card.querySelector('.warmup-chip')?.textContent).toBe('原名')
    expect(card.querySelector<HTMLButtonElement>('.warmup-chip')?.disabled).toBe(true)
  }
})

it('139 新增卧推变式与换掉主项即时重算，未绑定行不触发匹配', async () => {
  const weeks = blockWeeks([[0]])
  const index = new ExerciseIndex((['squat','bench','deadlift'] as const).map((family,i) => ({
    id:family,name:['深蹲','窄握卧推','传统硬拉'][i],name_en:null,exercise_type:'main_lift_variation',main_lift_family:family,
    is_competition_lift:false,created_by_coach_id:null,created_at:'',competition_stance:null,muscle_groups:[],equipment:[],movement_pattern:[],
  })))
  Object.assign(weeks[0].days[0].rows[0],{exerciseId:'squat',name:'深蹲'})
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([warmupList[0],
    {...warmupList[1],name:'深蹲热身',families:['squat']},{...warmupList[2],name:'卧推热身',families:['bench']}])
  await act(async () => root.render(<PlanEditor coachId="me" initialWeeks={weeks} weeksCount={1} studentName="A" planName="B" exerciseIndex={index}/>))
  const card = openBlockDay(host)
  const active = () => [...card.querySelectorAll('.warmup-chip[aria-pressed=true] span')].map(c => c.textContent)
  expect(active()).toEqual(['通用热身','深蹲热身'])
  act(() => card.querySelector<HTMLButtonElement>('[data-add-tier="main"]')!.click())
  const name = card.querySelectorAll<HTMLInputElement>('[data-c=name] input')[1]
  act(() => name.focus())
  change(name,'窄握卧推')
  expect(active()).toEqual(['通用热身','深蹲热身'])
  keyOn(name,'Enter')
  expect(active()).toEqual(['通用热身','深蹲热身','卧推热身'])
  act(() => name.focus())
  change(name,'传统硬拉')
  keyOn(name,'Enter')
  expect(active()).toEqual(['通用热身','深蹲热身'])
})

it('139 暂删模板仍占用 100 个名额时阻止超长调整，快照仍可用', async () => {
  vi.spyOn(warmupTemplates,'list').mockResolvedValue(warmupList)
  const weeks = blockWeeks([[0]])
  weeks[0].days[0].warmupOverrides = {added: Array.from({length:100},(_,i)=>'old'+i),removed:[],order:null}
  await act(async () => root.render(<PlanEditor coachId="me" initialWeeks={weeks} weeksCount={1} studentName="A" planName="B"/>))
  const card = openBlockDay(host)
  const chip = card.querySelector<HTMLButtonElement>('.warmup-chip[aria-pressed=false]')!
  act(() => chip.click())
  expect(chip.getAttribute('aria-pressed')).toBe('false')
  expect(host.textContent).toContain('已达 100 项')
})

it('139 第一次自动保存中还原热身，第二次写入用刚确认的调整作基线',async () => {
  vi.useFakeTimers()
  vi.spyOn(warmupTemplates,'list').mockResolvedValue(warmupList)
  const weeks = blockWeeks([[0]])
  weeks[0].days[0].warmupOverrides = null
  weeks[0].days[0].warmupBaseline = null
  let finish!: () => void
  const onSave = vi.fn(async (saved: typeof weeks) => {
    if (saved[0].days[0].warmupOverrides) await new Promise<void>(done => { finish = done })
    return {weeks:saved,changedDays:1,degradedRows:0,skippedRows:0}
  })
  await act(async () => root.render(<PlanEditor coachId="coach" initialWeeks={weeks} studentName="A" planName="B" weeksCount={1} onSave={onSave}/>))
  const card = openBlockDay(host)
  const toggle = () => act(() => card.querySelector<HTMLButtonElement>('[title="通用热身"]')!.click())
  toggle()
  await act(async () => vi.advanceTimersByTimeAsync(1800))
  toggle()
  await act(async () => finish())
  expect(onSave).toHaveBeenCalledTimes(2)
  const latest = onSave.mock.calls[1][0][0].days[0]
  expect(latest.warmupOverrides).toBeNull()
  expect(latest.warmupBaseline?.removed).toEqual(['0'])
})

it('139 保存中继续编辑或撤销其他天，保留回包里其他页面新增的热身',async () => {
  vi.useFakeTimers()
  vi.spyOn(warmupTemplates,'list').mockResolvedValue(warmupList)
  const weeks = blockWeeks([[0,1]])
  const remote = {added:['2'],removed:[],order:null}
  Object.assign(weeks[0].days[1], {warmupOverrides:null,warmupBaseline:null})
  let finish!: () => void
  const onSave = vi.fn(async (saved:typeof weeks) => {
    if (!finish) await new Promise<void>(done => { finish = done })
    const copy = structuredClone(saved)
    Object.assign(copy[0].days[1],{warmupOverrides:remote,warmupBaseline:remote})
    return {weeks:copy,changedDays:1,degradedRows:0,skippedRows:0}
  })
  await act(async () => root.render(<PlanEditor coachId="coach" initialWeeks={weeks} studentName="A" planName="B" weeksCount={1} onSave={onSave}/>))
  const card = openBlockDay(host)
  const removeFirst = () => act(() => card.querySelector<HTMLButtonElement>('.warmup-chip')!.click())
  removeFirst()
  await act(async () => vi.advanceTimersByTimeAsync(1800))
  removeFirst()
  await act(async () => finish())
  expect(onSave.mock.calls[1][0][0].days[1].warmupOverrides).toEqual(remote)
  await blockKey('z',{metaKey:true})
  await act(async () => vi.advanceTimersByTimeAsync(1800))
  expect(onSave.mock.calls[2][0][0].days[1].warmupOverrides).toEqual(remote)
})
