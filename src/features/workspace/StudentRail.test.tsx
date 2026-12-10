import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { CoachStudent } from '../../api/types'
import { StudentRail } from './StudentRail'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
it('groups training states, marks the current student, and shows collapsed ended matches in search', async () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) })
  const base: CoachStudent = { id: 'rest', display_name: '休息学员', status: 'active', evaluation: null }
  const students: CoachStudent[] = [base,
    { ...base, id: 'done', display_name: '王一鸣', alias: '小王', today: { state: 'completed', completed_at: '2026-11-02T08:00:00Z' }, pending_video_count: 2 },
    { ...base, id: 'scheduled', display_name: '待练学员', today: { state: 'scheduled', completed_at: null } },
    { ...base, id: 'ended', display_name: '王艺明', bond_status: 'ended', ended_at: '2026-11-01T12:00:00Z' },
  ]
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  const select = vi.fn()
  try {
    await act(async () => root.render(<StudentRail students={students} currentStudentId="done" onSelect={select} />))
    await act(async () => host.querySelector('aside')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    expect([...host.querySelectorAll('h3')].map(el => el.textContent)).toEqual(['今天已完成1', '今天待练1', '今天休息1'])
    expect(host.querySelector('[aria-current=true]')?.textContent).toContain('小王')
    const endedToggle = [...host.querySelectorAll('button')].find(el => el.textContent?.includes('已解绑 · 1'))!
    expect(endedToggle.getAttribute('aria-expanded')).toBe('false')
    expect(host.textContent).not.toContain('王艺明')
    const input = host.querySelector('input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'wym')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host.textContent).toContain('在训 · 1')
    expect(host.textContent).toContain('已解绑 · 1')
    expect(host.textContent).toContain('解绑于 11/01')
    expect(host.textContent).not.toContain('今天已完成')
    await act(async () => [...host.querySelectorAll('button')].find(el => el.textContent?.includes('王艺明'))!.click())
    expect(select).toHaveBeenCalledWith('ended')
  } finally { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() }
})

it('reveals the selected ended student and still permits manually collapsing that group', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  const host = document.createElement('div'); const root = createRoot(host)
  const student: CoachStudent = { id: 'ended', display_name: '老学员', status: 'active', evaluation: null, bond_status: 'ended', ended_at: '2026-11-01T12:00:00Z' }
  try {
    await act(async () => root.render(<StudentRail students={[student]} currentStudentId="ended" onSelect={vi.fn()} />))
    await act(async () => host.querySelector('aside')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    expect(host.querySelector('[aria-current=true]')?.textContent).toContain('老学员')
    const toggle = host.querySelector<HTMLButtonElement>('.student-rail-ended-toggle')!
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await act(async () => toggle.click())
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
  } finally { act(() => root.unmount()); vi.unstubAllGlobals() }
})

it('starts compact, opens on hover and collapses when the pointer leaves', async () => {
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(<StudentRail students={[]} currentStudentId="" onSelect={vi.fn()} />))
    const rail = host.querySelector('aside')!
    expect(rail.classList.contains('collapsed')).toBe(true)
    await act(async () => rail.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    expect(rail.classList.contains('collapsed')).toBe(false)
    await act(async () => rail.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
    expect(rail.classList.contains('collapsed')).toBe(true)
  } finally { act(() => root.unmount()); host.remove() }
})

it('lets the coach select a compact unread avatar and clears its two markers independently', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const select = vi.fn()
  const base: CoachStudent = { id: 's', display_name: 'kevin', status: 'active', evaluation: null }
  const conversation = { id: 'c', other_party: { id: 's', display_name: 'kevin' }, unread_count: 2,
    last_message_at: null, last_message: null, my_last_read: null, other_last_read: null }
  const render = (messages: number, videos: number) => act(async () => root.render(<StudentRail
    students={[{ ...base, pending_video_count: videos }, { ...base, id: 'quiet' }]}
    conversations={[{ ...conversation, unread_count: messages }]} currentStudentId="" onSelect={select} />))
  try {
    await render(2, 1)
    const avatar = host.querySelector<HTMLButtonElement>('.student-rail-compact button')!
    await act(async () => avatar.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    expect(host.querySelector('.student-rail-compact button')).toBe(avatar)
    expect(avatar.textContent).toBe('K2')
    expect(avatar.querySelector('.rail-video-mark.top')).toBeNull()
    expect(avatar.querySelector('.rail-video-mark')).not.toBeNull()
    await act(async () => avatar.click())
    expect(select).toHaveBeenCalledWith('s', true)
    await render(0, 1)
    expect(avatar.textContent).toBe('K')
    expect(avatar.querySelector('.rail-video-mark.top')).not.toBeNull()
    await render(1, 0)
    expect(avatar.textContent).toBe('K1')
    expect(avatar.querySelector('.rail-video-mark')).toBeNull()
    await render(0, 0)
    expect(host.querySelector('.student-rail-compact button')).toBeNull()
  } finally { act(() => root.unmount()) }
})
