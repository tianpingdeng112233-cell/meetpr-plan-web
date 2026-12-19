import { useId, useLayoutEffect, useRef } from 'react'
import { S } from '../../../i18n/strings'
import { useGlobalKeyboardHandler } from '../../workspace/globalKeyboard'

export interface PastePrompt {
  days: { week: number; label: string; count: number }[]
  confirm: () => void
}

export function PasteConfirmation({ days, confirm, cancel }: PastePrompt & { cancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const el = dialog.current!
    if (el.showModal) el.showModal()
    else el.open = true
    return () => el.close?.()
  }, [])
  useGlobalKeyboardHandler(({ event }) => {
    if (event.key === 'Escape') { event.preventDefault(); cancel() }
    return true
  }, 100)
  const labels = days.map(({ week, label }, i) => days[i - 1]?.week === week ? label : `W${week} ${label}`)
  const total = days.reduce((count, day) => count + day.count, 0)
  return <dialog ref={dialog} role="dialog" className="paste-confirm" aria-labelledby={id} aria-describedby={id + '-body'}
    onCancel={cancel}>
    <h3 id={id}>{S.editor.pasteOverwriteTitle(labels.join(S.editor.pasteDaySeparator))}</h3>
    <p id={id + '-body'}>{S.editor.pasteOverwriteBody(days.length, total)}</p>
    <div>
      <button type="button" onClick={cancel}>{S.common.cancel}</button>
      <button type="button" className="go" onClick={confirm}>{S.editor.pasteOverwrite}</button>
    </div>
  </dialog>
}
