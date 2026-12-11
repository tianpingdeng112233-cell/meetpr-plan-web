import { useEffect, useRef, type MutableRefObject } from 'react'
import { chatOutbox } from './chatOutbox'

// The response can arrive after switching students or opening a video reply.
// Return rejected text only to the matching conversation's text composer.
export function useBlockedChatDraft(conversationId: string | null, draft: MutableRefObject<string>, restore: (text: string) => void) {
  const restoreRef = useRef(restore)
  restoreRef.current = restore
  useEffect(() => {
    if (!conversationId) return
    const receive = () => {
      const text = chatOutbox.takeBlockedDraft(conversationId, draft.current)
      if (text) {
        draft.current = text
        restoreRef.current(text)
      }
    }
    receive()
    return chatOutbox.subscribe(receive)
  }, [conversationId, draft])
}
