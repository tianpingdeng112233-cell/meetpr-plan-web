import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { S } from '../i18n/strings'
import { useGlobalKeyboardHandler } from '../features/workspace/globalKeyboard'
import './prompt-dialog.css'

interface Prompt {
  title: string
  body?: string
  action?: string
  danger?: boolean
}

export function PromptDialog({ title, body, action, danger, onAnswer }: Prompt & { onAnswer: (yes: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const el = dialog.current!
    if (el.showModal) el.showModal()
    else el.open = true
    el.querySelector('button')?.focus()
    return () => el.close?.()
  }, [])
  useGlobalKeyboardHandler(({ event }) => {
    const focused = document.activeElement?.closest('dialog[open]')
    if (focused && focused !== dialog.current) return false
    if ((event.metaKey || event.ctrlKey) && ['k', 's'].includes(event.key.toLowerCase())) event.preventDefault()
    if (event.key === 'Escape') { event.preventDefault(); onAnswer(false) }
    return true
  }, 1100) // Above CommandPalette (1000), including when it initiated navigation.
  return <dialog ref={dialog} role="dialog" className="paste-confirm" aria-labelledby={id} aria-describedby={body ? id + '-body' : undefined}
    onCancel={event => { event.preventDefault(); onAnswer(false) }}>
    <h3 id={id}>{title}</h3>
    {body && <p id={id + '-body'}>{body}</p>}
    <div>
      {action && <button type="button" onClick={() => onAnswer(false)}>{S.common.cancel}</button>}
      <button type="button" className={danger ? 'go danger' : 'go'} onClick={() => onAnswer(true)}>{action ?? S.common.gotIt}</button>
    </div>
  </dialog>
}

interface PromptRequest extends Prompt {
  id: number
  resolve: (yes: boolean) => void
}

function splitMessage(message: string) {
  // English sentence punctuation needs a boundary (dates, decimals, API paths).
  const title = message.match(/^.*?(?:[。？！]|[.?!](?=\s|$)|(?=\n|$))/)?.[0] ?? message
  return { title, body: message.slice(title.length).trim() }
}

export function usePromptDialog() {
  const [request, setRequest] = useState<PromptRequest | null>(null)
  const pending = useRef<PromptRequest[]>([])
  const nextId = useRef(0)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      for (const item of pending.current) item.resolve(false)
      pending.current = []
    }
  }, [])

  const open = useCallback((prompt: Prompt) => {
    // Guard synchronously, even for two clicks before React commits. Never
    // replay an action later, but keep errors from writes already in flight.
    if (!mounted.current || (prompt.action && pending.current.length)) return Promise.resolve(false)
    return new Promise<boolean>(resolve => {
      const item = { ...prompt, id: ++nextId.current, resolve }
      if (pending.current.push(item) === 1) setRequest(item)
    })
  }, [])
  const confirm = useCallback((message: string, action: string, options?: { danger: boolean }) =>
    open({ ...splitMessage(message), action, ...options }), [open])
  const alert = useCallback((message: string) => open(splitMessage(message)), [open])

  const dialog = request && createPortal(<PromptDialog key={request.id} {...request} onAnswer={yes => {
    if (pending.current[0] !== request) return
    pending.current.shift()
    setRequest(pending.current[0] ?? null)
    request.resolve(yes)
  }} />, document.body)
  return { confirm, alert, dialog }
}
