import { act, Profiler } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PlanEditor } from './PlanEditor'
import { blockWeeks } from './blockGridTestUtils'
import { installLocalStorageMock } from '../../test/localStorageMock'
import * as mirror from './draftMirror'
import { putPendingRevision } from '../../api/pendingRevision'

vi.mock('../../api/pendingRevision', () => ({
  getPendingRevision: vi.fn(async () => null),
  putPendingRevision: vi.fn(async () => ({ saved_at: '2026-12-09T00:00:00Z' })),
  deletePendingRevision: vi.fn(async () => {}),
}))

interface Fiber {
  tag: number
  flags: number
  child: Fiber | null
  sibling: Fiber | null
  alternate: Fiber | null
}

// React 18's PerformedWork flag counts component executions in the committed tree.
// Shared child lists are bailouts; their flags belong to an earlier commit.
function rendered(fiber: Fiber): number {
  let count = [0, 1, 11, 14, 15].includes(fiber.tag) && (fiber.flags & 1) ? 1 : 0
  if (fiber.alternate && fiber.child === fiber.alternate.child) return count
  const previous = new Set<Fiber>()
  for (let c = fiber.alternate?.child; c; c = c.sibling) previous.add(c)
  for (let c = fiber.child; c; c = c.sibling) if (!previous.has(c)) count += rendered(c)
  return count
}

async function sample(size: number) {
  installLocalStorageMock()
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const weeks = blockWeeks(Array.from({ length: size }, () => [0, 2, 4]), 6)
  const compute = mirror.draftContentHash
  let duringRender = 0
  const hash = vi.spyOn(mirror, 'draftContentHash').mockImplementation(content => {
    if (new Error().stack?.includes('renderWithHooks')) duringRender++
    return compute(content)
  })
  const internal = root as unknown as { _internalRoot: { current: Fiber } }
  let runs = 0
  const $ = <T extends HTMLElement>(selector: string) => {
    const node = host.querySelector<T>(selector)
    if (!node) throw Error(selector)
    return node
  }
  const measure = async (action: () => void) => {
    runs = 0
    duringRender = 0
    hash.mockClear()
    await act(async () => { action(); await new Promise(resolve => setTimeout(resolve, 0)) })
    return { runs, hashes: hash.mock.calls.length, duringRender }
  }
  try {
    await act(async () => root.render(<Profiler id="plan" onRender={()=>{ runs += rendered(internal._internalRoot.current) }}>
      <PlanEditor currentPlanId="perf-fixture" planStartDate="2026-10-19" onSave={vi.fn()} initialWeeks={weeks} weeksCount={size} planName="周期" studentName="学员" />
    </Profiler>))
    const layout = await measure(() => $('button[aria-pressed="false"][aria-label="按天排"]').click())
    const button = await measure(() => $('.show-actuals').click())
    const columnButton = $('.block-column button')
    const menu = await measure(() => columnButton.click())
    expect(host.querySelector('.block-column select')).not.toBeNull()
    act(() => columnButton.click())
    await act(async () => $('[data-block-week="1"][data-dx="0"]').click())
    const note = $<HTMLTextAreaElement>('[data-c="note"] textarea')
    const type = await measure(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, '字')
      note.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => $('[data-plan-cell="sets"] input').focus())
    const cell = await measure(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab', bubbles: true, cancelable: true,
    })))
    expect($('.plan-cell-selected').dataset.planCell).toBe('reps')
    await act(async () => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
    const saved = mirror.loadDraftMirror('perf-fixture')
    expect(saved?.content.weeks[0].days[0].rows[0].note).toBe('字')
    expect(vi.mocked(putPendingRevision).mock.lastCall?.[1].contentHash).toBe(saved?.contentHash)
    return { type, cell, layout, button, menu }
  } finally {
    act(() => root.unmount())
    host.remove()
    hash.mockRestore()
    localStorage.removeItem('meetpr.plan-editor.block-layout')
  }
}

it('bounds renders for one character and an adjacent selection independently of plan length', async () => {
  const small = await sample(4)
  const large = await sample(16)
  for (const key of ['type', 'cell', 'menu'] as const) {
    expect(small[key].runs).toBeGreaterThan(0)
    expect.soft(large[key].runs, key).toBeLessThanOrEqual(small[key].runs + 2)
  }
})

it('hashes once per edit at most and skips hashing on navigation and display changes', async () => {
  const { type, cell, layout, button, menu } = await sample(4)
  expect.soft(type.duringRender).toBe(0)
  expect([layout.hashes, button.hashes, menu.hashes, cell.hashes, type.hashes]).toEqual([0, 0, 0, 0, 1])
})
