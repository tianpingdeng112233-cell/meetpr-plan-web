import { sendTextMessage } from '../../api/chat'
import { ApiException } from '../../api/client'
import { isBindLost, isContentBlocked } from '../../api/errors'
import type { ChatMessage } from '../../api/types'
import { newClientId } from './chatModel'

export type OutboxState =
  | { state: 'sending' }
  | { state: 'failed'; code?: string; retryable: boolean }
  | { state: 'confirmed'; message: ChatMessage }

export interface OutboxItem {
  clientId: string
  conversationId: string
  body: string
  status: OutboxState
}

function appendDraft(current: string, next: string): string {
  return current ? `${current}\n${next}` : next
}

export interface ChatOutbox {
  itemsFor(conversationId: string): OutboxItem[]
  enqueue(conversationId: string, body: string): void
  takeBlockedDraft(conversationId: string, currentDraft?: string): string | undefined
  editBlockedDraft(conversationId: string, text: string): void
  publishConfirmed(message: ChatMessage): void
  retry(clientId: string): void
  discard(clientId: string): void
  reconcile(conversationId: string, messages: ChatMessage[], myUserId: string): void
  acknowledgeConfirmed(clientId: string): void
  subscribe(listener: () => void): () => void
  setErrorSink(sink: ((error: unknown) => void) | null): void
  suspend(): void
  resume(): void
  reset(): void
}

export function createChatOutbox({ send }: {
  send: (conversationId: string, body: string, clientId: string) => Promise<ChatMessage>
}): ChatOutbox {
  let suspended = false
  const held: OutboxState = { state: 'failed', code: 'ACCOUNT_SUSPENDED', retryable: true }
  type StoredItem = OutboxItem & { originalDraft?: string }
  let items: StoredItem[] = []
  let errorSink: ((error: unknown) => void) | null = null
  const blockedDrafts = new Map<string, string>()
  const returnedDrafts = new Map<string, string>()
  const listeners = new Set<() => void>()
  const draining = new Set<string>()
  const notify = () => listeners.forEach((listener) => listener())

  const replace = (clientId: string, update: (item: StoredItem) => StoredItem) => {
    const index = items.findIndex((item) => item.clientId === clientId)
    if (index < 0) return false
    items = items.map((item, itemIndex) => itemIndex === index ? update(item) : item)
    notify()
    return true
  }

  const drain = async (conversationId: string) => {
    if (suspended || draining.has(conversationId)) return
    draining.add(conversationId)
    try {
      while (!suspended) {
        const pending = items.find((item) => (
          item.conversationId === conversationId && item.status.state !== 'confirmed'
        ))
        if (!pending) return
        // Never let a later message overtake an earlier failed one. Retrying
        // (or discarding) the head resumes this conversation's queue.
        if (pending.status.state === 'failed') return

        try {
          let message: ChatMessage
          try {
            message = await send(pending.conversationId, pending.body, pending.clientId)
          } catch (caught) {
            if (!(caught instanceof ApiException && caught.status === 409 && caught.code === 'CHAT_SEQUENCE_CONFLICT')) {
              throw caught
            }
            if (!items.some(item => item.clientId === pending.clientId && item.status.state === 'sending')) continue
            message = await send(pending.conversationId, pending.body, pending.clientId)
          }
          // A poll can reconcile this clientId while POST is still in flight.
          // In that case the server message is already rendered; never resurrect it.
          replace(pending.clientId, (current) => ({
            ...current,
            status: { state: 'confirmed', message },
          }))
        } catch (caught) {
          if (isContentBlocked(caught)) {
            if (items.some(item => item.clientId === pending.clientId)) {
              const previous = blockedDrafts.get(conversationId)
              blockedDrafts.set(conversationId, appendDraft(previous ?? '', pending.originalDraft ?? pending.body))
              items = items.filter(item => item.clientId !== pending.clientId)
              notify()
            }
            continue
          }
          const missing = caught instanceof ApiException && caught.status === 404
          const bindLost = isBindLost(caught)
          const status: OutboxState = {
            state: 'failed',
            code: caught instanceof ApiException ? caught.code : undefined,
            retryable: !bindLost && !missing,
          }
          if (bindLost || missing) {
            const stillExists = items.some((item) => item.clientId === pending.clientId)
            if (stillExists) {
              items = items.map((item) => (
                item.conversationId === conversationId && item.status.state === 'sending'
                  ? { ...item, status }
                  : item
              ))
              notify()
            }
          } else {
            replace(pending.clientId, (current) => ({ ...current, status }))
          }
          errorSink?.(caught)
        }
      }
    } finally {
      draining.delete(conversationId)
    }
  }

  return {
    itemsFor: (conversationId) => items.filter((item) => item.conversationId === conversationId),
    enqueue: (conversationId, draft) => {
      items = [...items, {
        clientId: newClientId(),
        conversationId,
        body: draft.trim(),
        originalDraft: draft,
        status: suspended ? held : { state: 'sending' },
      }]
      notify()
      void drain(conversationId)
    },
    takeBlockedDraft: (conversationId, currentDraft = '') => {
      const rejected = blockedDrafts.get(conversationId)
      if (suspended || !rejected) return undefined
      const draft = appendDraft(currentDraft, rejected)
      returnedDrafts.set(conversationId, draft)
      blockedDrafts.delete(conversationId)
      return draft
    },
    editBlockedDraft: (conversationId, text) => {
      if (!returnedDrafts.has(conversationId)) return
      if (text) returnedDrafts.set(conversationId, text)
      else returnedDrafts.delete(conversationId)
    },
    publishConfirmed: (message) => {
      if (items.some((item) => item.clientId === message.client_id)) return
      items = [...items, {
        clientId: message.client_id,
        conversationId: message.conversation_id,
        body: message.body ?? '',
        status: { state: 'confirmed', message },
      }]
      notify()
    },
    retry: (clientId) => {
      let conversationId: string | null = null
      const changed = replace(clientId, (item) => {
        if (item.status.state !== 'failed' || !item.status.retryable) return item
        conversationId = item.conversationId
        return { ...item, status: { state: 'sending' } }
      })
      if (changed && conversationId) void drain(conversationId)
    },
    discard: (clientId) => {
      const conversationId = items.find((item) => item.clientId === clientId)?.conversationId
      const next = items.filter((item) => item.clientId !== clientId)
      if (next.length === items.length) return
      items = next
      notify()
      if (conversationId) void drain(conversationId)
    },
    reconcile: (conversationId, messages, myUserId) => {
      const confirmedIds = new Set(messages
        .filter((message) => message.sender_id === myUserId)
        .map((message) => message.client_id))
      const next = items.filter((item) => (
        item.conversationId !== conversationId || !confirmedIds.has(item.clientId)
      ))
      if (next.length === items.length) return
      items = next
      notify()
    },
    acknowledgeConfirmed: (clientId) => {
      const item = items.find((candidate) => candidate.clientId === clientId)
      if (item?.status.state !== 'confirmed') return
      items = items.filter((candidate) => candidate.clientId !== clientId)
      notify()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setErrorSink: (sink) => { errorSink = sink },
    suspend: () => {
      suspended = true
      for (const [id, text] of returnedDrafts) {
        const pending = blockedDrafts.get(id)
        blockedDrafts.set(id, pending ? `${text}\n${pending}` : text)
      }
      returnedDrafts.clear()
      items = items.map(item => item.status.state === 'sending' ? { ...item, status: held } : item)
      notify()
    },
    resume: () => { suspended = false },
    reset: () => {
      suspended = false
      items = []
      blockedDrafts.clear()
      returnedDrafts.clear()
      errorSink = null
      notify()
    },
  }
}

// A late response still settles in the outbox that issued it. Keep suspended
// outboxes in this tab and reattach them only when their owner signs in.
const suspendedOutboxes = new Map<string, ChatOutbox>()
export let chatOutbox = createChatOutbox({ send: sendTextMessage })

export function suspendChatOutbox(userId?: string) {
  chatOutbox.suspend()
  if (userId) suspendedOutboxes.set(userId, chatOutbox)
}

export function resumeChatOutbox(userId: string) {
  chatOutbox = suspendedOutboxes.get(userId) ?? createChatOutbox({ send: sendTextMessage })
  suspendedOutboxes.delete(userId)
  chatOutbox.resume()
}
