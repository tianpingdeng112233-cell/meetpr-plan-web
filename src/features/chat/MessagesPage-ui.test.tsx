import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiException } from '../../api/client'
import type { AuthUser, ChatConversation, ChatMessage, ChatReadState } from '../../api/types'
import { installLocalStorageMock } from '../../test/localStorageMock'
import { forwardBrowser } from '../video-forward/browser'
import { VipContext } from '../vip/context'
import { vipGateEvent } from '../../api/vipGate'

const chatApi = vi.hoisted(() => ({
  getMessages: vi.fn(),
  markConversationRead: vi.fn(),
  sendTextMessage: vi.fn(),
  openConversation: vi.fn(),
}))

vi.mock('../../api/chat', () => ({
  getMessages: chatApi.getMessages,
  markConversationRead: chatApi.markConversationRead,
  sendTextMessage: chatApi.sendTextMessage,
  openConversation: chatApi.openConversation,
}))

import MessagesPage, { type MessagesPageProps } from './MessagesPage'
import { chatOutbox } from './chatOutbox'
import { setRefFirstLine } from './setRef'
import exerciseFixture from './fixtures/exercise-note.json'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const me: AuthUser = { id: 'coach', phone: '+8613900000001', role: 'coach', createdAt: '2026-01-01T00:00:00Z' }
const conversation = (unread = 1, overrides: Partial<ChatConversation> = {}): ChatConversation => ({
  id: 'conversation',
  other_party: { id: 'student', display_name: '王晨曦' },
  last_message: {
    id: 'message-1', seq: 1, kind: 'text', preview: '请看一下动作',
    created_at: '2026-07-22T10:00:00.000Z', sender_id: 'student',
  },
  last_message_at: '2026-07-22T10:00:00.000Z',
  unread_count: unread,
  my_last_read: null,
  other_last_read: null,
  ...overrides,
})
const message = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'message-1', conversation_id: 'conversation', seq: 1, sender_id: 'student', kind: 'text',
  body: '请看一下动作', attachment_id: null, image_url: null, image_expires_in: null,
  set_ref: null, video_url: null, video_expires_in: null,
  client_id: 'student-client', created_at: '2026-07-22T10:00:00.000Z', ...overrides,
})
const setRef = {
  v: 1 as const,
  source: 'logged' as const,
  exercise_name: '低杠位深蹲',
  set_number: 1,
  set_total: 3,
  weight_kg: '100',
  reps: 5,
  reps_max: null,
  rpe: '8.5',
  day_date: '2026-07-27',
  set_log_id: '70000000-0000-4000-8000-000000000001',
  plan_set_id: null,
}
const setCardMessage = (overrides: Partial<ChatMessage> = {}) => message({
  set_ref: setRef,
  body: setRefFirstLine(setRef),
  ...overrides,
})
const clip = (overrides: Partial<ChatMessage> = {}) => message({
  body: '[视频]', video_id: 'clip-1', exercise_ref: null, poster_url: 'https://old.example/poster.jpg',
  video_url: 'https://old.example/clip.mp4', ...overrides,
})
const page = (...messages: ChatMessage[]) => ({ messages, meta: { other_last_read: null, has_more: false } })

function Harness({
  visible = true, timeline,
  initial = [conversation()],
  students = [{ id: 'student', display_name: '王晨曦', status: 'active' as const, evaluation: null }],
  initialStudentId = 'student',
  initialActiveId = null,
  initialBindLostIds = [],
  skipLinks,
  onOpenPlan = vi.fn(),
  onPlayVideo = vi.fn(),
  pendingVideoCounts = {},
}: {
  visible?: boolean
  timeline?: MessagesPageProps['timeline']
  initial?: ChatConversation[] | null
  students?: { id: string; display_name: string; status: 'active'; evaluation: null }[]
  initialStudentId?: string
  initialActiveId?: string | null
  initialBindLostIds?: string[]
  skipLinks?: MessagesPageProps['skipLinks']
  onOpenPlan?: MessagesPageProps['onOpenPlan']
  onPlayVideo?: NonNullable<MessagesPageProps['onPlayVideo']>
  pendingVideoCounts?: Record<string, number>
}) {
  const [conversations, setConversations] = useState<ChatConversation[] | null>(initial)
  const [activeId, setActiveId] = useState<string | null>(initialActiveId)
  const [selectedStudentId, setSelectedStudentId] = useState(initialStudentId)
  const [bindLostIds, setBindLostIds] = useState<Set<string>>(() => new Set(initialBindLostIds))
  const applyRead = (conversationId: string, state: ChatReadState) => setConversations((current) => (
    current?.map((item) => item.id === conversationId
      ? { ...item, unread_count: state.unread_count, my_last_read: state.my_last_read }
      : item) ?? []
  ))
  return <div data-selected-student={selectedStudentId}>
    <MessagesPage skipLinks={skipLinks} visible={visible} timeline={timeline}
      me={me}
      students={students}
      selectedStudentId={selectedStudentId}
      conversations={conversations}
      bindLostIds={bindLostIds}
      sessionDead={false}
      activeId={activeId}
      drafts={{}}
      pendingVideoCounts={pendingVideoCounts}
      onActiveIdChange={setActiveId}
      onStudentChange={setSelectedStudentId}
      onOpenPlan={onOpenPlan}
      onDraftChange={vi.fn()}
      onConversationsChanged={(update) => setConversations((current) => update(current ?? []))}
      onReadStateApplied={applyRead}
      onBindLost={(conversationId) => setBindLostIds((prev) => new Set(prev).add(conversationId))}
      onSessionExpired={vi.fn()}
      onPlayVideo={onPlayVideo}
    />
  </div>
}

async function settle(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve()
}

function inputTextarea(textarea: HTMLTextAreaElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  valueSetter.call(textarea, value)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}

// vi.restoreAllMocks() 不撤销 stubGlobal,也不撤销手写的 defineProperty——布局桩必须自己收。
const LAYOUT_PROPS = ['scrollHeight', 'scrollTop'] as const
const originalLayoutDescriptors = LAYOUT_PROPS.map((name) => [
  name,
  Object.getOwnPropertyDescriptor(HTMLElement.prototype, name),
] as const)

describe('MessagesPage', () => {
  let host: HTMLDivElement
  let root: Root

  it('070 W4/W6 links only the exact request message and removes the link when handled', async () => {
    const open = vi.fn()
    const messages = [message(), message({ id: 'second', seq: 2, client_id: 'two' })]
    chatApi.getMessages.mockResolvedValue({ messages, meta: { other_last_read: null, has_more: false } })
    await act(async () => { root.render(<Harness skipLinks={new Map([['second', open]])} />); await settle() })
    const bubbles = host.querySelectorAll('.chat-bubble')
    expect(bubbles[0].querySelector('button')).toBeNull()
    expect(bubbles[1].textContent).toBe('请看一下动作查看这天')
    act(() => bubbles[1].querySelector('button')!.click())
    expect(open).toHaveBeenCalledOnce()
    act(() => root.render(<Harness skipLinks={new Map()} />))
    expect(host.textContent).not.toContain('查看这天')
    expect(host.querySelectorAll('.chat-bubble')).toHaveLength(2)
  })

  it('does not regroup old feedback or allocate a clock per message on a parent update', async () => {
    const messages = Array.from({ length: 50 }, (_, i) => message({ id: 'm' + i, seq: i + 1, client_id: 'c' + i }))
    chatApi.getMessages.mockResolvedValue({ messages, meta: { other_last_read: null, has_more: false } })
    let reads = 0
    const timeline = [{ id: 'f', get created_at() { reads++; return '2026-07-21T10:00:00Z' }, content: '上次反馈' }]
    await act(async () => { root.render(<Harness timeline={timeline} />); await settle() })
    const clocks = vi.spyOn(Intl, 'DateTimeFormat')
    reads = 0
    await act(async () => { root.render(<Harness timeline={timeline} />); await settle() })
    expect(host.querySelector('.chat-day-group')?.textContent).toContain('上次反馈')
    expect(host.querySelectorAll('.chat-thread time')).toHaveLength(50)
    expect.soft(reads).toBe(0)
    expect(clocks.mock.calls.length).toBeLessThan(5)
  })

  it('updates message time and day together after the local time zone changes', async () => {
    chatApi.getMessages.mockResolvedValue({
      messages: [message({ created_at: '2020-01-01T22:01:00Z' })],
      meta: { other_last_read: null, has_more: false },
    })
    try {
      vi.stubEnv('TZ', 'Asia/Shanghai')
      await act(async () => { root.render(<Harness />); await settle() })
      expect.soft(host.querySelector('.chat-thread time')?.textContent).toBe('06:01')
      const label = host.querySelector('.chat-day-label')?.textContent
      vi.stubEnv('TZ', 'UTC')
      await act(async () => { root.render(<Harness />); await settle() })
      expect(host.querySelector('.chat-thread time')?.textContent).toBe('22:01')
      expect(host.querySelector('.chat-day-label')?.textContent).not.toBe(label)
    } finally { vi.unstubAllEnvs() }
  })

  it('renders a removed message in its timeline position using local copy', async () => {
    chatApi.getMessages.mockResolvedValue({ messages: [message({ removed: true, body: 'server placeholder' })],
      meta: { other_last_read: null, has_more: false } })
    await act(async () => { root.render(<Harness/>); await settle() })
    expect(host.querySelector('.chat-bubble')?.textContent).toBe('该内容已被移除')
    expect(host.textContent).not.toContain('server placeholder')
  })

  it('opens an exercise note in that student’s plan with its stable target', async () => {
    chatApi.getMessages.mockResolvedValue({ messages: [message(exerciseFixture)], meta: { other_last_read: null, has_more: false } })
    const onOpenPlan = vi.fn()
    await act(async () => { root.render(<Harness onOpenPlan={onOpenPlan} />); await settle() })
    const card = host.querySelector<HTMLButtonElement>('.exercise-ref-card')
    expect(card?.textContent).toContain('11/10 · 暂停卧推 · 学员留言')
    expect(card?.textContent).not.toContain('[动作留言]')
    act(() => card!.click())
    expect(onOpenPlan).toHaveBeenCalledWith('student', exerciseFixture.exercise_ref)
  })

  beforeEach(() => {
    installLocalStorageMock()
    window.localStorage.removeItem('meetpr:column:student-hub:chat')
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    chatApi.getMessages.mockResolvedValue({
      messages: [message()],
      meta: { other_last_read: null, has_more: false },
    })
    chatApi.markConversationRead.mockResolvedValue({
      my_last_read: { message_id: 'message-1', seq: 1 },
      unread_count: 0,
    })
    chatApi.sendTextMessage.mockImplementation((_conversationId, body, clientId) => Promise.resolve(message({
      id: 'sent-message', seq: 2, sender_id: 'coach', body, client_id: clientId,
    })))
    chatApi.openConversation.mockResolvedValue(conversation(0))
    chatOutbox.reset()
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.clearAllMocks()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    for (const [name, descriptor] of originalLayoutDescriptors) {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor)
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
    }
    chatOutbox.reset()
  })

  it('折叠聊天列并从 localStorage 恢复', async () => {
    await act(async () => { root.render(<Harness />); await settle() })
    const toggle = host.querySelector<HTMLButtonElement>('[aria-label="收起聊天"]')!

    act(() => toggle.click())
    expect(host.querySelector('.chat-main-panel')?.classList.contains('collapsed')).toBe(true)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(window.localStorage.getItem('meetpr:column:student-hub:chat')).toBe('true')

    act(() => root.unmount())
    root = createRoot(host)
    await act(async () => { root.render(<Harness />); await settle() })
    expect(host.querySelector('.chat-main-panel')?.classList.contains('collapsed')).toBe(true)
    expect(host.querySelector('[aria-label="展开聊天"]')).not.toBeNull()
  })

  it('进入消息屏自动选中当前学员的会话，首屏没有新增消息也立即打已读并清红点', async () => {
    await act(async () => { root.render(<Harness />); await settle() })

    expect(host.textContent).toContain('请看一下动作')
    expect(chatApi.markConversationRead).toHaveBeenCalledWith('conversation', 'message-1')
    expect(host.querySelector('.chat-unread-badge')).toBeNull()
    expect(host.querySelector('.chat-row.active')?.textContent).toContain('王晨曦')
  })

  it('学员行同时显示未读消息与待审视频双徽章', async () => {
    vi.mocked(document.hasFocus).mockReturnValue(false)
    await act(async () => {
      root.render(<Harness pendingVideoCounts={{ student: 3 }} />)
      await settle()
    })

    expect(host.querySelector('.chat-unread-badge')?.textContent).toBe('1')
    expect(host.querySelector('.chat-unread-badge')?.getAttribute('aria-label')).toBe('1 条未读')
    expect(host.querySelector('.chat-video-badge')?.textContent).toBe('3')
    expect(host.querySelector('.chat-video-badge')?.getAttribute('aria-label')).toBe('3 条视频待审')
  })

  it('当前学员没有会话时不越界打开其他学员会话', async () => {
    await act(async () => {
      root.render(<Harness
        initial={[conversation(1)]}
        initialStudentId="student-2"
        students={[
          { id: 'student', display_name: '王晨曦', status: 'active', evaluation: null },
          { id: 'student-2', display_name: '林知夏', status: 'active', evaluation: null },
        ]}
      />)
      await settle()
    })

    expect(host.querySelector('.chat-row.active')?.textContent).toContain('林知夏')
    expect(host.querySelector('.chat-row.active')?.classList.contains('chat-row-new')).toBe(true)
    expect(host.textContent).toContain('和 林知夏 还没有消息')
    expect(chatApi.openConversation).not.toHaveBeenCalled()
    expect(chatApi.getMessages).not.toHaveBeenCalled()
    expect(chatApi.markConversationRead).not.toHaveBeenCalled()
    expect(host.querySelector('[data-selected-student]')?.getAttribute('data-selected-student')).toBe('student-2')
  })

  it('跨页保留的 active 与当前学员不一致时同步到当前学员会话', async () => {
    const second = conversation(2, {
      id: 'conversation-2',
      other_party: { id: 'student-2', display_name: '林知夏' },
      last_message: {
        id: 'message-2', seq: 1, kind: 'text', preview: '第二个会话',
        created_at: '2026-07-22T11:00:00.000Z', sender_id: 'student-2',
      },
      last_message_at: '2026-07-22T11:00:00.000Z',
    })
    chatApi.getMessages.mockImplementation((conversationId: string) => Promise.resolve({
      messages: [message({
        id: conversationId === 'conversation-2' ? 'message-2' : 'message-1',
        conversation_id: conversationId,
        sender_id: conversationId === 'conversation-2' ? 'student-2' : 'student',
        body: conversationId === 'conversation-2' ? '第二个会话' : '第一个会话',
      })],
      meta: { other_last_read: null, has_more: false },
    }))

    await act(async () => {
      root.render(<Harness
        initial={[conversation(0), second]}
        initialActiveId="conversation"
        initialStudentId="student-2"
        students={[
          { id: 'student', display_name: '王晨曦', status: 'active', evaluation: null },
          { id: 'student-2', display_name: '林知夏', status: 'active', evaluation: null },
        ]}
      />)
      await settle()
    })

    expect(host.querySelector('.chat-row.active')?.textContent).toContain('林知夏')
    expect(host.querySelector('.chat-thread-head')?.textContent).toContain('林知夏')
    expect(chatApi.getMessages).toHaveBeenCalledWith('conversation-2', { mode: 'latest', limit: 50 })
    expect(chatApi.getMessages).not.toHaveBeenCalledWith('conversation', expect.anything())
  })

  it('跨页保留的 active 与当前学员不一致且当前学员无会话时清空 active', async () => {
    await act(async () => {
      root.render(<Harness
        initial={[conversation(1)]}
        initialActiveId="conversation"
        initialStudentId="student-2"
        students={[
          { id: 'student', display_name: '王晨曦', status: 'active', evaluation: null },
          { id: 'student-2', display_name: '林知夏', status: 'active', evaluation: null },
        ]}
      />)
      await settle()
    })

    expect(host.querySelector('.chat-row.active')?.classList.contains('chat-row-new')).toBe(true)
    expect(host.textContent).toContain('和 林知夏 还没有消息')
    expect(chatApi.openConversation).not.toHaveBeenCalled()
    expect(chatApi.getMessages).not.toHaveBeenCalled()
    expect(chatApi.markConversationRead).not.toHaveBeenCalled()
  })

  it('lost 会话可查看历史但不污染当前学员，且不能打开计划', async () => {
    const openPlan = vi.fn()
    const lost = conversation(0, {
      id: 'conversation-lost',
      other_party: { id: 'student-lost', display_name: '已解绑学员' },
      last_message: {
        id: 'message-lost', seq: 1, kind: 'text', preview: '历史消息',
        created_at: '2026-07-21T11:00:00.000Z', sender_id: 'student-lost',
      },
      last_message_at: '2026-07-21T11:00:00.000Z',
    })
    chatApi.getMessages.mockImplementation((conversationId: string) => Promise.resolve({
      messages: [message({
        id: conversationId === 'conversation-lost' ? 'message-lost' : 'message-1',
        conversation_id: conversationId,
        sender_id: conversationId === 'conversation-lost' ? 'student-lost' : 'student',
        body: conversationId === 'conversation-lost' ? '只读历史消息' : '当前学员消息',
      })],
      meta: { other_last_read: null, has_more: false },
    }))
    await act(async () => {
      root.render(<Harness initial={[conversation(0), lost]} onOpenPlan={openPlan} />)
      await settle()
    })

    const lostRow = [...host.querySelectorAll<HTMLButtonElement>('.chat-row')]
      .find((row) => row.textContent?.includes('已解绑学员'))!
    await act(async () => { lostRow.click(); await settle() })

    expect(host.querySelector('.chat-row.active')?.textContent).toContain('已解绑学员')
    expect(host.textContent).toContain('只读历史消息')
    expect(host.querySelector('[data-selected-student]')?.getAttribute('data-selected-student')).toBe('student')
    const planButton = host.querySelector<HTMLButtonElement>('.chat-open-plan')!
    expect(planButton.disabled).toBe(true)
    expect(planButton.title).toBe('该学员已不在你的名下，无法打开计划')
    planButton.click()
    expect(openPlan).not.toHaveBeenCalled()
  })

  it('草稿为空时点击快捷回复会填入完整文案并显示已实现的快捷键提示', async () => {
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    const quickReply = host.querySelector<HTMLButtonElement>('.chat-quick-reply')!
    const textarea = host.querySelector<HTMLTextAreaElement>('.chat-composer textarea')!

    await act(async () => { quickReply.click(); await settle() })

    expect(textarea.value).toBe('按计划完成，很好，下周继续加。')
    expect(quickReply.querySelector('kbd')?.textContent).toBe('⌥1')
    expect(chatApi.sendTextMessage).not.toHaveBeenCalled()
  })

  it('草稿非空时点击快捷回复会换行追加而不覆盖草稿', async () => {
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    const quickReply = host.querySelector<HTMLButtonElement>('.chat-quick-reply')!
    const textarea = host.querySelector<HTMLTextAreaElement>('.chat-composer textarea')!
    await act(async () => { inputTextarea(textarea, '已有草稿') })

    await act(async () => { quickReply.click(); await settle() })

    expect(textarea.value).toBe('已有草稿\n按计划完成，很好，下周继续加。')
    expect(chatApi.sendTextMessage).not.toHaveBeenCalled()
  })

  it('⌥1–5 复用点击语义并在输入框聚焦时豁免', async () => {
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    const textarea = host.querySelector<HTMLTextAreaElement>('.chat-composer textarea')!

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', {
        key: '™',
        code: 'Digit2',
        altKey: true,
        bubbles: true,
      }))
    })
    expect(textarea.value).toBe('这组速度掉得太多，下周降 5% 重量。')

    textarea.focus()
    await act(async () => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: '£',
        code: 'Digit3',
        altKey: true,
        bubbles: true,
      }))
    })
    expect(textarea.value).toBe('这组速度掉得太多，下周降 5% 重量。')

    textarea.blur()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', {
        key: '∞',
        code: 'Digit5',
        altKey: true,
        bubbles: true,
      }))
    })
    expect(textarea.value).toBe('这组速度掉得太多，下周降 5% 重量。\n距比赛还有 5 周，注意控体重。')
  })

  it('快捷回复追加不会顶穿 4000 字上限，超限草稿也发不出去', async () => {
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    const quickReply = host.querySelector<HTMLButtonElement>('.chat-quick-reply')!
    const textarea = host.querySelector<HTMLTextAreaElement>('.chat-composer textarea')!
    await act(async () => { inputTextarea(textarea, '长'.repeat(3995)) })

    await act(async () => { quickReply.click(); await settle() })
    expect(textarea.value.length).toBe(4000)

    await act(async () => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
    })
    expect(chatApi.sendTextMessage).toHaveBeenCalledTimes(1)
    const [, body] = chatApi.sendTextMessage.mock.calls[0]
    expect(String(body.body ?? body).length).toBeLessThanOrEqual(4000)
  })

  it('跨日发送的 pending 气泡归入新建的今天日期组', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-23T12:00:00.000Z'))
    let finishSend: (sent: ChatMessage) => void = () => {}
    chatApi.sendTextMessage.mockImplementation(() => new Promise<ChatMessage>((resolve) => {
      finishSend = resolve
    }))
    try {
      await act(async () => { root.render(<Harness initial={[conversation(0)]} />) })
      await act(async () => { await vi.advanceTimersByTimeAsync(50) })
      const textarea = host.querySelector<HTMLTextAreaElement>('.chat-composer textarea')!
      await act(async () => {
        inputTextarea(textarea, '今天待发送')
        textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        await settle()
      })

      const groups = [...host.querySelectorAll<HTMLElement>('.chat-day-group')]
      expect(groups.map((group) => group.querySelector('.chat-day-label')?.textContent))
        .toEqual(['昨天', '今天'])
      expect(groups.at(-1)?.querySelector('.chat-message.pending')?.textContent).toContain('今天待发送')
    } finally {
      await act(async () => {
        finishSend(message({
          id: 'sent-message', seq: 2, sender_id: 'coach', body: '今天待发送', client_id: 'sent-client',
          created_at: '2026-07-23T12:00:00.000Z',
        }))
        await settle()
      })
      vi.useRealTimers()
    }
  })

  it('下一条未读按现有列表顺序跳到第一个有未读的会话', async () => {
    const second = conversation(2, {
      id: 'conversation-2',
      other_party: { id: 'student-2', display_name: '林知夏' },
      last_message: {
        id: 'message-2',
        seq: 1,
        kind: 'text',
        preview: '第二个会话',
        created_at: '2026-07-22T11:00:00.000Z',
        sender_id: 'student-2',
      },
      last_message_at: '2026-07-22T11:00:00.000Z',
    })
    chatApi.getMessages.mockImplementation((conversationId: string) => Promise.resolve({
      messages: [message({
        id: conversationId === 'conversation-2' ? 'message-2' : 'message-1',
        conversation_id: conversationId,
        sender_id: conversationId === 'conversation-2' ? 'student-2' : 'student',
        body: conversationId === 'conversation-2' ? '第二个会话' : '第一个会话',
      })],
      meta: { other_last_read: null, has_more: false },
    }))
    await act(async () => {
      root.render(<Harness
        initial={[conversation(0), second]}
        students={[
          { id: 'student', display_name: '王晨曦', status: 'active', evaluation: null },
          { id: 'student-2', display_name: '林知夏', status: 'active', evaluation: null },
        ]}
      />)
      await settle()
    })

    await act(async () => {
      host.querySelector<HTMLButtonElement>('.chat-next-unread')?.click()
      await settle()
    })

    expect(host.querySelector('.chat-row.active')?.textContent).toContain('林知夏')
    expect(host.querySelector('.chat-thread-head')?.textContent).toContain('林知夏')
    expect(host.querySelector('[data-selected-student]')?.getAttribute('data-selected-student')).toBe('student-2')
    expect(chatApi.getMessages).toHaveBeenCalledWith('conversation-2', { mode: 'latest', limit: 50 })
  })

  it('教练气泡靠右，学员气泡靠左', async () => {
    chatApi.getMessages.mockResolvedValue({
      messages: [
        message({ id: 'student-message', seq: 1, body: '学员消息' }),
        message({ id: 'coach-message', seq: 2, sender_id: 'coach', body: '教练消息' }),
      ],
      meta: { other_last_read: null, has_more: false },
    })

    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })

    expect(host.querySelector('.chat-message:not(.mine) .chat-bubble')?.textContent).toBe('学员消息')
    expect(host.querySelector('.chat-message.mine .chat-bubble')?.textContent).toBe('教练消息')
  })

  it('没有未读时点击下一条未读提示没有未读消息', async () => {
    const toast = vi.fn()
    window.addEventListener('meetpr:toast', toast)
    try {
      await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
      await act(async () => { host.querySelector<HTMLButtonElement>('.chat-next-unread')?.click() })
      expect(toast).toHaveBeenCalledTimes(1)
      expect((toast.mock.calls[0]?.[0] as CustomEvent<string>).detail).toBe('没有未读消息了')
    } finally {
      window.removeEventListener('meetpr:toast', toast)
    }
  })

  it('重入会话拿到整页历史后滚到底部，而不是停在这一页顶部', async () => {
    // 走查 2026-07-27 抓到的回归:滚动曾用裸 requestAnimationFrame,在真实浏览器里会赶在 React
    // 提交 50 条气泡之前跑,读到的 scrollHeight 还是渲染前的旧值,落点停在这一页顶部。
    //
    // jsdom 没有布局,所以高度得自己造。**关键是让它由 DOM 真实推导**:常量高度会让「同步执行
    // 但早于 React 提交」的实现也通过(它照样读到 4200),而那正是真实浏览器里会坏的写法。
    // 按当前已渲染的 .chat-message 条数算高度后,提交前读到的是 0、提交后才是 50 条的高度,
    // 断言 scrollTop 落在后者,就真的钉住了「滚动发生在 DOM 提交之后」。
    // 额外把 rAF 打桩成永不回调,顺带堵死「推迟到下一帧」这条路。
    const ROW_HEIGHT = 84
    vi.stubGlobal('requestAnimationFrame', () => 0)
    let scrollTopValue = 0
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get(this: HTMLElement) { return this.querySelectorAll('.chat-message').length * ROW_HEIGHT },
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
      configurable: true,
      get: () => scrollTopValue,
      set(next: number) { scrollTopValue = next },
    })

    chatApi.getMessages.mockResolvedValue({
      messages: Array.from({ length: 50 }, (_unused, index) => message({
        id: `message-${index + 1}`, seq: index + 1, body: `第 ${index + 1} 条`,
      })),
      meta: { other_last_read: null, has_more: true },
    })
    chatApi.markConversationRead.mockResolvedValue({
      my_last_read: { message_id: 'message-50', seq: 50 },
      unread_count: 0,
    })

    await act(async () => { root.render(<Harness />); await settle() })

    expect(host.textContent).toContain('第 50 条')
    expect(scrollTopValue).toBe(50 * ROW_HEIGHT)
  })

  it('程序化沉底产生的 scroll 事件不算用户交互，闲置超窗后不得自己打已读', async () => {
    // 复审第 2 轮 BLOCKER:document 上的捕获式 scroll 监听会收到自动沉底产生的事件。若把它记成
    // 交互,闲置教练的线程会在下一拍自己打已读,绕过 §8.2.25(已读不越权)。
    // 本测试必须真正构造场景:①闲置超过 INTERACTION_WINDOW_MS(120s);②新消息到达触发自动沉底;
    // ③派发那个 scroll 事件;④再走一拍轮询。删掉抑制逻辑时这条必须挂。
    vi.useFakeTimers()
    try {
      const ROW_HEIGHT = 84
      let scrollTopValue = 0
      Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
        configurable: true,
        get(this: HTMLElement) { return this.querySelectorAll('.chat-message').length * ROW_HEIGHT },
      })
      Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
        configurable: true,
        get: () => scrollTopValue,
        set(next: number) { scrollTopValue = next },
      })

      await act(async () => { root.render(<Harness initial={[conversation(0)]} />) })
      await act(async () => { await vi.advanceTimersByTimeAsync(50) })
      const thread = host.querySelector('.chat-thread')!

      // 闲置超过交互窗口
      await act(async () => { await vi.advanceTimersByTimeAsync(130_000) })
      chatApi.markConversationRead.mockClear()

      // 新消息到达 → 自动沉底
      chatApi.getMessages.mockResolvedValue({
        messages: [message({ id: 'm-2', seq: 2, body: '学员刚发的' })],
        meta: { other_last_read: null, has_more: false },
      })
      chatApi.markConversationRead.mockResolvedValue({
        my_last_read: { message_id: 'm-2', seq: 2 }, unread_count: 0,
      })
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
      expect(host.textContent).toContain('学员刚发的')

      // 派发自动沉底产生的 scroll 事件(jsdom 不会自己发)
      await act(async () => { thread.dispatchEvent(new Event('scroll')) })
      // 再走两拍轮询
      await act(async () => { await vi.advanceTimersByTimeAsync(11_000) })

      // 交互没被刷新 → 闲置状态维持 → 不得打已读
      expect(chatApi.markConversationRead).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('本地确认的发送不推进 since_seq 轮询水位，晚到的对端消息仍会被拉取', async () => {
    // 复审 BLOCKER:标注图(或任何 outbox 确认消息)带回的 seq 可能领先于尚未拉取的对端消息。
    // 若用 maxSeq(本地消息) 当轮询游标,中间的对端消息会被永久跳过。删掉水位逻辑时这条必须挂。
    vi.useFakeTimers()
    try {
      await act(async () => { root.render(<Harness initial={[conversation(0)]} />) })
      await act(async () => { await vi.advanceTimersByTimeAsync(50) })
      expect(chatApi.getMessages).toHaveBeenCalledWith('conversation', { mode: 'latest', limit: 50 })

      // 本地确认一条 seq 远超水位的图片消息(标注发送路径)
      await act(async () => {
        chatOutbox.publishConfirmed(message({
          id: 'annotation-image', seq: 96, kind: 'image', body: null,
          client_id: 'web-annotation',
        }))
        await Promise.resolve()
      })

      chatApi.getMessages.mockClear()
      chatApi.getMessages.mockResolvedValue({
        messages: [],
        meta: { other_last_read: null, has_more: false },
      })
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })

      // 游标必须仍是服务端水位(seq 1),而不是本地确认消息的 96
      expect(chatApi.getMessages).toHaveBeenCalledWith(
        'conversation',
        { mode: 'since', seq: 1, limit: 50 },
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('未知 kind 前向兼容降级，不让整个线程崩掉', async () => {
    chatApi.getMessages.mockResolvedValue({
      messages: [message({ kind: 'future_set_card', sender_id: 'coach' })],
      meta: { other_last_read: null, has_more: false },
    })
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    expect(host.textContent).toContain('当前版本暂不支持的消息类型')
  })

  it('v2 组卡夹在普通消息中时仅该条按纯文本降级', async () => {
    chatApi.getMessages.mockResolvedValue({
      messages: [
        message({ id: 'm-1', seq: 1, body: '前一条普通消息' }),
        message({
          id: 'm-2',
          seq: 2,
          set_ref: { v: 2, future: true },
          body: '[训练分享] 未来版本的纯文本降级',
        }),
        message({ id: 'm-3', seq: 3, body: '后一条普通消息' }),
      ],
      meta: { other_last_read: null, has_more: false },
    })
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('.chat-row')?.click(); await settle() })

    expect(host.textContent).toContain('前一条普通消息')
    expect(host.textContent).toContain('[训练分享] 未来版本的纯文本降级')
    expect(host.textContent).toContain('后一条普通消息')
    expect(host.querySelector('.set-ref-card')).toBeNull()
  })

  it('首行不匹配时整条 body 按纯文本显示', async () => {
    const body = `${setRefFirstLine(setRef).replace('第1组', '第2组')}\n这是备注`
    chatApi.getMessages.mockResolvedValue({
      messages: [setCardMessage({ body })],
      meta: { other_last_read: null, has_more: false },
    })
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('.chat-row')?.click(); await settle() })

    expect(host.querySelector('.set-ref-card')).toBeNull()
    expect(host.querySelector('.chat-bubble p')?.textContent).toBe(body)
  })

  it('未加载与零会话使用不同空态', async () => {
    await act(async () => { root.render(<Harness key="loading" initial={null} />) })
    expect(host.textContent).toContain('加载中…')
    expect(host.textContent).not.toContain('暂无会话')
    await act(async () => { root.render(<Harness key="empty" initial={[]} students={[]} initialStudentId="" />) })
    expect(host.textContent).toContain('暂无会话')
  })

  it('中文输入法候选态的 Enter 不误发，上屏后的 ⌘↵ 正常发送', async () => {
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    const textarea = host.querySelector<HTMLTextAreaElement>('.chat-composer textarea')!
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      valueSetter.call(textarea, '明天深蹲 RPE7')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })

    await act(async () => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }))
      await settle()
    })
    expect(chatApi.sendTextMessage).not.toHaveBeenCalled()

    await act(async () => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter', metaKey: true, bubbles: true, isComposing: false,
      }))
      await settle()
    })
    expect(chatApi.sendTextMessage).toHaveBeenCalledTimes(1)
    expect(chatApi.sendTextMessage.mock.calls[0]?.[1]).toBe('明天深蹲 RPE7')
  })

  it('restores an edited blocked draft after suspension and lets the coach discard a held message', async () => {
    chatApi.sendTextMessage.mockRejectedValueOnce(new ApiException(422, 'CONTENT_BLOCKED'))
      .mockRejectedValueOnce(new TypeError('offline'))
    await act(async () => { root.render(<Harness/>); await settle() })
    await act(async () => {
      chatOutbox.enqueue('conversation', 'blocked')
      await settle()
    })
    act(() => inputTextarea(host.querySelector('textarea')!, 'edited blocked draft'))
    await act(async () => { chatOutbox.enqueue('conversation', 'unsent'); await settle() })
    act(() => { chatOutbox.suspend(); root.render(null) })
    chatOutbox.resume()
    await act(async () => { root.render(<Harness/>); await settle() })
    expect(host.querySelector('textarea')?.value).toBe('edited blocked draft')
    const discard = [...host.querySelectorAll<HTMLButtonElement>('.chat-send-state button')].find(button => button.textContent === '丢弃')
    expect(discard).toBeDefined()
    act(() => discard!.click())
    expect(host.querySelector('.chat-message.pending')).toBeNull()
    expect(chatApi.sendTextMessage).toHaveBeenCalledTimes(2)
  })

  it.each([true, false])('returns consecutive blocked drafts in send order (thread open: %s)', async open => {
    const blocked = new ApiException(422, 'CONTENT_BLOCKED')
    chatApi.sendTextMessage.mockRejectedValue(blocked)
    if (open) await act(async () => { root.render(<Harness/>); await settle() })
    await act(async () => {
      chatOutbox.enqueue('conversation', ' A ')
      chatOutbox.enqueue('conversation', ' B ')
      await settle()
    })
    if (!open) await act(async () => { root.render(<Harness/>); await settle() })
    expect(host.querySelector('textarea')?.value).toBe(' A \n B ')
  })

  it('shows the 4000 character limit when two rejected drafts are restored', async () => {
    chatApi.sendTextMessage.mockRejectedValue(new ApiException(422, 'CONTENT_BLOCKED'))
    await act(async () => { root.render(<Harness/>); await settle() })
    await act(async () => {
      chatOutbox.enqueue('conversation', '甲'.repeat(2500))
      chatOutbox.enqueue('conversation', '乙'.repeat(2500))
      await settle()
    })
    const input = host.querySelector('textarea')!
    const submit = input.form!.querySelector<HTMLButtonElement>('[type=submit]')!
    expect(input.value).toHaveLength(5001)
    expect(input.form!.textContent).toContain('超过 4000 字，请分条发送')
    expect(submit.disabled).toBe(true)
    act(() => inputTextarea(input, '乙'.repeat(4000)))
    expect(input.form!.textContent).not.toContain('请分条发送')
    expect(submit.disabled).toBe(false)
  })

  it('displays the transmitted trimmed body in pending and failed bubbles', async () => {
    let reject!: (error: Error) => void
    chatApi.sendTextMessage.mockImplementationOnce(() => new Promise((_, no) => { reject = no }))
    await act(async () => { root.render(<Harness/>); await settle() })
    act(() => chatOutbox.enqueue('conversation', '\n 训练 \n'))
    const bubble = () => host.querySelector('.chat-message.pending .chat-bubble p')?.textContent
    expect(chatApi.sendTextMessage.mock.calls[0][1]).toBe('训练')
    expect(bubble()).toBe('训练')
    await act(async () => { reject(new Error('offline')); await settle() })
    expect(bubble()).toBe('训练')
  })

  it('returns blocked text to the composer and sends the edited draft normally', async () => {
    chatApi.sendTextMessage.mockRejectedValueOnce(new ApiException(422, 'CONTENT_BLOCKED'))
    await act(async () => { root.render(<Harness/>); await settle() })
    const input = host.querySelector('textarea')!
    const send = (text: string) => act(async () => {
      inputTextarea(input, text)
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
    })
    await send(' 原稿 ')
    expect(input.value).toBe(' 原稿 ')
    expect(host.textContent).toContain('内容含违规信息，无法发送')
    expect(host.querySelector('.chat-message.pending')).toBeNull()
    await send('13900000000 https://example.test')
    expect(chatApi.sendTextMessage).toHaveBeenCalledTimes(2)
    expect(input.value).toBe('')
  })

  it('发送遇到绑定失效后禁用输入框，失败气泡不提供重试', async () => {
    chatApi.sendTextMessage.mockRejectedValue(new ApiException(403, 'CHAT_BIND_REQUIRED'))
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    const textarea = host.querySelector<HTMLTextAreaElement>('.chat-composer textarea')!
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      valueSetter.call(textarea, '还在吗')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
    })

    expect(textarea.disabled).toBe(true)
    expect(host.textContent).toContain('该学员已不在你的名下，无法继续发送')
    expect(host.textContent).toContain('发送失败')
    expect(host.querySelector('.chat-send-state button')).toBeNull()
  })

  it('点学员行只选中不建会话，发起对话按钮才走 get-or-create 进线程', async () => {
    await act(async () => { root.render(<Harness initial={[]} initialStudentId="" />); await settle() })
    const start = host.querySelector<HTMLButtonElement>('.chat-row-new')!
    await act(async () => { start.click(); await settle() })
    expect(chatApi.openConversation).not.toHaveBeenCalled()
    expect(host.querySelector('[data-selected-student]')?.getAttribute('data-selected-student')).toBe('student')
    expect(host.textContent).toContain('和 王晨曦 还没有消息')

    const open = [...host.querySelectorAll<HTMLButtonElement>('.chat-start-state button')][0]
    await act(async () => { open.click(); await settle() })
    expect(chatApi.openConversation).toHaveBeenCalledWith('student')
    expect(chatApi.getMessages).toHaveBeenCalledWith('conversation', { mode: 'latest', limit: 50 })
  })

  describe('独立视频', () => {
    const cover = () => host.querySelector<HTMLButtonElement>('.chat-bubble button[aria-label="播放视频"]')!
    const dialog = () => document.querySelector<HTMLElement>('.history-player')
    const player = () => dialog()?.querySelector('video')
    const fresh = 'https://new.example/clip.mp4'
    const openClip = async () => {
      await act(async () => { root.render(<Harness />); await settle() })
      await act(async () => { cover().click(); await settle() })
    }
    const mediaEvent = async (name: string) => {
      await act(async () => { player()!.dispatchEvent(new Event(name)); await settle() })
    }
    const action = (text: string) => [...dialog()!.querySelectorAll('button')].find(button => button.textContent === text)

    beforeEach(() => {
      vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      chatApi.getMessages.mockResolvedValue(page(clip({ video_url: fresh })))
    })

    it('播放按钮保留在无链接、无封面和坏封面消息上，名单仍显示原预览', async () => {
      chatApi.getMessages.mockResolvedValue(page(clip({ video_url: null }), clip({ id: 'second', seq: 2, poster_url: null })))
      const chat = conversation()
      chat.last_message!.preview = '[视频]'
      await act(async () => { root.render(<Harness initial={[chat]} />); await settle() })
      expect(host.querySelector('.chat-row')?.textContent).toContain('[视频]')
      expect(host.querySelector('.chat-thread')?.textContent).not.toContain('[视频]')
      const buttons = host.querySelectorAll<HTMLButtonElement>('.chat-bubble button[aria-label="播放视频"]')
      expect(buttons).toHaveLength(2)
      const poster = buttons[0].querySelector('img')!
      expect(poster.src).toBe('https://old.example/poster.jpg')
      act(() => { poster.dispatchEvent(new Event('error')) })
      for (const button of buttons) {
        expect(button.querySelector('img')).toBeNull()
        expect(button.textContent).toContain('▶')
        expect(button.tabIndex).toBe(0)
      }
    })

    it('用反馈竖窗按发送时间切换已加载的独立视频，关闭回到当前封面', async () => {
      const first = clip({ created_at: '2026-12-22T09:07:00' })
      const last = clip({ id: 'last', seq: 4, video_id: 'clip-4', created_at: '2026-12-22T16:01:00', video_url: fresh })
      chatApi.getMessages.mockResolvedValueOnce(page(first, setCardMessage({ id: 'set', seq: 2, video_id: 'set' }),
        clip({ id: 'gone', seq: 3, removed: true }), last))
        .mockResolvedValueOnce(page(first)).mockResolvedValueOnce(page(last)).mockResolvedValueOnce(page(first))
      await openClip()
      const portrait = document.querySelector('.history-player')
      expect(portrait?.querySelector('header b')?.textContent).toBe('聊天视频 · 12/22 09:07')
      expect(portrait?.getAttribute('aria-label')).toBe('聊天视频')
      expect(portrait?.querySelector('header small')?.textContent).toBe('1 / 2')
      expect(portrait?.querySelector('.history-transport .video-frame-step')).toBeTruthy()
      const arrow = (side: string) => portrait!.querySelector<HTMLButtonElement>('.video-switch-arrow.' + side)!
      expect(arrow('previous').disabled).toBe(true)
      await act(async () => arrow('next').click())
      expect(portrait?.querySelector('header b')?.textContent).toBe('聊天视频 · 12/22 16:01')
      expect(portrait?.querySelector('header small')?.textContent).toBe('2 / 2')
      expect(portrait?.querySelector('video')?.src).toBe(fresh)
      expect(arrow('next').disabled).toBe(true)
      await act(async () => arrow('previous').click())
      expect(portrait?.querySelector('header small')?.textContent).toBe('1 / 2')
      chatApi.getMessages.mockResolvedValueOnce(page(last))
      await act(async () => portrait!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
      expect(portrait?.querySelector('header small')?.textContent).toBe('2 / 2')
      act(() => portrait!.querySelector<HTMLButtonElement>('header button')!.click())
      expect(document.activeElement).toBe(host.querySelectorAll('.chat-video-cover')[1])
    })

    it('每次打开都只播新取的链接，Esc 和 × 关闭后焦点回封面', async () => {
      chatApi.getMessages.mockResolvedValueOnce(page(clip()))
      await act(async () => { root.render(<Harness />); await settle() })
      for (const close of ['Escape', '×']) {
        let finish!: (value: unknown) => void
        chatApi.getMessages.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
        await act(async () => { cover().click(); await settle() })
        expect(chatApi.getMessages).toHaveBeenLastCalledWith('conversation', { mode: 'before', seq: 2, limit: 1 })
        expect(dialog()?.textContent).toContain('正在获取播放链接…')
        expect(player()).toBeNull()
        await act(async () => { finish(page(clip({ video_url: fresh }))); await settle() })
        expect(player()?.src).toBe(fresh)
        expect(player()?.controls).toBe(false)
        expect(player()?.autoplay).toBe(true)
        act(() => {
          if (close === 'Escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
          else dialog()!.querySelector<HTMLButtonElement>('[aria-label="关闭播放"]')!.click()
        })
        expect(dialog()).toBeNull()
        expect(document.activeElement).toBe(cover())
      }
    })

    it('打开时拒绝错误序号、空链接和网络错误，手动重试成功后播放', async () => {
      chatApi.getMessages.mockResolvedValueOnce(page(clip()))
        .mockResolvedValueOnce(page(clip({ seq: 2 })))
        .mockResolvedValueOnce(page(clip({ video_url: null })))
        .mockRejectedValueOnce(new Error('offline'))
      await openClip()
      for (let attempts = 0; attempts < 3; attempts++) {
        expect(player()).toBeNull()
        expect(dialog()?.textContent).toContain('视频加载失败')
        await act(async () => { action('重试')!.click(); await settle() })
      }
      expect(player()?.src).toBe(fresh)
    })

    function expectDownloadNotice() {
      const notice = dialog()!.querySelector('[role="alert"]')!
      expect([...notice.children].map(child => child.textContent)).toEqual([
        '这个浏览器放不了这段视频',
        '学员发的是手机原片，格式多为 HEVC，这个浏览器解不了。',
      ])
      expect(notice.querySelector('button')).toBeNull()
      const downloads = [...dialog()!.querySelectorAll('button')].filter(button => button.textContent === '下载')
      expect(downloads).toHaveLength(1)
      expect(downloads[0].matches('.forward-controls > .forward-button')).toBe(true)
      expect(downloads[0].querySelector('svg')).toBeTruthy()
      expect(action('转发')).toBeUndefined()
      expect(dialog()?.querySelector('.forward-help')).toBeNull()
    }

    it('播放出错只续签一次并恢复进度，成功播放后可再次续签', async () => {
      await openClip()
      for (const [time, url] of [[12.5, 'https://new.example/next'], [24, fresh]] as const) {
        player()!.currentTime = time
        chatApi.getMessages.mockResolvedValueOnce(page(clip({ video_url: url })))
        await mediaEvent('error')
        expect(player()?.src).toBe(url)
        Object.defineProperty(player()!, 'videoWidth', { value: 720 })
        await mediaEvent('loadedmetadata')
        expect(player()?.currentTime).toBe(time)
        if (time === 12.5) await mediaEvent('playing')
      }
      await mediaEvent('error')
      expect(chatApi.getMessages).toHaveBeenCalledTimes(4)
      expect(player()).toBeNull()
      expectDownloadNotice()
    })

    it('中途续签失败后手动重试，即使签回同一地址也能从原位置播放', async () => {
      await openClip()
      const original = player()!
      original.currentTime = 8
      chatApi.getMessages.mockRejectedValueOnce(new Error('offline'))
      await mediaEvent('error')
      expect(dialog()?.textContent).toContain('视频加载失败')
      await act(async () => { action('重试')!.click(); await settle() })
      expect(player()?.src).toBe(fresh)
      Object.defineProperty(player()!, 'videoWidth', { value: 1280 })
      await mediaEvent('loadedmetadata')
      expect(player()?.currentTime).toBe(8)
    })

    it('只有声音没有画面时立即停止并提示下载', async () => {
      await openClip()
      expect(player()?.videoWidth).toBe(0)
      await mediaEvent('loadedmetadata')
      expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()
      expect(player()).toBeNull()
      expectDownloadNotice()
      expect(chatApi.getMessages).toHaveBeenCalledTimes(2)
    })

    it('转发用消息续签取片和重取过期链接，只合成字标，文件名按本地发送日期', async () => {
      vi.stubGlobal('VideoDecoder', class {})
      vi.stubGlobal('VideoEncoder', class { static isConfigSupported = async () => ({ supported: true }) })
      const source = new Blob(['original'], { type: 'video/quicktime' })
      const output = new Blob(['mp4'])
      const fetchSource = vi.spyOn(forwardBrowser, 'fetchSource').mockImplementation(async (_url, renew) => {
        expect(await renew()).toBe('https://fresh.test/retry')
        return source
      })
      const compose = vi.spyOn(forwardBrowser, 'compose').mockResolvedValue(output)
      const save = vi.spyOn(forwardBrowser, 'download').mockImplementation(() => {})
      const created_at = new Date(2026, 6, 22, 0, 1).toISOString()
      chatApi.getMessages.mockResolvedValueOnce(page(clip({ created_at })))
      await openClip()
      expect(dialog()?.querySelector('.forward-help')).toBeTruthy()
      expect(action('下载')).toBeUndefined()
      chatApi.getMessages.mockResolvedValueOnce(page(clip({ video_url: 'https://fresh.test/forward' })))
        .mockResolvedValueOnce(page(clip({ video_url: 'https://fresh.test/retry' })))
      await act(async () => action('转发')!.click())
      await act(async () => action('确认并转发')!.click())
      expect(fetchSource.mock.calls[0][0]).toBe('https://fresh.test/forward')
      expect(chatApi.getMessages.mock.calls.slice(2)).toEqual(Array(2).fill(['conversation', { mode: 'before', seq: 2, limit: 1 }]))
      expect(compose).toHaveBeenCalledOnce()
      const [input, data] = compose.mock.calls[0]
      expect(input).toBe(source)
      expect([data.exercise_name, data.weight_kg, data.reps, data.rpe]).toEqual([undefined, undefined, undefined, undefined])
      expect(save.mock.calls[0][0]).toMatchObject({ name: '王晨曦-2026-07-22.mp4', type: 'video/mp4', size: output.size })
    })

    it.each([['video/quicktime', 'mov'], ['video/mp4', 'mp4']])('解不了码时无需编码器或确认，直接下载 %s 原片', async (type, ext) => {
      const source = new Blob(['clip'], { type })
      const fetchSource = vi.spyOn(forwardBrowser, 'fetchSource').mockResolvedValue(source)
      const compose = vi.spyOn(forwardBrowser, 'compose')
      const save = vi.spyOn(forwardBrowser, 'download').mockImplementation(() => {})
      chatApi.getMessages.mockResolvedValueOnce(page(clip({ created_at: '2026-12-22T16:01:00' })))
      await openClip()
      await mediaEvent('loadedmetadata')
      chatApi.getMessages.mockResolvedValueOnce(page(clip({ video_url: 'https://fresh.test/raw' })))
      const share = vi.spyOn(forwardBrowser, 'share').mockResolvedValue()
      await act(async () => action('下载')!.click())
      expect(document.querySelector('.forward-dialog')).toBeNull()
      expect(share).not.toHaveBeenCalled()
      expect(chatApi.getMessages).toHaveBeenLastCalledWith('conversation', { mode: 'before', seq: 2, limit: 1 })
      expect(fetchSource.mock.calls[0][0]).toBe('https://fresh.test/raw')
      expect(compose).not.toHaveBeenCalled()
      expect(save).toHaveBeenCalledOnce()
      expect(save.mock.calls[0][0]).toMatchObject({ name: `王晨曦-2026-12-22.${ext}`, type, size: source.size })
    })

    it('下载失败后重试会重新续签并保存原片', async () => {
      const fetchSource = vi.spyOn(forwardBrowser, 'fetchSource')
        .mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(new Blob(['clip']))
      const save = vi.spyOn(forwardBrowser, 'download').mockImplementation(() => {})
      await openClip()
      await mediaEvent('loadedmetadata')
      await act(async () => action('下载')!.click())
      expect(save).not.toHaveBeenCalled()
      chatApi.getMessages.mockResolvedValueOnce(page(clip({ video_url: 'https://fresh.test/retry' })))
      expect(action('重试')?.matches('.forward-controls > .forward-button.failed')).toBe(true)
      await act(async () => action('重试')!.click())
      expect(fetchSource.mock.calls[1][0]).toBe('https://fresh.test/retry')
      expect(save).toHaveBeenCalledOnce()
      expect(action('下载')?.disabled).toBe(false)
    })

    it.each(['关闭', '切换'])('%s时取消进行中的原片下载，迟到的结果不落盘', async mode => {
      let finish!: (blob: Blob) => void
      const fetchSource = vi.spyOn(forwardBrowser, 'fetchSource').mockImplementation((_url, _renew, _signal, progress) => {
        progress(0.37)
        return new Promise(resolve => { finish = resolve })
      })
      const save = vi.spyOn(forwardBrowser, 'download').mockImplementation(() => {})
      const next = clip({ id: 'next', video_id: 'next', seq: 2, video_url: fresh })
      chatApi.getMessages.mockResolvedValueOnce(page(clip(), next))
      await openClip()
      await mediaEvent('loadedmetadata')
      await act(async () => action('下载')!.click())
      expect(action('37%')?.disabled).toBe(true)
      expect(action('37%')?.querySelector('.forward-ring')).toBeTruthy()
      const signal = fetchSource.mock.calls[0][2]
      expect(signal.aborted).toBe(false)
      chatApi.getMessages.mockResolvedValueOnce(page(next))
      const selector = mode === '关闭' ? 'header button' : '.video-switch-arrow.next'
      await act(async () => dialog()!.querySelector<HTMLButtonElement>(selector)!.click())
      expect(signal.aborted).toBe(true)
      await act(async () => finish(new Blob(['late'])))
      expect(save).not.toHaveBeenCalled()
    })

    it.each([true, false])('计费开关为 %s 时按开关处理 video_locked', async enforced => {
      const gate = vi.fn()
      window.addEventListener(vipGateEvent, gate)
      try {
        chatApi.getMessages.mockResolvedValueOnce(page(clip({ video_locked: true, video_url: null, poster_url: null })))
        const vip = { enforced, state: null, open: vi.fn(), refresh: vi.fn(), paidVersion: 0, overviewVersion: 0 }
        await act(async () => { root.render(<VipContext.Provider value={vip}><Harness /></VipContext.Provider>); await settle() })
        const button = host.querySelector<HTMLButtonElement>('.chat-bubble button')!
        await act(async () => { button.click(); await settle() })
        if (enforced) {
          expect(button.textContent).toContain('VIP')
          expect(gate).toHaveBeenCalledWith(expect.objectContaining({ detail: { action: 'video' } }))
          expect(dialog()).toBeNull()
          expect(chatApi.getMessages).toHaveBeenCalledTimes(1)
        } else {
          expect(button.textContent).toContain('▶')
          expect(gate).not.toHaveBeenCalled()
          expect(player()?.src).toBe(fresh)
        }
      } finally {
        window.removeEventListener(vipGateEvent, gate)
      }
    })

    it('关窗后重新打开同一条视频，丢弃上一次迟到的计费锁', async () => {
      const vip = { enforced: true, state: null, open: vi.fn(), refresh: vi.fn(), paidVersion: 0, overviewVersion: 0 }
      let finish!: (response: unknown) => void
      chatApi.getMessages.mockResolvedValueOnce(page(clip()))
        .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      await act(async () => root.render(<VipContext.Provider value={vip}><Harness /></VipContext.Provider>))
      await act(async () => cover().click())
      act(() => dialog()!.querySelector<HTMLButtonElement>('header button')!.click())
      await act(async () => cover().click())
      expect(player()?.src).toBe(fresh)
      await act(async () => finish(page(clip({ video_locked: true, video_url: null }))))
      expect(player()?.src).toBe(fresh)
      expect(cover()).toBeTruthy()
    })

    it('续签才发现计费锁时收起大窗，封面同步显示 VIP 并拦截再次播放', async () => {
      const vip = { enforced: true, state: null, open: vi.fn(), refresh: vi.fn(), paidVersion: 0, overviewVersion: 0 }
      chatApi.getMessages.mockResolvedValueOnce(page(clip()))
        .mockResolvedValueOnce(page(clip({ video_locked: true, video_url: null })))
      await act(async () => { root.render(<VipContext.Provider value={vip}><Harness /></VipContext.Provider>); await settle() })
      const button = cover()
      await act(async () => { button.click(); await settle() })
      expect(dialog()).toBeNull()
      expect(button.textContent).toContain('VIP')
      await act(async () => { button.click(); await settle() })
      expect(chatApi.getMessages).toHaveBeenCalledTimes(2)
      expect(dialog()).toBeNull()
    })

    it.each([true, false])('切换会话（切换学员=%s）暂停并释放原视频', async switchStudent => {
      const other = conversation(0, { id: 'second', other_party: { id: 'student-2', display_name: '乙' } })
      const students = [conversation(0), other].map(chat => ({ ...chat.other_party, status: 'active' as const, evaluation: null }))
      await act(async () => {
        root.render(<Harness initial={[conversation(0), other]} students={switchStudent ? students : undefined} />)
        await settle()
      })
      await act(async () => { cover().click(); await settle() })
      const video = player()!
      await act(async () => { host.querySelectorAll<HTMLButtonElement>('.chat-row')[1].click(); await settle() })
      expect(host.firstElementChild?.getAttribute('data-selected-student')).toBe(switchStudent ? 'student-2' : 'student')
      expect(dialog()).toBeNull()
      expect(vi.mocked(video.pause).mock.contexts).toContain(video)
      expect(video.hasAttribute('src')).toBe(false)
    })

    it('组卡、动作留言、普通文字、图片、被移除的消息各自保留原显示', async () => {
      chatApi.getMessages.mockResolvedValue(page(
        setCardMessage({ video_id: 'set-video', video_url: fresh }),
        message({ id: 'note', seq: 2, ...exerciseFixture }),
        message({ id: 'text', seq: 3, body: '[视频]' }),
        message({ id: 'photo', seq: 4, kind: 'image', image_url: 'https://example.test/photo.jpg' }),
        clip({ id: 'removed', seq: 5, removed: true }),
        clip({ id: 'unknown', seq: 6, exercise_ref: { v: 2 }, body: '新版动作留言' }),
      ))
      await act(async () => { root.render(<Harness />); await settle() })
      const bubbles = host.querySelectorAll('.chat-bubble')
      expect(bubbles[0].querySelector('.set-ref-play')).not.toBeNull()
      expect(bubbles[1].querySelector('.exercise-ref-card')?.textContent).toContain('暂停卧推')
      expect(bubbles[2].textContent).toBe('[视频]')
      expect(bubbles[3].querySelector('img')?.src).toBe('https://example.test/photo.jpg')
      expect(bubbles[4].textContent).toBe('该内容已被移除')
      expect(bubbles[5].textContent).toBe('新版动作留言')
      expect(cover()).toBeNull()
    })
  })

  it('图片加载失败后用 before_seq=seq+1 单条续签并更新 URL', async () => {
    chatApi.getMessages
      .mockResolvedValueOnce({
        messages: [message({ kind: 'image', body: null, image_url: 'https://old.example/image.jpg' })],
        meta: { other_last_read: null, has_more: false },
      })
      .mockResolvedValueOnce({
        messages: [message({ kind: 'image', body: null, image_url: 'https://new.example/image.jpg' })],
        meta: { other_last_read: null, has_more: false },
      })
    await act(async () => { root.render(<Harness initial={[conversation(0)]} />); await settle() })
    const image = host.querySelector<HTMLImageElement>('.chat-bubble img')!
    expect(image.src).toBe('https://old.example/image.jpg')
    await act(async () => { image.dispatchEvent(new Event('error')); await settle() })

    expect(chatApi.getMessages).toHaveBeenLastCalledWith('conversation', { mode: 'before', seq: 2, limit: 1 })
    expect(host.querySelector<HTMLImageElement>('.chat-bubble img')?.src).toBe('https://new.example/image.jpg')
  })

  it('组卡仅在 video_url 非空时显示播放入口，并把组定位信息交给右栏', async () => {
    const onPlayVideo = vi.fn()
    chatApi.getMessages.mockResolvedValue({
      messages: [
        setCardMessage({
          id: 'with-video',
          seq: 1,
          video_url: 'https://old.example/video.mp4',
          video_expires_in: 900,
        }),
        setCardMessage({ id: 'without-video', seq: 2 }),
      ],
      meta: { other_last_read: null, has_more: false },
    })
    await act(async () => { root.render(<Harness initial={[conversation(0)]} onPlayVideo={onPlayVideo} />); await settle() })
    await act(async () => { host.querySelector<HTMLButtonElement>('.chat-row')?.click(); await settle() })

    expect(host.querySelectorAll('.set-ref-card')).toHaveLength(2)
    expect(host.querySelectorAll('.set-ref-play')).toHaveLength(1)
    await act(async () => { host.querySelector<HTMLButtonElement>('.set-ref-play')?.click(); await settle() })
    expect(onPlayVideo).toHaveBeenCalledWith('student', {
      setLogId: setRef.set_log_id,
      dayDate: setRef.day_date,
      exerciseName: setRef.exercise_name,
      setIndex: 0,
    })
  })
  it('026 interleaves feedback with chat and never marks an in-flight load read after hiding', async () => {
    let finish!: (value: unknown) => void
    chatApi.getMessages.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const timeline = [
      { id: 'fb-after', created_at: '2026-07-22T11:00:00.000Z', content: <p data-feedback-test="after">later feedback</p> },
      { id: 'fb-before', created_at: '2026-07-22T09:00:00.000Z', content: <p data-feedback-test="before">earlier feedback</p> },
    ]
    await act(async () => { root.render(<Harness timeline={timeline} />); await settle() })
    await act(async () => { root.render(<Harness timeline={timeline} visible={false} />); await settle() })
    await act(async () => { finish({ messages: [message()], meta: { other_last_read: null, has_more: false } }); await settle() })
    expect(chatApi.markConversationRead).not.toHaveBeenCalled()
    const content = host.querySelector('.chat-thread')!.textContent!
    expect(content.indexOf('earlier feedback')).toBeLessThan(content.indexOf('请看一下动作'))
    expect(content.indexOf('请看一下动作')).toBeLessThan(content.indexOf('later feedback'))
  })

  it('026 preserves server sequence for chat messages sharing a timestamp', async () => {
    chatApi.getMessages.mockResolvedValue({ messages: [message({ id: 'z', seq: 1, body: 'first sequence' }), message({ id: 'a', seq: 2, body: 'second sequence' })], meta: { other_last_read: null, has_more: false } })
    await act(async () => { root.render(<Harness timeline={[{ id: 'fb', created_at: '2026-07-22T10:00:00.000Z', content: <p>feedback</p> }]} />); await settle() })
    const content = host.querySelector('.chat-thread')!.textContent!
    expect(content.indexOf('first sequence')).toBeLessThan(content.indexOf('second sequence'))
  })

})
