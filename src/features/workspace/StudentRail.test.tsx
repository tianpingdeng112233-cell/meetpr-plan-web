import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { CoachStudent } from '../../api/types'
import { setLocale } from '../../i18n/strings'
import { StudentRail } from './StudentRail'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
it('shows training states on avatars in a single list, marks the current student, and finds ended matches', async () => {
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
    expect(host.querySelector('h3')).toBeNull()
    for (const [name, state] of [['小王', 'completed'], ['待练学员', 'scheduled'], ['休息学员', 'rest']]) {
      const button = host.querySelector(`button[aria-label^="${name}"]`)!
      expect(button.querySelector(`.rail-avatar .rail-status-dot.${state}`)).not.toBeNull()
      expect(button.textContent).not.toMatch(/今天|王一鸣/)
    }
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

it.each([
  ['zh', '5 条未读', '今天待练', '[视频]'],
  ['zh-Hant', '5 條未讀', '今天待練', '[影片]'],
  ['en', '5 unread', 'Scheduled today', '[Video]'],
] as const)('shows one combined badge and names the count and training state in %s', async (locale, count, state, preview) => {
  setLocale(locale)
  const host = document.createElement('div')
  const root = createRoot(host)
  const select = vi.fn()
  const base: CoachStudent = { id: 's', display_name: 'kevin', status: 'active', evaluation: null,
    today: { state: 'scheduled', completed_at: null } }
  const conversation = { id: 'c', other_party: { id: 's', display_name: 'kevin' },
    last_message_at: null, last_message: null, my_last_read: null, other_last_read: null }
  const at = new Date()
  at.setHours(7, 4, 0, 0)
  const render = (messages: number, videos: number) => act(async () => root.render(<StudentRail
    students={[base, { ...base, id: 'quiet', display_name: 'Anna' },
      { ...base, id: 'early', display_name: 'Zhou', pending_video_count: 1 }]}
    videosByStudent={{ s: Array.from({ length: 3 }, (_, i) => ({ created_at: at.toISOString(), viewed_at: i < videos ? null : at.toISOString() })),
      early: [{ created_at: '2020-02-01T08:00:00Z', viewed_at: null }] }}
    conversations={[{ ...conversation, unread_count: messages }]} currentStudentId="" onSelect={select} />))
  const rows = () => [...host.querySelectorAll<HTMLButtonElement>('.student-rail-row')]
  const toggle = () => act(async () => host.querySelector<HTMLButtonElement>('header button')!.click())
  try {
    await render(2, 3)
    const [early, avatar] = rows()
    expect(rows().map(button => button.textContent)).toEqual(['Z1', 'K5'])
    await act(async () => avatar.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    expect(rows()[1]).toBe(avatar)
    const name = `kevin · ${count} · ${state} · 07:04 · ${preview}`
    expect(avatar.getAttribute('aria-label')).toBe(name)
    expect(avatar.querySelector('.rail-status-dot.scheduled')).not.toBeNull()
    await act(async () => avatar.click())
    expect(select).toHaveBeenCalledWith('s', true)
    await toggle()
    expect(rows().map(button => button.querySelector('b')?.textContent)).toEqual(['Zhou', 'kevin', 'Anna'])
    expect(rows()[0].getAttribute('aria-label')).toBe(early.getAttribute('aria-label'))
    expect(rows()[1].getAttribute('aria-label')).toBe(name)
    expect(rows()[1].querySelectorAll('.rail-unread-mark')).toHaveLength(1)
    expect(rows()[1].querySelector('.rail-unread-mark')?.textContent).toBe('5')
    expect(host.querySelector('.rail-video-mark')).toBeNull()
    expect(host.textContent).not.toContain('▶')
    await toggle()
    await render(0, 3)
    expect(rows()[1].textContent).toBe('K3')
    await render(1, 0)
    expect(rows()[1].textContent).toBe('K1')
    await render(0, 0)
    expect(rows().map(button => button.textContent)).toEqual(['Z1'])
    await toggle()
    expect(rows()[1].querySelector('.rail-unread-mark')).toBeNull()
    expect(rows()[1].querySelector('.rail-status-dot.scheduled')).not.toBeNull()
  } finally { act(() => root.unmount()); setLocale('zh') }
})
