import { PromptDialog } from '../../../components/PromptDialog'
import { S } from '../../../i18n/strings'

export interface PastePrompt {
  days: { week: number; label: string; count: number }[]
  confirm: () => void
}

export function PasteConfirmation({ days, confirm, cancel }: PastePrompt & { cancel: () => void }) {
  const labels = days.map(({ week, label }, i) => days[i - 1]?.week === week ? label : `W${week} ${label}`)
  const total = days.reduce((count, day) => count + day.count, 0)
  return <PromptDialog title={S.editor.pasteOverwriteTitle(labels.join(S.editor.pasteDaySeparator))}
    body={S.editor.pasteOverwriteBody(days.length, total)} action={S.editor.pasteOverwrite} danger
    onAnswer={yes => yes ? confirm() : cancel()} />
}
