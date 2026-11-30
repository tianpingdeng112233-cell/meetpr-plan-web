import { ApiException } from '../../api/client'
import { sendTextMessage } from '../../api/chat'
import { chatOutbox } from './chatOutbox'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { CommunicationComposer, type CommunicationDrafts } from './CommunicationComposer'
import { sendChatImage } from '../../api/uploads'
import { postCoachFeedback } from '../../api/coach'
import type { FeedbackEntry } from '../plan-editor/feedbackModel'
vi.mock('../../api/chat', () => ({ sendTextMessage: vi.fn() }))
vi.mock('../../api/coach', () => ({ postCoachFeedback: vi.fn(async (payload) => ({ ...payload, id: 'f1', posted_at: '2026-11-12', read_at: null })) }))
vi.mock('../../api/uploads', () => ({ sendChatImage: vi.fn(), abortChatImage: vi.fn() }))
beforeEach(() => { vi.clearAllMocks(); chatOutbox.reset() })
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const entry: FeedbackEntry = { inPlan: true, week: 3, day: 1, video: { id: 'v1', filename: '', created_at: '2026-11-09', logged_at: null, set_log_id: null, plan_exercise_id: 'pe1', content_type: 'video/mp4', size_bytes: 1 } }
it('sends video text with Enter but preserves IME confirmation and Shift+Enter', async () => {
  function Harness() {
    const [drafts, setDrafts] = useState<CommunicationDrafts>({ 's:v1': { text: '膝盖方向', images: [] } })
    return <CommunicationComposer studentId="s" active={entry} drafts={drafts} setDrafts={setDrafts} disabled={false} conversationId="c" onConversationOpened={vi.fn()} onCancelVideo={vi.fn()} onFeedbackSent={vi.fn()} />
  }
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(<Harness />))
    const input = host.querySelector('textarea')!
    for (const extra of [{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }]) {
      await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...extra })))
    }
    expect(postCoachFeedback).not.toHaveBeenCalled()
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(postCoachFeedback).toHaveBeenCalledWith({ student_id: 's', video_id: 'v1', plan_exercise_id: 'pe1', day_date: '2026-11-09', text: '膝盖方向' })
    expect(input.value).toBe('')
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(postCoachFeedback).toHaveBeenCalledTimes(1)
  } finally { act(() => root.unmount()); host.remove() }
})


it('keeps drafts by student and video and retries only an image after text succeeded', async () => {
  const onSent = vi.fn(async () => {})
  const image = { blob: new Blob(['image'], { type: 'image/jpeg' }), session: { clientId: 'image-client' }, onSent }
  const create = URL.createObjectURL; const revoke = URL.revokeObjectURL
  URL.createObjectURL = vi.fn(() => 'blob:preview'); URL.revokeObjectURL = vi.fn()
  vi.mocked(sendChatImage).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ id: 'image', conversation_id: 'c', seq: 1, sender_id: 'coach', kind: 'image', body: null, attachment_id: 'a', client_id: 'image-client', image_url: '/image', image_expires_in: 60, set_ref: null, video_url: null, video_expires_in: null, created_at: '2026-11-12' })
  function Harness() {
    const [target, setTarget] = useState('v1')
    const [student, setStudent] = useState('s')
    const [drafts, setDrafts] = useState<CommunicationDrafts>({ 's:v1': { text: '视频一草稿', images: [image] }, 's:v2': { text: '视频二草稿', images: [] } })
    return <><button onClick={() => setTarget(target === 'v1' ? 'v2' : 'v1')}>switch video</button><button onClick={() => setStudent(student === 's' ? 'other' : 's')}>switch student</button>
      <CommunicationComposer studentId={student} active={{ ...entry, video: { ...entry.video, id: target } }} drafts={drafts} setDrafts={setDrafts} disabled={false} conversationId="c" onConversationOpened={vi.fn()} onCancelVideo={vi.fn()} onFeedbackSent={vi.fn()} /></>
  }
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(<Harness />))
    const input = () => host.querySelector('textarea')!
    await act(async () => host.querySelector<HTMLButtonElement>('button')!.click())
    expect(input().value).toBe('视频二草稿'); expect(host.querySelector('img')).toBeNull()
    await act(async () => host.querySelector<HTMLButtonElement>('button')!.click())
    expect(input().value).toBe('视频一草稿'); expect(host.querySelector('img')).not.toBeNull()
    await act(async () => host.querySelectorAll<HTMLButtonElement>('button')[1].click())
    expect(input().value).toBe('')
    await act(async () => host.querySelectorAll<HTMLButtonElement>('button')[1].click())
    await act(async () => input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(postCoachFeedback).toHaveBeenCalledTimes(1)
    expect(input().value).toBe(''); expect(host.querySelector('img')).not.toBeNull(); expect(host.querySelector('[role=alert]')).not.toBeNull()
    await act(async () => input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(postCoachFeedback).toHaveBeenCalledTimes(1); expect(sendChatImage).toHaveBeenCalledTimes(2)
    expect(vi.mocked(sendChatImage).mock.calls[0][2]).toBe(vi.mocked(sendChatImage).mock.calls[1][2])
    expect(onSent).toHaveBeenCalledTimes(1); expect(host.querySelector('img')).toBeNull()
  } finally { act(() => root.unmount()); host.remove(); URL.createObjectURL = create; URL.revokeObjectURL = revoke }
})

it('retries only the corrected marker note for a staged image', async () => {
  const onSent = vi.fn().mockRejectedValueOnce(new ApiException(422, 'CONTENT_BLOCKED')).mockResolvedValue(undefined)
  const image = { blob: new Blob(['jpeg']), session: { clientId: 'frame', attachmentId: 'a' }, note: ' 原说明 ', onSent }
  vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:frame' } static revokeObjectURL() {} })
  vi.mocked(sendChatImage).mockResolvedValueOnce({ id: 'frame', client_id: 'frame', attachment_id: 'a' } as Awaited<ReturnType<typeof sendChatImage>>)
  function Harness() {
    const [drafts, setDrafts] = useState<CommunicationDrafts>({ 's:v1': { text: '', images: [image] } })
    return <CommunicationComposer studentId="s" active={entry} drafts={drafts} setDrafts={setDrafts} disabled={false}
      conversationId="c" onConversationOpened={vi.fn()} onCancelVideo={vi.fn()} onFeedbackSent={vi.fn()} />
  }
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  const send = () => act(async () => host.querySelector<HTMLButtonElement>('[type=submit]')!.click())
  try {
    await act(async () => root.render(<Harness/>))
    await send()
    expect(host.querySelector('[role=alert]')?.textContent).toBe('内容含违规信息，无法发送')
    const note = host.querySelector('input')!
    expect(note?.value).toBe(' 原说明 ')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(note, '改后')
      note.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await send()
    expect(onSent).toHaveBeenLastCalledWith('a', '改后')
    expect(sendChatImage).toHaveBeenCalledTimes(1)
    expect(host.querySelector('input')).toBeNull()
  } finally { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() }
})

it.each(['chat', 'video'])('keeps a blocked %s draft editable and out of retry', async mode => {
  const active = mode === 'video' ? entry : undefined
  const submit = mode === 'video' ? postCoachFeedback : sendTextMessage
  vi.mocked(submit).mockRejectedValueOnce(new ApiException(422, 'CONTENT_BLOCKED'))
  function Harness() {
    const [drafts, setDrafts] = useState<CommunicationDrafts>({ [active ? 's:v1' : 's:chat']: { text: ' 原稿 ', images: [] } })
    return <CommunicationComposer studentId="s" active={active} drafts={drafts} setDrafts={setDrafts} disabled={false} conversationId="c" onConversationOpened={vi.fn()} onCancelVideo={vi.fn()} onFeedbackSent={vi.fn()} />
  }
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(<Harness/>))
    await act(async () => host.querySelector('button[type=submit]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(host.querySelector('[role=alert]')?.textContent).toBe('内容含违规信息，无法发送')
    expect(host.querySelector('textarea')?.value).toBe(' 原稿 ')
    expect(submit).toHaveBeenCalledTimes(1)
    expect(chatOutbox.itemsFor('c')).toEqual([])
  } finally { act(() => root.unmount()); host.remove(); chatOutbox.reset() }
})

it('returns consecutive blocked chat drafts in send order, including after suspension', async () => {
  vi.mocked(sendTextMessage).mockRejectedValue(new ApiException(422, 'CONTENT_BLOCKED'))
  function Harness() {
    const [drafts, setDrafts] = useState<CommunicationDrafts>({})
    return <CommunicationComposer studentId="s" drafts={drafts} setDrafts={setDrafts} disabled={false}
      conversationId="c" onConversationOpened={vi.fn()} onCancelVideo={vi.fn()} onFeedbackSent={vi.fn()} />
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () => root.render(<Harness/>))
    const input = host.querySelector('textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '输入中')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      chatOutbox.enqueue('c', ' A ')
      chatOutbox.enqueue('c', ' B ')
    })
    expect(host.querySelector('textarea')?.value).toBe('输入中\n A \n B ')
    act(() => { chatOutbox.suspend(); root.render(null) })
    chatOutbox.resume()
    await act(async () => root.render(<Harness/>))
    expect(host.querySelector('textarea')?.value).toBe('输入中\n A \n B ')
    await act(async () => {
      chatOutbox.enqueue('c', '甲'.repeat(2500))
      chatOutbox.enqueue('c', '乙'.repeat(2500))
    })
    expect(host.textContent).toContain('超过 4000 字，请分条发送')
    expect(host.querySelector<HTMLButtonElement>('[type=submit]')?.disabled).toBe(true)
  } finally { act(() => root.unmount()) }
})
