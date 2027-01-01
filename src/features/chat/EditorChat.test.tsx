import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import * as chat from '../../api/chat'
import { BlockHistory } from '../plan-editor/components/BlockHistory'
import type { AuthUser, ChatSetRefV1 } from '../../api/types'
import fixtures from '../../../set-ref-golden-fixtures.json'
import { setRefFirstLine } from './setRef'
import { EditorChat } from './EditorChat'
import type { CommunicationDrafts } from './CommunicationComposer'
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const me: AuthUser = { id: 'coach', phone: '', role: 'coach', createdAt: '2026-01-01' }
const noop = () => {}
it.each([false, true])('shows legacy feedback and composer without an inbox (loading=%s)', async loading => {
  function Harness() {
    const [drafts, setDrafts] = useState<CommunicationDrafts>({})
    return <EditorChat entries={[]} me={me} students={[{ id: 's', display_name: '甲', status: 'active', evaluation: null }]} selectedStudentId="s"
      conversations={loading ? null : []} bindLostIds={new Set()} sessionDead={false} activeId={null} drafts={{}}
      communicationDrafts={drafts} setCommunicationDrafts={setDrafts} readOnly={false}
      feedbackItems={[{ id: 'f1', student_id: 's', coach_id: 'coach', day_date: '2026-11-09', video_id: null, plan_exercise_id: null, text: '下周继续', posted_at: '2026-11-10T12:00:00Z', read_at: null },
        { id: 'f2', student_id: 's', coach_id: 'coach', day_date: '2026-11-09', video_id: null, plan_exercise_id: null, removed: true, text: 'server placeholder', posted_at: '2026-11-11T12:00:00Z', read_at: null }]}
      onCancelVideo={noop} onFeedbackSent={noop} onOpenEntry={noop}
      onActiveIdChange={noop} onStudentChange={noop} onOpenPlan={noop} onDraftChange={noop}
      onConversationsChanged={noop} onReadStateApplied={noop} onBindLost={noop} onSessionExpired={noop} />
  }
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(<Harness />))
    expect(host.textContent).toContain('整日反馈 · 历史记录')
    expect(host.textContent).toContain('下周继续')
    expect(host.querySelector('[data-feedback-id="f2"]')?.textContent).toContain('该内容已被移除')
    expect(host.textContent).not.toContain('server placeholder')
    expect(host.querySelectorAll('textarea')).toHaveLength(1)
    expect(host.querySelector('.editor-chat-window')).toBeNull()
  } finally { act(() => root.unmount()); host.remove() }
})

it('独立视频进入只读后不能画线，解绑立即释放媒体且不恢复旧播放', async () => {
  const conversation = { id: 'c', other_party: { id: 's', display_name: '甲' }, unread_count: 0,
    last_message: null, last_message_at: null, my_last_read: null, other_last_read: null }
  vi.spyOn(chat, 'getMessages').mockResolvedValue({
    messages: [{ id: 'm', conversation_id: 'c', seq: 1, sender_id: 's', kind: 'text', body: '[视频]',
      attachment_id: null, image_url: null, image_expires_in: null, set_ref: null, video_id: 'clip',
      video_url: 'https://example.test/clip', video_expires_in: 900, client_id: 'm', created_at: '2026-12-22T08:00:00Z' }],
    meta: { has_more: false, other_last_read: null },
  })
  vi.spyOn(chat, 'markConversationRead').mockResolvedValue({ unread_count: 0, my_last_read: { seq: 1, message_id: 'm' } })
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(noop)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(noop)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const render = (readOnly: boolean, lost: boolean) => act(async () => root.render(
    <BlockHistory studentId="s" studentName="甲" row={null} videos={[]} readOnly={readOnly} onAnnotationPrepared={noop}
      renderCommunication={context => <EditorChat {...context} me={me} students={[{ id: 's', display_name: '甲', status: 'active', evaluation: null }]}
        selectedStudentId="s" conversations={[conversation]} bindLostIds={new Set(lost ? ['c'] : [])} sessionDead={false}
        activeId="c" drafts={{}} communicationDrafts={{}} setCommunicationDrafts={noop}
        onActiveIdChange={noop} onStudentChange={noop} onOpenPlan={noop} onDraftChange={noop}
        onConversationsChanged={noop} onReadStateApplied={noop} onBindLost={noop} onSessionExpired={noop} />} />
  ))
  try {
    await render(false, false)
    await act(async () => host.querySelector<HTMLButtonElement>('.chat-video-cover')!.click())
    const video = host.querySelector('video')!
    Object.defineProperties(video, { duration: { value: 10 }, videoWidth: { value: 540 } })
    act(() => video.dispatchEvent(new Event('loadedmetadata')))
    const draw = host.querySelector<HTMLButtonElement>('.video-annotate')!
    expect(draw.disabled).toBe(false)
    await render(true, false)
    expect(draw.disabled).toBe(true)
    expect(host.querySelector('textarea')?.disabled).toBe(true)
    await render(true, true)
    expect(host.querySelector('.history-player')).toBeNull()
    expect(vi.mocked(video.pause).mock.contexts).toContain(video)
    expect(video.hasAttribute('src')).toBe(false)
    await render(false, false)
    expect(host.querySelector('video')).toBeNull()
  } finally { act(() => root.unmount()); host.remove(); vi.restoreAllMocks() }
})

it('072 renders a null reference in a clickable video capsule but keeps a historical single', async () => {
  const conversation = { id: 'c', other_party: { id: 's', display_name: '甲' }, unread_count: 0,
    last_message: null, last_message_at: null, my_last_read: null, other_last_read: null }
  const base = fixtures.valid.find(f => f.name === 'logged-full')!.set_ref as ChatSetRefV1
  const messages = [null, 1].map((reps, i) => {
    const set_ref = { ...base, reps, reps_max: null }
    return { id: String(i), conversation_id: 'c', seq: i + 1, sender_id: 's', kind: 'text', set_ref, body: setRefFirstLine(set_ref),
      attachment_id: null, image_url: null, image_expires_in: null, video_url: 'https://example.test/clip',
      video_expires_in: 900, client_id: String(i), created_at: '2026-12-22T08:00:00Z' }
  })
  vi.spyOn(chat, 'getMessages').mockResolvedValue({ messages, meta: { has_more: false, other_last_read: null } })
  vi.spyOn(chat, 'markConversationRead').mockResolvedValue({ unread_count: 0, my_last_read: { seq: 2, message_id: '1' } })
  const host = document.createElement('div')
  const root = createRoot(host)
  const play = vi.fn()
  try {
    await act(async () => root.render(<EditorChat entries={[]} me={me} students={[{ id: 's', display_name: '甲', status: 'active', evaluation: null }]}
      selectedStudentId="s" conversations={[conversation]} bindLostIds={new Set()} sessionDead={false} activeId="c" drafts={{}}
      communicationDrafts={{}} setCommunicationDrafts={noop} readOnly={false} feedbackItems={[]} onPlayVideo={play}
      onCancelVideo={noop} onFeedbackSent={noop} onOpenEntry={noop} onActiveIdChange={noop} onStudentChange={noop}
      onOpenPlan={noop} onDraftChange={noop} onConversationsChanged={noop} onReadStateApplied={noop} onBindLost={noop} onSessionExpired={noop} />))
    const clips = host.querySelectorAll<HTMLButtonElement>('.chat-video-capsule')
    expect(clips[0].textContent).toContain('×力竭')
    expect(clips[1].textContent).toContain('×1')
    act(() => clips[0].click())
    expect(play).toHaveBeenCalledOnce()
  } finally { act(() => root.unmount()); vi.restoreAllMocks() }
})
