import { answerPrompt } from '../../test/prompt'
const measured = vi.hoisted(() => vi.fn())
vi.mock('../../analytics/coach', () => ({ captureCoach: () => ({ track: measured, id: () => 'operation' }) }))

import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as pending from '../../api/pendingRevision'
import { loadDraftMirror } from './draftMirror'
import { planTemplates } from '../../api/planTemplates'
import { ApiException } from '../../api/client'
import type { PlanTemplate } from '../../api/types'
import { installLocalStorageMock } from '../../test/localStorageMock'
import { isReloadBlocked } from '../../reloadSafety'
import type { Week } from './types'
import { rowToDesired } from './reconcile'
import { ExerciseIndex } from './exerciseIndex'
import { PlanEditor } from './PlanEditor'
import { TemplateEditor } from './TemplateEditor'
import { blockKey, blockWeeks, openBlockDay } from './blockGridTestUtils'
import { templateContent, templateTrainingDays } from './planTemplates'

let host: HTMLDivElement, root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })

// Vitest omits app stylesheets from jsdom. Exercise the real cascade for visual states.
function mountStyles(...sheets: string[]) {
  const style = document.createElement('style')
  style.textContent = sheets.map(path => readFileSync(path, 'utf8')).join('\n')
  host.before(style)
  return style
}

function inputValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value)
  el.dispatchEvent(new Event('input',{bubbles:true}))
}
function button(label: string, parent: ParentNode = host) {
  const el = [...parent.querySelectorAll('button')].find(btn => btn.textContent?.trim() === label)
  if (!el) throw new Error('Missing button '+label)
  return el
}
function record(name = 'Peak'): PlanTemplate {
  return {id:'tpl',name,weeks_count:1,content:templateContent(blockWeeks([[2]])),updated_at:'v1',created_at:'v1'}
}

it('keeps the latest name through an in-flight autosave and flushes before returning', async () => {
  vi.useFakeTimers()
  const template = record(), done = vi.fn()
  let ack!: (value: PlanTemplate) => void
  const update = vi.spyOn(planTemplates,'update').mockImplementationOnce(() => new Promise(resolve => {ack=resolve}))
    .mockResolvedValueOnce({...template,updated_at:'v3'})
  await act(async () => root.render(<TemplateEditor template={template} isNew student="A" index={null} catalog={new Map()} onDone={done}/>))
  const name = host.querySelector<HTMLInputElement>('[aria-label="模板名称"]')!
  expect(name.selectionEnd).toBe(name.value.length)
  await act(async () => inputValue(name,'First'))
  await act(async () => vi.advanceTimersByTimeAsync(900))
  expect(update).toHaveBeenCalledTimes(1)
  await act(async () => inputValue(name,'Second'))
  await act(async () => button('完成').click())
  expect(isReloadBlocked()).toBe(true)
  expect(done).not.toHaveBeenCalled()
  await act(async () => ack({...template,updated_at:'v2'}))
  expect(update.mock.calls.map(([,body,version]) => [body.name,version])).toEqual([['First','v1'],['Second','v2']])
  expect(done).toHaveBeenCalledTimes(1)
  expect(isReloadBlocked()).toBe(false)
})

it('ignores undo during navigation out of a template while its final save is pending', async () => {
  vi.useFakeTimers()
  const template = record(), done = vi.fn()
  let release!: (saved: PlanTemplate) => void
  const update = vi.spyOn(planTemplates, 'update').mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    .mockResolvedValue(template)
  await act(async () => root.render(<TemplateEditor template={template} isNew={false}
    student="A" catalog={new Map()} index={null} onDone={done}/>))
  const sets = openBlockDay(host, 1, 2).querySelector<HTMLInputElement>('[data-c="sets"] input')!
  await act(async () => { sets.focus(); inputValue(sets, '3') })
  act(() => sets.blur())
  await act(async () => button('完成').click())
  expect(update.mock.calls[0][1].content.weeks[0].days[0].exercises[0].sets).toHaveLength(3)
  await blockKey('z', { metaKey: true })
  expect.soft(sets.value).toBe('3')
  await act(async () => release(template))
  expect(update).toHaveBeenCalledOnce()
  expect(done).toHaveBeenCalledOnce()
})

it('preserves a rejected edit and obtains a fresh version only after explicit conflict resolution', async () => {
  const template = record(), done = vi.fn()
  const get = vi.spyOn(planTemplates,'get').mockResolvedValue({...template,updated_at:'v2'})
  const update = vi.spyOn(planTemplates,'update').mockRejectedValueOnce(new ApiException(409,'template_conflict'))
    .mockResolvedValueOnce({...template,updated_at:'v3'})
  await act(async () => root.render(<TemplateEditor template={template} isNew={false} student="A" catalog={new Map()} index={null} onDone={done}/>))
  const name = host.querySelector<HTMLInputElement>('[aria-label="模板名称"]')!
  await act(async () => inputValue(name,'Local'))
  await act(async () => button('完成').click())
  expect(name.value).toBe('Local')
  expect(done).not.toHaveBeenCalled()
  await act(async () => button('保存失败，重试').click())
  await answerPrompt(false)
  expect(get).not.toHaveBeenCalled()
  await act(async () => button('完成').click())
  await answerPrompt(true)
  expect(update.mock.calls[1].slice(1)).toEqual([{name:'Local',content:template.content},'v2'])
  expect(done).toHaveBeenCalledTimes(1)
})

it('opens empty days without changing them and uses the 041 card with template-only fields', async () => {
  const template = record()
  const update = vi.spyOn(planTemplates,'update').mockResolvedValue(template)
  await act(async () => root.render(<TemplateEditor template={template} isNew={false} student="A" catalog={new Map()} index={null} onDone={() => {}}/>))
  expect(host.querySelectorAll('.block-empty')).toHaveLength(6)
  openBlockDay(host,1,1)
  expect(host.querySelector('.block-edit-head input[type=date],.block-edit-date button')).toBeNull()
  await act(async () => host.querySelector<HTMLButtonElement>('.block-edit-actions button')!.click())
  expect(host.querySelectorAll('.block-empty')).toHaveLength(6)
  const card = openBlockDay(host,1,2)
  const choices = card.querySelector<HTMLSelectElement>('[data-c=int] select')!
  expect([...choices.options].map(o=>o.textContent)).toEqual(['不设强度','%1RM','%参照组','RPE'])
  expect(choices.querySelector('option[value=top_set]:disabled')).not.toBeNull()
  expect(card.querySelector('[data-c=weight] option[value=top_set_drop]:disabled')).not.toBeNull()
  expect(card.querySelector('[data-c=weight] option[value=fixed_weight],textarea')).toBeNull()
  expect(card.querySelector('.import-doubt-label')).not.toBeNull()
  await act(async () => { choices.value='one_rm'; choices.dispatchEvent(new Event('change',{bubbles:true})) })
  expect(card.querySelector('.import-doubt-label')).not.toBeNull()
  await act(async () => inputValue(card.querySelector<HTMLInputElement>('[data-guard-field=intensity]')!, '80'))
  expect(card.querySelector('.import-doubt-label')).toBeNull()
  const lift = card.querySelector<HTMLSelectElement>('.lift-select')!
  expect([...lift.options].map(o => o.textContent)).toEqual(['选主项','深蹲','卧推','硬拉'])
  await act(async () => { lift.value='bench'; lift.dispatchEvent(new Event('change',{bubbles:true})) })
  const perSet = card.querySelector<HTMLButtonElement>('.intensity-mode-toggle')!
  await act(async () => perSet.click())
  expect(perSet.getAttribute('aria-pressed')).toBe('true')
  await act(async () => perSet.click())
  expect(perSet.getAttribute('aria-pressed')).toBe('false')
  await act(async () => button('完成').click())
  expect(update.mock.calls[0][1].content.weeks[0].days[0].exercises[0]).toMatchObject({needs_review:false,sets:[{load_mode:'pct',target_pct:80,pct_lift:'bench'}]})
})

it('saves selected training days, opens the overview and restores a deleted template only once across tab changes', async () => {
  installLocalStorageMock()
  const weeks = blockWeeks(Array.from({length:6}, () => [0,2]))
  let stored: PlanTemplate | null = null
  const summary = (t: PlanTemplate) => ({...t,training_days:templateTrainingDays(t.content)})
  vi.spyOn(planTemplates,'list').mockImplementation(async () => stored ? [summary(stored)] : [])
  const create = vi.spyOn(planTemplates,'create').mockImplementation(async body => {
    stored = {...record(body.name), ...body,weeks_count:body.content.weeks.length}
    return stored
  })
  vi.spyOn(planTemplates,'get').mockImplementation(async () => stored!)
  vi.spyOn(planTemplates,'remove').mockImplementation(async () => {stored=null})
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={6} coachId="new-templates" currentPlanId="example" studentName="A" planName="Base"
    onEditTemplate={() => {}} renderCommunication={() => <div/>} />))
  expect(button('沟通').getAttribute('aria-pressed')).toBe('true')
  await act(async () => button('模板').click())
  expect(host.textContent).toContain('还没有模板')
  await act(async () => button('＋ 新建模板', host.querySelector('.template-shelf')!).click())
  await act(async () => button('从这份计划存为模板…').click())
  expect(host.querySelectorAll('.template-week-number input:checked')).toHaveLength(6)
  await act(async () => host.querySelector<HTMLInputElement>('.template-week-number input')!.click())
  expect(host.querySelectorAll('[data-template-selected]')).toHaveLength(10)
  await act(async () => button('存为模板').click())
  expect(document.querySelector('.template-ghost')).toBeNull()
  expect(host.querySelectorAll('.template-card-pick .template-thumbnail > div')).toHaveLength(5)
  await act(async () => host.querySelector<HTMLButtonElement>('.template-card-pick')!.click())
  expect(document.querySelector('[aria-label="模板总览"]')).not.toBeNull()
  await act(async () => host.querySelector<HTMLButtonElement>('.template-card .template-menu-wrap button')!.click())
  await act(async () => button('删除').click())
  await act(async () => button('沟通').click())
  const undo = button('撤销',host.querySelector('.template-toast')!)
  await act(async () => {undo.click(); undo.click()})
  expect(create).toHaveBeenCalledTimes(2)
  await act(async () => button('模板').click())
  expect(host.querySelector('.template-card-pick')).not.toBeNull()
})

it('previews a pointer drop, confirms an extension and undoes it as one plan edit', async () => {
  const weeks = blockWeeks([[0],[0],[0]])
  weeks[0].days[0].rows[0].hasLogs = true
  const content = templateContent(blockWeeks([[2],[2]]))
  const template = {...record(),content,weeks_count:2}
  vi.spyOn(planTemplates,'get').mockResolvedValue(template)
  vi.spyOn(planTemplates,'list').mockResolvedValue([{...template, training_days:templateTrainingDays(content)}])
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={3} studentName="A" planName="Block"
    currentPlanId="example" onEditTemplate={() => {}} renderCommunication={() => null} />))
  await act(async () => button('模板').click())
  const card = host.querySelector<HTMLButtonElement>('.template-card-pick')!
  card.setPointerCapture = vi.fn()
  let target = host.querySelector('[data-wnum="1"] .block-week-label')!
  Object.defineProperty(document,'elementFromPoint',{configurable:true,value:() => target})
  function pointer(type: string, x: number) {
    const event = new MouseEvent(type,{bubbles:true,clientX:x,clientY:50,button:0})
    Object.defineProperties(event,{pointerId:{value:1},isPrimary:{value:true},pointerType:{value:'touch'}})
    card.dispatchEvent(event)
  }
  try {
    await act(async () => {pointer('pointerdown',60); pointer('pointermove',67)})
    expect(host.querySelector('[data-template-drop]')).toBeNull()
    target = host.querySelector('[data-wnum="3"] .block-week-label')!
    await act(async () => pointer('pointermove',80))
    expect(host.querySelector('.template-placement-bar')?.textContent).toContain('W3–W4')
    await act(async () => pointer('pointerup',80))
    expect(host.querySelector('.template-mask strong')?.textContent).toBe('计划要加长 1 周')
    measured.mockClear()
    await act(async () => button('加长到 4 周并放入').click())
    expect(measured).toHaveBeenCalledWith('plan_start', 'click', expect.objectContaining({source:'template'}))
    expect(host.querySelectorAll('[data-week-slot]')).toHaveLength(4)
    expect(host.querySelector('[data-block-week="3"][data-dow="2"] .block-brick')).not.toBeNull()
    await act(async () => button('撤销',host.querySelector('.template-toast')!).click())
    expect(measured).toHaveBeenCalledWith('undo', 'success', expect.objectContaining({undos:1}))
    expect(host.querySelectorAll('[data-week-slot]')).toHaveLength(3)
    expect(host.querySelector('[data-block-week="3"][data-dow="0"] .block-brick')).not.toBeNull()
  } finally { Reflect.deleteProperty(document,'elementFromPoint') }
})

it('shows all six exercises in both overview layouts', async () => {
  const weeks = blockWeeks([[2]], 6)
  weeks[0].days[2].rows[0].tempo = [{ seconds:2,phase:'触胸暂停' }]
  const template = {...record(), content:templateContent(weeks)}
  vi.spyOn(planTemplates, 'list').mockResolvedValue([{...template, training_days:templateTrainingDays(template.content)}])
  vi.spyOn(planTemplates, 'get').mockResolvedValue(template)
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A"
    planName="Base" onEditTemplate={() => {}} renderCommunication={() => null}/>))
  await act(async () => button('模板').click())
  await act(async () => host.querySelector<HTMLButtonElement>('.template-card-pick')!.click())
  for (const layout of ['按周排','按天排']) {
    await act(async () => host.querySelector<HTMLButtonElement>(`button[aria-label="${layout}"]`)!.click())
    const grid = document.querySelector<HTMLElement>('.template-overview-grid')!
    expect(grid.style.gridTemplateColumns).toContain(layout === '按周排' ? '26px' : '170px')
    expect(grid.querySelectorAll('.template-overview-row')).toHaveLength(6)
    expect(grid.querySelector('.template-overview-row')?.textContent).toContain('2 秒')
    expect(grid.querySelector('.template-overview-row [title]')?.getAttribute('title')).toContain('触胸暂停2秒')
  }
})

it('duplicates a training week and inserts and deletes blank weeks through the editor', async () => {
  const template = record()
  const update = vi.spyOn(planTemplates,'update').mockResolvedValue(template)
  await act(async () => root.render(<TemplateEditor template={template} isNew={false} student="A"
    index={null} catalog={new Map()} onDone={() => {}}/>))
  expect(button('删除这周').disabled).toBe(true)
  await act(async () => button('复制这周').click())
  expect(host.querySelectorAll('.block-brick')).toHaveLength(2)
  await act(async () => button('在后面加一周').click())
  expect(host.querySelectorAll('[data-week-slot]')).toHaveLength(3)
  const second = host.querySelector<HTMLElement>('[data-week-slot][data-wnum="2"]')!
  await act(async () => button('删除这周', second).click())
  await act(async () => button('完成').click())
  const content = update.mock.calls[0][1].content
  expect(content.weeks).toEqual([template.content.weeks[0], template.content.weeks[0]])
  const persisted = {...template,content,weeks_count:2}
  await act(async () => root.render(<TemplateEditor key="reopened" template={persisted} isNew={false} student="A"
    index={null} catalog={new Map()} onDone={() => {}}/>))
  expect(host.querySelectorAll('.block-brick')).toHaveLength(2)
})

function placementFixture() {
  const weeks = blockWeeks([[0], [0], [0]])
  weeks[0].days[0].rows[0].hasLogs = true
  const content = templateContent(blockWeeks([[2], [2]]))
  const template = { ...record(), content, weeks_count: 2 }
  const summary = { ...template, training_days: templateTrainingDays(content) }
  const list = vi.spyOn(planTemplates, 'list').mockResolvedValue([summary])
  vi.spyOn(planTemplates, 'get').mockResolvedValue(template)
  const open = async (coachId?: string, key = coachId) => {
    await act(async () => root.render(<PlanEditor key={key} initialWeeks={weeks} weeksCount={3} coachId={coachId}
      currentPlanId="example" studentName="A" planName="Block" onEditTemplate={() => {}} renderCommunication={() => null}/>))
    await act(async () => button('模板').click())
  }
  return { open, list }
}

it('picks a week from the overview, blocks locked spans, cancels and shares extension and undo with dragging', async () => {
  const fixture = placementFixture()
  await fixture.open()
  const pick = async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('.template-card-pick')!.click())
    await act(async () => button('放进计划', document).click())
    expect(document.querySelector('[aria-label="模板总览"]')).toBeNull()
    expect(host.textContent).toContain('点一周放入「Peak」')
  }
  await pick()
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})))
  expect(host.querySelector('.template-placement-bar')).toBeNull()
  await pick()
  await act(async () => button('取消', host.querySelector('.template-placement-bar')!).click())
  await pick()
  const cell = (week: number) => host.querySelector<HTMLElement>(`[data-block-week="${week}"][data-dow="0"]`)!
  const hover = (week: number) => act(() => cell(week).dispatchEvent(new MouseEvent('pointerover', {bubbles:true})))
  hover(2)
  expect(host.querySelectorAll('[data-template-drop]')).toHaveLength(2)
  hover(1)
  await act(async () => cell(1).click())
  expect(host.querySelector('[data-template-drop], .is-editing')).toBeNull()
  expect(host.textContent).toContain('点一周放入「Peak」')
  hover(3)
  expect(host.querySelector('.template-placement-bar')?.textContent).toContain('W3–W4 替换为「Peak」')
  await act(async () => cell(3).click())
  await act(async () => button('加长到 4 周并放入').click())
  expect(host.querySelector('[data-block-week="4"][data-dow="2"] .block-brick')).not.toBeNull()
  await act(async () => button('撤销', host.querySelector('.template-toast')!).click())
  expect(host.querySelectorAll('[data-week-slot]')).toHaveLength(3)
  expect(cell(3).querySelector('.block-brick')).not.toBeNull()
})

it('demonstrates the first eligible span once per coach and stops on input without changing the plan', async () => {
  vi.useFakeTimers()
  const storage = installLocalStorageMock()
  const {open} = placementFixture()
  const ghost = () => document.querySelector('.template-ghost')
  for (const [coach, interrupt] of [['demo-a', 'keydown'], ['demo-b', 'pointerdown'], ['demo-c', 'finish']]) {
    await open(coach)
    await act(async () => vi.advanceTimersByTimeAsync(1700))
    expect(ghost()?.textContent).toContain('Peak')
    expect(Array.from({length:storage.length}, (_,i) => storage.key(i)).some(key => key?.includes(coach))).toBe(true)
    expect(host.querySelector('.template-placement-bar')?.textContent).toContain('W2–W3')
    expect(host.querySelectorAll('[data-template-drop]')).toHaveLength(2)
    if (interrupt === 'finish') await act(async () => vi.advanceTimersByTimeAsync(1400))
    else await act(async () => window.dispatchEvent(interrupt === 'keydown'
      ? new KeyboardEvent('keydown', {key:'Shift'}) : new MouseEvent('pointerdown')))
    expect(ghost()).toBeNull()
    expect(host.querySelector('[data-template-drop], .template-placement-bar, .template-toast')).toBeNull()
    expect(host.querySelector('[data-block-week="2"][data-dow="0"] .block-brick')).not.toBeNull()
    await open(coach, coach + '-remount')
    await act(async () => vi.advanceTimersByTimeAsync(1700))
    expect(ghost()).toBeNull()
  }
})

it('defers an empty shelf until reopened and skips the demo with reduced motion', async () => {
  vi.useFakeTimers()
  installLocalStorageMock()
  const {open, list} = placementFixture()
  list.mockResolvedValueOnce([])
  await open('demo-empty')
  expect(host.textContent).toContain('还没有模板')
  await act(async () => button('沟通').click())
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }))
  await act(async () => button('模板').click())
  await act(async () => vi.advanceTimersByTimeAsync(1700))
  expect(document.querySelector('.template-ghost')).toBeNull()
  vi.unstubAllGlobals()
  await act(async () => button('沟通').click())
  await act(async () => button('模板').click())
  await act(async () => vi.advanceTimersByTimeAsync(1700))
  expect(document.querySelector('.template-ghost')).not.toBeNull()
})

it('publishes three sets of twelve from a blank-intensity template without filling a weight', async () => {
  const template = record('悬垂举腿')
  const ex = template.content.weeks[0].days[0].exercises[0]
  ex.exercise_id = 'leg-raise'
  ex.needs_review = false
  ex.sets = [1,2,3].map(set_number => ({...ex.sets[0], set_number, target_reps:12}))
  vi.spyOn(planTemplates, 'list').mockResolvedValue([{...template, training_days:templateTrainingDays(template.content)}])
  vi.spyOn(planTemplates, 'get').mockResolvedValue(template)
  const save = vi.fn(async (weeks: Week[]) => ({weeks, changedDays:1, degradedRows:0, skippedRows:0}))
  const publish = vi.fn(async () => {})
  await act(async () => root.render(<PlanEditor initialWeeks={blockWeeks([[0]])} weeksCount={1}
    currentPlanId="p" studentName="A" planName="Block" onEditTemplate={() => {}} renderCommunication={() => null}
    onSave={save} onPublish={publish}/>))
  await act(async () => button('模板').click())
  await act(async () => host.querySelector<HTMLButtonElement>('.template-card-pick')!.click())
  await act(async () => button('放进计划', document).click())
  await act(async () => host.querySelector<HTMLElement>('[data-block-week="1"][data-dow="0"]')!.click())
  await act(async () => button('发布给学员').click())
  expect(publish).toHaveBeenCalledOnce()
  const row = save.mock.calls[0][0][0].days[2].rows[0]
  expect(rowToDesired(row)?.sets.map(set => [set.target_reps, set.load_mode, set.target_weight ?? null]))
    .toEqual([[12, 'free_weight', null], [12, 'free_weight', null], [12, 'free_weight', null]])
})

it('shows %1RM selected after adding intensity to a bodyweight template exercise', async () => {
  const template = record()
  const exercise = template.content.weeks[0].days[0].exercises[0]
  exercise.needs_review = false
  exercise.sets[0].load_mode = 'bodyweight'
  const update = vi.spyOn(planTemplates, 'update').mockResolvedValue(template)
  await act(async () => root.render(<TemplateEditor template={template} isNew={false} student="A"
    catalog={new Map()} index={null} onDone={() => {}}/>))
  const card = openBlockDay(host, 1, 2)
  const select = card.querySelector<HTMLSelectElement>('[data-c=int] select')!
  await act(async () => { select.value = 'one_rm'; select.dispatchEvent(new Event('change', {bubbles:true})) })
  expect(select.value).toBe('one_rm')
  await act(async () => inputValue(card.querySelector<HTMLInputElement>('[data-guard-field=intensity]')!, '80'))
  await act(async () => button('完成').click())
  expect(update.mock.calls[0][1].content.weeks[0].days[0].exercises[0].sets[0]).toMatchObject({load_mode:'pct', target_pct:80})
})

it.each([
  ['template', 'cloud'], ['template', 'local'], ['copy', 'cloud'],
])('recovers W7 after %s extension from the %s mirror and updates the published plan', async (action, source) => {
  vi.useFakeTimers()
  const storage = installLocalStorageMock()
  const initial = blockWeeks(Array.from({length:6}, () => [0]))
  const content = templateContent(blockWeeks([[2],[2]]))
  for (const week of content.weeks) week.days[0].exercises[0].needs_review = false
  const template = {...record(), content, weeks_count:2}
  vi.spyOn(planTemplates, 'list').mockResolvedValue([{...template, training_days:templateTrainingDays(content)}])
  vi.spyOn(planTemplates, 'get').mockResolvedValue(template)
  let remote: pending.PendingRevisionResponse | null = null
  vi.spyOn(pending, 'getPendingRevision').mockImplementation(async () => remote)
  vi.spyOn(pending, 'putPendingRevision').mockImplementation(async (id, mirror) => {
    remote = {plan_id:id, version:mirror.version, content_hash:mirror.contentHash, saved_at:mirror.savedAt, content:mirror.content}
    return remote
  })
  vi.spyOn(pending, 'deletePendingRevision').mockResolvedValue()
  const save = vi.fn(async (weeks: Week[]) => ({weeks, changedDays:2, degradedRows:0, skippedRows:0}))
  const render = (key: string) => act(async () => root.render(<PlanEditor key={key} currentPlanId="extended"
    initialWeeks={initial} weeksCount={6} planStartDate="2026-10-19" initialPublished planStatus="published"
    studentName="A" planName="Block" onSave={save} onEditTemplate={() => {}} renderCommunication={() => null}/>))
  await render('initial')
  const dow = action === 'copy' ? 0 : 2
  if (action === 'copy') {
    const header = host.querySelector<HTMLElement>('[data-wnum="6"] .block-week-label')!
    await act(async () => header.dispatchEvent(new MouseEvent('mouseover', {bubbles:true})))
    await act(async () => header.querySelector<HTMLButtonElement>('[aria-label="复制到下一周"]')!.click())
  } else {
    await act(async () => button('模板').click())
    await act(async () => host.querySelector<HTMLButtonElement>('.template-card-pick')!.click())
    await act(async () => button('放进计划', document).click())
    await act(async () => host.querySelector<HTMLElement>('[data-block-week="6"][data-dow="0"]')!.click())
    await act(async () => button('加长到 7 周并放入').click())
  }
  await act(async () => vi.advanceTimersByTimeAsync(4500))
  expect(remote).toMatchObject({content:{weeksCount:7}})
  expect(loadDraftMirror('extended')?.content.weeksCount).toBe(7)
  if (source === 'cloud') storage.clear()
  else remote = null
  await render('reopened')
  await act(async () => button('恢复').click())
  expect(host.querySelectorAll('[data-week-slot]')).toHaveLength(7)
  expect(host.querySelector(`[data-block-week="7"][data-dow="${dow}"] .block-brick`)).not.toBeNull()
  await act(async () => button('更新计划').click())
  expect(save.mock.calls[0][0][6].days[dow].rows[0].exerciseId).toBe(action === 'copy' ? 'w6-0-0' : 'w2-2-0')
})

it('keeps the student and collapse button in the header and creates templates from the shelf', async () => {
  const onEdit = vi.fn()
  const template = record()
  vi.spyOn(planTemplates, 'list').mockResolvedValue([])
  vi.spyOn(planTemplates, 'create').mockResolvedValue(template)
  await act(async () => root.render(<PlanEditor initialWeeks={blockWeeks([[0]])} weeksCount={1}
    studentName="吕子豪" planName="Block" onEditTemplate={onEdit} renderCommunication={() => null}/>))
  await act(async () => button('模板').click())
  const header = host.querySelector('.communication-head')!
  expect(header.textContent).toContain('吕子豪')
  expect(header.lastElementChild).toBe(button('›', header))
  expect(header.textContent).not.toContain('＋')

  const shelf = host.querySelector('.template-shelf')!
  const add = button('＋ 新建模板', shelf)
  expect(add.getAttribute('aria-label') ?? add.textContent).toBe('＋ 新建模板')
  expect(shelf.textContent).toContain('还没有模板')
  await act(async () => add.click())
  await act(async () => button('从这份计划存为模板…', shelf).click())
  const draft = shelf.querySelector('.template-draft')!
  expect(add.compareDocumentPosition(draft) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await act(async () => button('取消', draft).click())
  await act(async () => add.click())
  await act(async () => button('新建空白模板', shelf).click())
  expect(onEdit).toHaveBeenCalledWith(template, true)
})

it('uses pill-shaped shelf controls and opens a right-aligned menu with single-line, full-width actions', async () => {
  // jsdom resolves competing declarations by source order. Load the more specific shelf rules last.
  const style = mountStyles('src/features/plan-editor/components/block-history.css',
    'src/features/chat/communication.css', 'src/features/plan-editor/components/templates.css')
  try {
    const template = record()
    vi.spyOn(planTemplates, 'list').mockResolvedValue([{...template, training_days:templateTrainingDays(template.content)}])
    await act(async () => root.render(<PlanEditor initialWeeks={blockWeeks([[0]])} weeksCount={1}
      studentName="A" planName="Block" onEditTemplate={() => {}} renderCommunication={() => null}/>))
    await act(async () => button('模板').click())
    const shelf = host.querySelector('.template-shelf')!
    const add = button('＋ 新建模板', shelf)
    const more = button('···', shelf)
    await act(async () => add.click())
    const action = button('从这份计划存为模板…')
    expect(getComputedStyle(action.parentElement!).right).toBe('0px')
    expect(getComputedStyle(action).whiteSpace).toBe('nowrap')
    expect(getComputedStyle(action).width).toBe('100%')
    expect(getComputedStyle(action.parentElement!).borderRadius).toBe('999px')
    for (const option of [action, button('新建空白模板', shelf)]) {
      expect(getComputedStyle(option).borderRadius).toBe('999px')
    }
    await act(async () => action.click())
    const draft = shelf.querySelector('.template-draft')!
    const cancel = button('取消', draft)
    const save = button('存为模板', draft)
    for (const control of [add, more, cancel, save]) {
      expect(getComputedStyle(control).borderRadius).toBe('999px')
    }
    for (const control of [add, more, cancel]) {
      expect(getComputedStyle(control).backgroundColor).toBe('rgb(255, 255, 255)')
      expect(getComputedStyle(control).borderTopStyle).toBe('solid')
    }
    expect(getComputedStyle(save).color).toBe('rgb(255, 255, 255)')
    expect(getComputedStyle(save).backgroundColor).toBe('rgb(17, 24, 39)')
  } finally { style.remove() }
})

it('gives empty template days a light solid border and keeps ordinary bricks unobtrusive', async () => {
  const style = mountStyles('src/features/plan-editor/components/block-grid.css', 'src/features/plan-editor/components/templates.css')
  try {
    const template = record()
    template.content.weeks[0].days[0].exercises[0].needs_review = false
    await act(async () => root.render(<TemplateEditor template={template} isNew={false}
      student="A" catalog={new Map()} index={null} onDone={() => {}}/>))
    const plus = host.querySelector('.block-empty')!
    const cell = getComputedStyle(plus.closest('.block-cell')!)
    expect(cell.borderStyle).toBe('solid')
    expect(cell.borderColor).toBe('rgb(229, 231, 235)')
    expect(getComputedStyle(plus).color).toBe('rgb(156, 163, 175)')
    expect(getComputedStyle(host.querySelector('.block-brick')!).borderColor).toBe('rgb(229, 231, 235)')
  } finally { style.remove() }
})

it('autosaves a rename while a new exercise is unbound or has zero sets, then saves the completed row', async () => {
  vi.useFakeTimers()
  const template = record()
  const update = vi.spyOn(planTemplates, 'update').mockResolvedValue(template)
  const index = new ExerciseIndex([{ id:'press', name:'测试推举', name_en:null, exercise_type:'accessory',
    main_lift_family:null, is_competition_lift:false, muscle_groups:[], equipment:[], movement_pattern:[],
    competition_stance:null, created_by_coach_id:null, created_at:'2026-12-11' }])
  await act(async () => root.render(<TemplateEditor template={template} isNew={false}
    student="A" catalog={new Map()} index={index} onDone={() => {}}/>))
  const card = openBlockDay(host,1,0)
  await act(async () => card.querySelector<HTMLButtonElement>('[data-add-tier="aux"]')!.click())
  const row = card.querySelector<HTMLElement>('.exrow')!
  const name = row.querySelector<HTMLInputElement>('[data-c="name"] input')!
  const tick = () => act(async () => vi.advanceTimersByTimeAsync(1000))
  await tick()
  expect(host.textContent).not.toContain('保存失败，重试')
  expect(update).not.toHaveBeenCalled()

  await act(async () => inputValue(name, '测试'))
  await act(async () => host.querySelector('[data-popover] [role="option"]')!
    .dispatchEvent(new MouseEvent('mousedown', {bubbles:true})))
  await act(async () => inputValue(host.querySelector<HTMLInputElement>('[aria-label="模板名称"]')!, 'New name'))
  await tick()
  expect(update.mock.calls.map(([,body]) => body)).toEqual([{name:'New name', content:template.content}])
  expect(name.value).toBe('测试推举')

  await act(async () => inputValue(row.querySelector<HTMLInputElement>('[data-c="sets"] input')!, '2'))
  await act(async () => inputValue(row.querySelector<HTMLInputElement>('[data-c="reps"] input')!, '5'))
  await tick()
  expect(update.mock.calls.at(-1)?.[1].content.weeks[0].days[0].exercises[0]).toMatchObject({
    exercise_id:'press', sets:[{target_reps:5}, {target_reps:5}],
  })
})

it('reserves the review highlight for flagged exercises when adding a selected template row', async () => {
  const style = mountStyles('src/features/plan-editor/components/block-grid.css',
    'src/features/plan-editor/import/import.css', 'src/features/plan-editor/components/templates.css')
  try {
    await act(async () => root.render(<TemplateEditor template={record()} isNew={false}
      student="A" catalog={new Map()} index={null} onDone={() => {}}/>))
    const card = openBlockDay(host,1,2)
    await act(async () => card.querySelector<HTMLButtonElement>('[data-add-tier="aux"]')!.click())
    const selected = card.querySelector('.exrow.row-sel')!
    expect(selected.hasAttribute('data-import-doubt')).toBe(false)
    expect(getComputedStyle(selected).backgroundColor).toBe('rgb(238, 240, 242)')
    expect(getComputedStyle(card.querySelector('.exrow[data-import-doubt="true"]')!).backgroundColor).toBe('rgb(255, 251, 235)')
  } finally { style.remove() }
})

it('keeps the saved exercise while its sets are being retyped and another edit is saved', async () => {
  vi.useFakeTimers()
  const template = record()
  const update = vi.spyOn(planTemplates, 'update').mockResolvedValue(template)
  await act(async () => root.render(<TemplateEditor template={template} isNew={false}
    student="A" catalog={new Map()} index={null} onDone={() => {}}/>))
  const sets = openBlockDay(host,1,2).querySelector<HTMLInputElement>('[data-c="sets"] input')!
  await act(async () => inputValue(sets, '0'))
  await act(async () => inputValue(host.querySelector<HTMLInputElement>('[aria-label="模板名称"]')!, 'Renamed'))
  await act(async () => vi.advanceTimersByTimeAsync(950))
  expect(update.mock.calls[0][1]).toEqual({name:'Renamed', content:template.content})
  expect(isReloadBlocked()).toBe(true)
  await act(async () => inputValue(sets, '3'))
  await act(async () => vi.advanceTimersByTimeAsync(950))
  expect(update.mock.calls.at(-1)?.[1].content.weeks[0].days[0].exercises[0].sets).toHaveLength(3)
})

it('shows an old empty Saturday as inactive in the overview and its card after loading the template', async () => {
  const template = record()
  template.content.weeks[0].days.push({day_of_week:6, exercises:[]})
  vi.spyOn(planTemplates, 'get').mockResolvedValue(template)
  vi.spyOn(planTemplates, 'list').mockResolvedValue([{...template, training_days:[[false,false,true,false,false,true,false]]}])
  await act(async () => root.render(<PlanEditor initialWeeks={blockWeeks([[0]])} weeksCount={1}
    studentName="A" planName="Block" onEditTemplate={() => {}} renderCommunication={() => null}/>))
  await act(async () => button('模板').click())
  await act(async () => host.querySelector<HTMLButtonElement>('.template-card-pick')!.click())
  const grid = document.querySelector<HTMLElement>('.template-overview-grid')!
  expect(grid.style.gridTemplateColumns).toBe('32px 26px 26px minmax(0,1fr) 26px 26px 26px 26px')
  expect(host.querySelectorAll('.template-card-pick [data-training]')).toHaveLength(1)
})
