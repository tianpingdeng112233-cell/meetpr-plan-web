import type { ReactNode } from 'react'
import { Field } from './CoachAccessFrame'

const digitLimit = 11
const digitsOnly = (value: string) => value.replace(/\D/g, '')

function grouped(digits: string) {
  return [digits.slice(0, 3), digits.slice(3, 7), digits.slice(7)].filter(Boolean).join(' ')
}

// Native beforeinput also covers software keyboards. Extend a single delete
// across the separator so the browser removes the neighboring digit in one edit.
function attachPhoneInput(input: HTMLInputElement | null) {
  if (!input) return
  input.onbeforeinput = event => {
    const caret = input.selectionStart
    if (caret === null || caret !== input.selectionEnd) return
    if (event.inputType === 'deleteContentBackward' && input.value[caret - 1] === ' ') {
      input.setSelectionRange(caret - 2, caret)
    } else if (event.inputType === 'deleteContentForward' && input.value[caret] === ' ') {
      input.setSelectionRange(caret, caret + 2)
    }
  }
}

interface Props {
  digits: string
  onChange: (digits: string) => void
  disabled: boolean
  error?: ReactNode
}

export function CoachPhoneField({ digits, onChange, disabled, error }: Props) {
  function applyEdit(input: HTMLInputElement, next: string, digitsBeforeCaret: number) {
    const value = grouped(next)
    if (input.value !== value) input.value = value
    const caret = grouped(next.slice(0, digitsBeforeCaret)).length
    input.setSelectionRange(caret, caret)
    onChange(next)
  }

  return <Field name="phone" label="手机号" placeholder="手机号" type="tel" autoComplete="tel-national"
    inputRef={attachPhoneInput} maxLength={13} error={error} disabled={disabled} value={grouped(digits)}
    onChange={event => {
      const input = event.currentTarget
      const prefix = input.value.slice(0, input.selectionStart ?? input.value.length)
      applyEdit(input, digitsOnly(input.value).slice(0, digitLimit), digitsOnly(prefix).length)
    }}
    onPaste={event => {
      event.preventDefault()
      const input = event.currentTarget
      const before = digitsOnly(input.value.slice(0, input.selectionStart ?? 0))
      const after = digitsOnly(input.value.slice(input.selectionEnd ?? input.value.length))
      const paste = digitsOnly(event.clipboardData.getData('text/plain')).slice(0, digitLimit - before.length - after.length)
      if (paste) applyEdit(input, before + paste + after, before.length + paste.length)
    }} />
}
