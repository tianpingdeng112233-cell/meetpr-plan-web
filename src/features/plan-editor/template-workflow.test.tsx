import { answerPrompt } from '../../test/prompt'
const measured = vi.hoisted(() => vi.fn())
vi.mock('../../analytics/coach', () => ({ captureCoach: () => ({ track: measured, id: () => 'operation' }) }))

import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as pending from '../../api/pendingRevision'
import { loadDraftMirror } from './draftMirror'
import { warmupTemplates } from '../../api/warmups'
import type { WarmupTemplate } from '../../api/types'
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

function cssRules(style: HTMLStyleElement) {
  return Array.from(style.sheet!.cssRules).filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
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

function warmup(id = 'g', name = '通用热身'): WarmupTemplate {
  return {id,name,families:['all'],created_at:id,updated_at:'v1',content:{items:[
    {kind:'heading',text:'激活'},{kind:'exercise',exercise_id:'x',name:'死虫',volume:'5 次',note:'慢'},
  ]}}
}

async function openWarmupShelf(weeks = blockWeeks([[0]]), props: Partial<import('./PlanEditor').PlanEditorProps> = {}) {
  installLocalStorageMock()
  vi.spyOn(planTemplates,'list').mockResolvedValue([])
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={weeks.length} studentName="A"
    planName="Plan" coachId="me" onEditTemplate={vi.fn()} renderCommunication={() => <div/>} {...props} />))
  await act(async () => button('模板').click())
  expect(button('计划').getAttribute('aria-pressed')).toBe('true')
  await act(async () => button('热身').click())
}

it('139 删模板与 6 秒撤销同步周格，手动和先后仍在', async () => {
  vi.useFakeTimers()
  const weeks = blockWeeks([[0]])
  weeks[0].days[0].warmupOverrides = {added:['m'], removed:[],order:['m','g']}
  const manual = {...warmup('m','自选'),families:[]}
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([warmup(),manual])
  vi.spyOn(warmupTemplates,'remove').mockResolvedValue()
  const restore = vi.spyOn(warmupTemplates,'restore').mockResolvedValue(manual)
  await openWarmupShelf(weeks)
  expect(host.querySelector('.warmup-summary')?.textContent).toContain('自选 + 通用热身')
  expect(host.querySelector('.warmup-card')?.textContent).toContain('1 项')
  const remove = () => host.querySelector<HTMLButtonElement>('[aria-label="删除「自选」"]')!.click()
  await act(async () => remove())
  expect(host.querySelector('.warmup-summary')?.textContent).not.toContain('自选')
  expect(host.textContent).toContain('已删除「自选」')
  await act(async () => vi.advanceTimersByTimeAsync(5999))
  await act(async () => button('撤销').click())
  expect(restore).toHaveBeenCalledWith('m')
  expect(host.querySelector('.warmup-summary')?.textContent).toContain('自选 + 通用热身')
  await act(async () => remove())
  await act(async () => vi.advanceTimersByTimeAsync(6000))
  expect(host.textContent).not.toContain('已删除「自选」')
})

it.each(['404','empty','retry'])('139 %s 带历史已发布老计划打开收起不保存', async scenario => {
  vi.useFakeTimers()
  const list = vi.spyOn(warmupTemplates,'list').mockResolvedValue([])
  if (scenario !== 'empty') list.mockRejectedValueOnce(new ApiException(scenario === '404' ? 404 : 500,'error'))
  const weeks = blockWeeks([[0]])
  weeks[0].days[0].rows[0].hasLogs = true
  const onSave = vi.fn()
  if (scenario === '404') {
    vi.spyOn(planTemplates,'list').mockResolvedValue([])
    await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A"
      planName="Plan" coachId="me" onSave={onSave} initialPublished onEditTemplate={vi.fn()} renderCommunication={() => <div/>} />))
    await act(async () => button('模板').click())
    expect(host.textContent).not.toContain('热身')
  } else {
    await openWarmupShelf(weeks, { onSave,initialPublished:true })
    if (scenario === 'retry') await act(async () => button('重试').click())
    expect(host.textContent).toContain('还没有热身模板')
  }
  const card = openBlockDay(host)
  expect(card.querySelector('.warmup-day')).toBeNull()
  await blockKey('Escape')
  await act(async () => vi.advanceTimersByTimeAsync(4000))
  expect(host.textContent).not.toContain('未更新')
  expect(onSave).not.toHaveBeenCalled()
})

const warmupDialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="热身模板"]')!
const warmupInput = (label: string) => warmupDialog().querySelector<HTMLInputElement>('[aria-label="'+label+'"]')!
const finishWarmup = () => act(async () => button('完成',warmupDialog()).click())
const editWarmup = async () => act(async () => host.querySelector<HTMLButtonElement>('.warmup-card button')!.click())

it('139 新建空白 Esc 不留模板，三族与通用互斥，800ms 整份存，完成提示 usage', async () => {
  vi.useFakeTimers()
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([])
  const create = vi.spyOn(warmupTemplates,'create').mockImplementation(async (id,body) => ({...warmup(id),...body}))
  const usage = vi.spyOn(warmupTemplates,'usage').mockResolvedValue({days:7})
  await openWarmupShelf()
  await act(async () => button('＋ 新建热身模板').click())
  expect(document.activeElement).toBe(warmupInput('模板名称'))
  await blockKey('Escape')
  expect(warmupDialog()).toBeNull()
  expect(create).not.toHaveBeenCalled()
  await act(async () => button('＋ 新建热身模板').click())
  for (const label of ['硬拉族','通用','深蹲族','卧推族']) await act(async () => button(label,warmupDialog()).click())
  expect(warmupDialog().textContent).toContain('排了深蹲、卧推或其变式的训练日，自动带上这套热身。')
  await act(async () => vi.advanceTimersByTimeAsync(799))
  expect(create).not.toHaveBeenCalled()
  await act(async () => vi.advanceTimersByTimeAsync(1))
  expect(create).toHaveBeenCalledWith(expect.any(String),{name:'未命名热身',families:['squat','bench'],content:{items:[]}})
  await finishWarmup()
  expect(usage).toHaveBeenCalledWith(create.mock.calls[0][0])
  expect(host.textContent).toContain('已更新 7 个还没练的训练日')
})

it('139 模板预览连续编号、待选行不存，小标题键盘排序，关闭等待在途保存', async () => {
  vi.useFakeTimers()
  const item = warmup()
  let ack!: (value: WarmupTemplate) => void
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([item])
  vi.spyOn(warmupTemplates,'usage').mockResolvedValue({days:0})
  const update = vi.spyOn(warmupTemplates,'update').mockImplementationOnce(() => new Promise(resolve => { ack = resolve }))
    .mockResolvedValueOnce({...item,updated_at:'v3'})
  await openWarmupShelf()
  await editWarmup()
  expect(warmupDialog().textContent).toContain('5 次 · 慢')
  await act(async () => warmupDialog().querySelector('button[draggable]')!.dispatchEvent(
    new KeyboardEvent('keydown',{key:'ArrowDown',altKey:true,bubbles:true})))
  expect(warmupDialog().querySelector('.warmup-phone h3')?.textContent).toBe('通用热身')
  await act(async () => vi.advanceTimersByTimeAsync(850))
  expect(update.mock.calls[0][1].content.items[0].kind).toBe('exercise')
  await act(async () => button('＋ 动作',warmupDialog()).click())
  await act(async () => inputValue(document.activeElement as HTMLInputElement,'没绑定'))
  await act(async () => inputValue(warmupInput('容量'),'每侧 6 次'))
  expect(warmupDialog().querySelector('.warmup-phone')?.textContent).not.toContain('没绑定')
  await finishWarmup()
  expect(warmupDialog()).toBeTruthy()
  await act(async () => ack({...item,updated_at:'v2'}))
  expect(update.mock.calls.map(([,body,version]) => [body.content.items.length,version])).toEqual([[2,'v1'],[2,'v2']])
  expect(warmupDialog()).toBeNull()
  expect(host.textContent).toContain('1 行没选动作，未保存')
})

it.each(['conflict','retry'])('139 保存失败关前重试，冲突 %s 不覆盖不丢本地内容', async scenario => {
  vi.useFakeTimers()
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([warmup()])
  vi.spyOn(warmupTemplates,'usage').mockResolvedValue({days:0})
  const update = vi.spyOn(warmupTemplates,'update').mockRejectedValue(scenario === 'conflict'
    ? new ApiException(409,'warmup_template_conflict') : new Error('offline'))
  await openWarmupShelf()
  await editWarmup()
  await act(async () => inputValue(warmupInput('模板名称'),'本地改动'))
  await act(async () => vi.advanceTimersByTimeAsync(900))
  await finishWarmup()
  expect(warmupInput('模板名称').value).toBe('本地改动')
  expect(isReloadBlocked()).toBe(true)
  if (scenario === 'conflict') {
    expect(update).toHaveBeenCalledOnce()
    expect(warmupDialog().textContent).toContain('请刷新')
  } else {
    expect(update).toHaveBeenCalledTimes(2)
    update.mockResolvedValue({...warmup(),name:'本地改动',updated_at:'v2'})
    await act(async () => button('保存失败，重试',warmupDialog()).click())
    await finishWarmup()
    expect(warmupDialog()).toBeNull()
    expect(host.textContent).toContain('本地改动')
  }
})

it('139 就地新建辅助热身动作、同名复用，拼音别名和输入法回车，右下角避边', async () => {
  const exercise = (id:string,name:string,custom=false) => ({
    id,name,name_en:null,exercise_type:'accessory' as const,main_lift_family:null,is_competition_lift:false,
    muscle_groups:[],equipment:[],movement_pattern:[],competition_stance:null,created_by_coach_id:custom?'me':null,created_at:'',
  })
  const index = new ExerciseIndex([exercise('mine','死虫',true),exercise('system','死虫'),exercise('bench','竞技卧推')])
  const onCreateExercise = vi.fn(async ({name}:{name:string}) => ({id:'fresh',name}))
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([])
  const create = vi.spyOn(warmupTemplates,'create').mockImplementation(async (id,body) => ({...warmup(id),...body}))
  vi.spyOn(warmupTemplates,'usage').mockResolvedValue({days:0})
  await openWarmupShelf(undefined,{exerciseIndex:index,onCreateExercise})
  await act(async () => button('＋ 新建热身模板').click())
  const field = warmupInput('动作')
  vi.spyOn(field,'getBoundingClientRect').mockReturnValue(new DOMRect(window.innerWidth-30,window.innerHeight-35,25,28))
  const type = async (value:string, input = field) => act(async () => {input.focus(); inputValue(input,value)})
  const enter = async (input:HTMLInputElement,isComposing = false) => act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Enter',isComposing}))
  })
  await type('卧推')
  const menu = document.querySelector<HTMLElement>('.warmup-options')!
  expect(menu.textContent).toContain('竞技卧推')
  expect(parseFloat(menu.style.left)).toBeLessThan(window.innerWidth-235)
  expect(parseFloat(menu.style.top)).toBeLessThan(window.innerHeight-70)
  await type('sichong')
  expect(menu.textContent).toContain('死虫')
  await type('猫式新动作')
  await enter(field,true)
  expect(onCreateExercise).not.toHaveBeenCalled()
  await enter(field)
  expect(onCreateExercise).toHaveBeenCalledWith({name:'猫式新动作',exerciseType:'accessory',movementPattern:'warm_up'})
  for (const value of ['猫式新动作','死虫']) {
    await act(async () => button('＋ 动作',warmupDialog()).click())
    const next = document.activeElement as HTMLInputElement
    await type(value,next)
    await enter(next)
    expect(document.activeElement).toBe(next.closest('.warmup-row')!.querySelector('[aria-label="容量"]'))
  }
  expect(onCreateExercise).toHaveBeenCalledOnce()
  expect(warmupDialog().querySelectorAll('.warmup-exercise')).toHaveLength(3)
  await finishWarmup()
  expect(create.mock.calls[0][1].content.items.map(row => row.kind === 'exercise' && row.exercise_id)).toEqual(['fresh','fresh','mine'])
})

it('139 首次创建回包丢失后用同 id 重试，收到旧版本再保存最新编辑',async () => {
  vi.useFakeTimers()
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([])
  const first = {...warmup('g','第一次'),families:[],content:{items:[]}}
  const create = vi.spyOn(warmupTemplates,'create').mockRejectedValueOnce(new Error('offline'))
    .mockImplementationOnce(async id => ({...first,id}))
  const update = vi.spyOn(warmupTemplates,'update').mockResolvedValue({...first,name:'最新',updated_at:'v2'})
  vi.spyOn(warmupTemplates,'usage').mockResolvedValue({days:0})
  await openWarmupShelf()
  await act(async () => button('＋ 新建热身模板').click())
  await act(async () => inputValue(warmupInput('模板名称'),'第一次'))
  await act(async () => vi.advanceTimersByTimeAsync(800))
  await act(async () => inputValue(warmupInput('模板名称'),'最新'))
  await finishWarmup()
  expect(create.mock.calls[1][0]).toBe(create.mock.calls[0][0])
  expect(update).toHaveBeenCalledWith(create.mock.calls[0][0],{name:'最新',families:[],content:{items:[]}},'v1')
})

it('139 连续新建深蹲、卧推、通用三套，周格实时匹配，容量待选不进模板', async () => {
  const weeks = blockWeeks([[0,1]])
  const index = new ExerciseIndex((['squat','bench'] as const).map((family,i) => ({
    id:weeks[0].days[i].rows[0].exerciseId!,name:family,name_en:null,main_lift_family:family,exercise_type:'main_lift',
    is_competition_lift:false,muscle_groups:[],equipment:[],movement_pattern:[],competition_stance:null,created_by_coach_id:null,created_at:'',
  })))
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([])
  let sequence = 0
  const create = vi.spyOn(warmupTemplates,'create').mockImplementation(async (id,body) =>
    ({...warmup(id),...body,created_at:String(++sequence)}))
  vi.spyOn(warmupTemplates,'usage').mockResolvedValue({days:0})
  await openWarmupShelf(weeks,{exerciseIndex:index})
  for (const name of ['深蹲族','卧推族','通用']) {
    await act(async () => button('＋ 新建热身模板').click())
    expect(warmupInput('模板名称').value).toBe('')
    await act(async () => inputValue(warmupInput('模板名称'),name+'热身'))
    await act(async () => button(name,warmupDialog()).click())
  }
  await act(async () => inputValue(warmupInput('容量'),'两组'))
  expect(warmupDialog().textContent).toContain('待选')
  await finishWarmup()
  expect(create.mock.calls.map(([,b])=>b.content.items)).toEqual([[],[],[]])
  expect([...host.querySelectorAll<HTMLElement>('.warmup-summary')].map(s=>s.title)).toEqual(['深蹲族热身 + 通用热身','卧推族热身 + 通用热身'])
})

it('139 100 套时提示上限，并发达到上限后允许保留草稿删除其他模板再存', async () => {
  vi.useFakeTimers()
  const items = Array.from({length:100},(_,i) => warmup(String(i),'热身'+i))
  vi.spyOn(warmupTemplates,'list').mockResolvedValue(items)
  vi.spyOn(warmupTemplates,'remove').mockResolvedValue()
  const create = vi.spyOn(warmupTemplates,'create').mockRejectedValueOnce(new ApiException(409,'warmup_template_limit'))
    .mockImplementationOnce(async (id,body) => ({...warmup(id),...body}))
  vi.spyOn(warmupTemplates,'usage').mockResolvedValue({days:0})
  await openWarmupShelf()
  expect(button('＋ 新建热身模板').disabled).toBe(true)
  const remove = () => act(async () => host.querySelector<HTMLButtonElement>('.warmup-delete')!.click())
  await remove()
  await act(async () => button('＋ 新建热身模板').click())
  await act(async () => inputValue(warmupInput('模板名称'),'新稿'))
  await act(async () => vi.advanceTimersByTimeAsync(800))
  expect(warmupDialog().textContent).toContain('已有 100 套')
  await remove()
  expect(warmupInput('模板名称').value).toBe('新稿')
  await finishWarmup()
  expect(host.textContent).toContain('新稿')
  expect(create).toHaveBeenCalledTimes(2)
})

it('139 鼠标拖小标题和胶囊，Tab 与 Enter 留给按钮，移回后未改',async () => {
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([warmup(),warmup('m','激活')])
  await openWarmupShelf()
  const drag = (from: Element, to: Element) => {
    for (const type of ['dragstart','dragover','drop']) {
      const e = new MouseEvent(type,{bubbles:true,cancelable:true,clientX:1,clientY:1})
      Object.defineProperty(e,'dataTransfer',{value:{setData:vi.fn()}})
      act(() => (type === 'dragstart' ? from : to).dispatchEvent(e))
    }
  }
  await editWarmup()
  const rows = () => warmupDialog().querySelectorAll('.warmup-row')
  const move = () => drag(rows()[0].querySelector('button')!,rows()[1])
  move()
  expect(warmupDialog().querySelector('.warmup-phone h3')?.textContent).toBe('通用热身')
  move()
  expect(warmupDialog().querySelector('.warmup-phone h3')?.textContent).toBe('激活')
  await finishWarmup()
  const card = openBlockDay(host)
  const chips = () => card.querySelectorAll<HTMLButtonElement>('.warmup-chip')
  drag(chips()[0],chips()[1])
  expect(chips()[0].title).toBe('激活')
  drag(chips()[0],chips()[1])
  expect(chips()[0].title).toBe('通用热身')
  for (const key of ['Tab','Enter','Backspace','Delete']) {
    const event = new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})
    act(() => chips()[0].dispatchEvent(event))
    expect(event.defaultPrevented).toBe(false)
  }
})

it('139 窄窗口弹层限制在可见范围，七列热身可折两行、长名省略、胶囊换行',async () => {
  vi.stubGlobal('innerWidth',390)
  vi.stubGlobal('innerHeight',580)
  const list = ['a','b','c'].map(id => warmup(id,id.repeat(60)))
  vi.spyOn(warmupTemplates,'list').mockResolvedValue(list)
  await openWarmupShelf(blockWeeks([[0,1,2,3,4,5,6]]))
  const style = mountStyles('src/features/plan-editor/components/block-grid.css','src/features/plan-editor/components/warmups.css')
  try {
    expect(getComputedStyle(host.querySelector('.warmup-card strong')!).textOverflow).toBe('ellipsis')
    const summaries = host.querySelectorAll<HTMLElement>('.warmup-summary')
    expect(summaries).toHaveLength(7)
    const last = summaries[6]
    expect(last.title).toBe(list.map(item => item.name).join(' + '))
    expect(getComputedStyle(last).maxWidth).toBe('100%')
    expect(getComputedStyle(last).overflow).toBe('hidden')
    const names = getComputedStyle(last.querySelector('span')!)
    expect(names.whiteSpace).toBe('normal')
    expect(names.overflowWrap).toBe('anywhere')
    expect(parseFloat(names.minWidth)).toBe(0)
    expect(names.display).toBe('-webkit-box')
    // jsdom omits vendor-prefixed declarations from computed styles.
    const clamp = cssRules(style).find(rule => rule.style.getPropertyValue('-webkit-line-clamp')
      && last.querySelector('span')!.matches(rule.selectorText))?.style
    expect(clamp?.getPropertyValue('-webkit-box-orient')).toBe('vertical')
    expect(clamp?.getPropertyValue('-webkit-line-clamp')).toBe('2')
    expect(names.overflow).toBe('hidden')
    expect(names.textOverflow).toBe('ellipsis')
    await editWarmup()
    const box = warmupDialog().style
    expect(parseFloat(box.right)+parseFloat(box.maxWidth)).toBeLessThan(window.innerWidth)
    expect(parseFloat(box.top)+parseFloat(box.maxHeight)).toBeLessThan(window.innerHeight)
    await finishWarmup()
    const card = openBlockDay(host)
    expect(getComputedStyle(card.querySelector('.warmup-day > div')!).flexWrap).toBe('wrap')
    expect(getComputedStyle(card.querySelector('.warmup-chip')!).maxWidth).toBe('100%')
    expect(getComputedStyle(card.querySelector('.warmup-chip span')!).textOverflow).toBe('ellipsis')
  } finally { style.remove() }
})

it.each(['成功','失败'])('139 就地新建%s在 inert 解除后恢复同一行焦点，接着输入不丢绑定', async outcome => {
  let resolve!: (hit: {id:string; name:string}) => void
  let reject!: (error:Error) => void
  const request = new Promise<{id:string; name:string}>((ok,fail) => { resolve = ok; reject = fail })
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([])
  const create = vi.spyOn(warmupTemplates,'create').mockImplementation(async (id,body) => ({...warmup(id),...body}))
  vi.spyOn(warmupTemplates,'usage').mockResolvedValue({days:0})
  await openWarmupShelf(undefined,{ onCreateExercise: () => request })
  await act(async () => button('＋ 新建热身模板').click())
  await act(async () => button('＋ 动作',warmupDialog()).click())
  const row = warmupDialog().querySelector('.warmup-row:last-child')!
  const name = row.querySelector<HTMLInputElement>('[aria-label="动作"]')!
  const volume = row.querySelector<HTMLInputElement>('[aria-label="容量"]')!
  await act(async () => inputValue(name,'新动作'))
  // jsdom permits focus under inert. Record the actual DOM state at the instant of focus.
  const focusEvents: [Element,boolean][] = []
  row.addEventListener('focusin',event => {
    const field = event.target as HTMLElement
    focusEvents.push([field, !!field.closest('[inert]')])
  })
  await act(async () => name.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})))
  expect(warmupDialog().hasAttribute('inert')).toBe(true)
  act(() => name.blur())
  const success = outcome === '成功'
  await act(async () => success ? resolve({id:'custom',name:'新动作'}) : reject(new Error('offline')))
  expect(warmupDialog().hasAttribute('inert')).toBe(false)
  const target = success ? volume : name
  expect(focusEvents).toEqual([[target,false]])
  expect(document.activeElement).toBe(target)
  if (!success) {
    expect(name.value).toBe('新动作')
    expect(row.querySelector('[role="alert"]')).not.toBeNull()
    return
  }
  await act(async () => inputValue(document.activeElement as HTMLInputElement,'2 组'))
  expect(name.value).toBe('新动作')
  expect(row.textContent).not.toContain('待选')
  await finishWarmup()
  expect(create.mock.calls[0][1].content.items).toEqual([{kind:'exercise',exercise_id:'custom',volume:'2 组',note:null}])
})

it('139 热身面板在侧栏按钮样式下保留单层卡片、灰标签、白底虚线新建和无边分段',async () => {
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([warmup()])
  await openWarmupShelf()
  // jsdom uses source order for ties and higher specificity alike.
  const style = mountStyles('src/features/plan-editor/components/block-history.css',
    'src/features/chat/communication.css','src/features/plan-editor/components/templates.css',
    'src/features/plan-editor/components/warmups.css')
  try {
    const rail = host.querySelector('.block-history')!
    const card = rail.querySelector('.warmup-card')!
    const pick = card.querySelector('button')!
    const remove = card.querySelector('.warmup-delete')!
    const label = pick.querySelector('span')!
    const add = button('＋ 新建热身模板',rail)
    const plan = button('计划',rail)
    const selected = button('热身',rail)
    // Verify each border also beats the later ".block-history button" in a browser.
    const rules = cssRules(style)
    for (const control of [plan,selected,pick,remove,add]) {
      expect(rules.some(rule => rule.style.border && rule.selectorText.split(',').some(selector =>
        selector.includes('.block-history ') && selector.includes('.warmup-') && control.matches(selector)))).toBe(true)
    }
    expect(getComputedStyle(card).background).toBe('var(--card-bg)')
    expect(getComputedStyle(card).border).toBe('1px solid var(--line)')
    expect(getComputedStyle(label).background).toBe('var(--tag-neutral-bg)')
    expect(getComputedStyle(label).borderRadius).toBe('var(--r-pill)')
    expect(getComputedStyle(add).background).toBe('var(--card-bg)')
    expect(getComputedStyle(add).border).toBe('1px dashed var(--bd)')
    expect(getComputedStyle(add).borderRadius).toBe('12px')
    expect(getComputedStyle(selected).background).toBe('var(--card-bg)')
    for (const control of [plan,pick,remove]) {
      expect(getComputedStyle(control).backgroundColor).toBe('rgba(0, 0, 0, 0)')
      expect(getComputedStyle(control).borderTopWidth).toBe('0px')
    }
    await editWarmup()
    expect(getComputedStyle(card).borderColor).toBe('var(--ink)')
  } finally { style.remove() }
})

it.each([true,false,null])('139 删除最后一套模板后，定格日保留当时名称和状态 %s，空日隐藏', async done => {
  const weeks = blockWeeks([[0,1]])
  weeks[0].days[0].warmupFrozen = {names:done === null ? [] : ['定格时的名字'],done:!!done}
  vi.spyOn(warmupTemplates,'list').mockResolvedValue([warmup()])
  vi.spyOn(warmupTemplates,'remove').mockResolvedValue()
  await openWarmupShelf(weeks)
  await act(async () => host.querySelector<HTMLButtonElement>('.warmup-card .warmup-delete')!.click())
  expect(host.textContent).toContain('还没有热身模板')
  const summaries = [...host.querySelectorAll<HTMLElement>('.warmup-summary')].map(el => el.title)
  expect(summaries).toEqual(done === null ? [] : ['定格时的名字'])
  const frozen = openBlockDay(host,1,0).querySelector('.warmup-day')
  if (done === null) expect(frozen).toBeNull()
  else {
    expect(frozen?.textContent).toContain(done ? '✓ 已做' : '没做')
    const chip = frozen?.querySelector<HTMLButtonElement>('.warmup-chip')
    expect(chip?.textContent).toBe('定格时的名字')
    expect(chip?.disabled).toBe(true)
  }
  await blockKey('Escape')
  expect(openBlockDay(host,1,1).querySelector('.warmup-day')).toBeNull()
})

it('139 模板加载失败先隐藏，重试返回空列表后恢复定格热身', async () => {
  const weeks = blockWeeks([[0]])
  weeks[0].days[0].warmupFrozen = {names:['历史热身'],done:true}
  vi.spyOn(warmupTemplates,'list').mockRejectedValueOnce(new ApiException(500,'error')).mockResolvedValue([])
  await openWarmupShelf(weeks)
  const card = openBlockDay(host)
  expect(card.querySelector('.warmup-day')).toBeNull()
  await act(async () => button('重试').click())
  expect(card.querySelector('.warmup-chip')?.textContent).toBe('历史热身')
  expect(card.querySelector('.warmup-day')?.textContent).toContain('✓ 已做')
})
