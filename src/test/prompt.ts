import { act } from 'react'
import { expect } from 'vitest'
import { S } from '../i18n/strings'

export function promptDialog() {
  return document.querySelector<HTMLDialogElement>('dialog.paste-confirm[open]')
}

export function promptText() {
  const dialog = promptDialog()!
  expect(dialog).not.toBeNull()
  return [...dialog.querySelectorAll('h3, p')].map(item => item.textContent).join('')
}

export async function answerPrompt(accept: boolean) {
  const buttons = promptDialog()!.querySelectorAll('button')
  expect(buttons).toHaveLength(2)
  expect(buttons[0].textContent).toBe(S.common.cancel)
  await act(async () => buttons[accept ? 1 : 0].click())
}

export async function acknowledge() {
  const buttons = promptDialog()!.querySelectorAll('button')
  expect(buttons).toHaveLength(1)
  expect(buttons[0].textContent).toBe(S.common.gotIt)
  await act(async () => buttons[0].click())
  expect(promptDialog()).toBeNull()
}
