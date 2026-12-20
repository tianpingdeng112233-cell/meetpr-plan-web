import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, onTestFinished, vi } from 'vitest'
import { S, setLocale } from '../i18n/strings'
import { usePromptDialog } from './PromptDialog'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

function mount() {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const result = vi.fn()
  function Page() {
    const { confirm, alert, dialog } = usePromptDialog()
    return <><button onClick={() => void confirm('删除？无法恢复。', S.common.delete, { danger: true }).then(result)}>Ask</button>
      <button id="inform" onClick={() => void alert('Failed at W2.1.').then(result)}>Inform</button>
      {dialog}</>
  }
  act(() => root.render(<StrictMode><Page /></StrictMode>))
  onTestFinished(() => { act(() => root.unmount()); host.remove(); setLocale('zh') })
  const ask = () => act(() => host.querySelector('button')!.click())
  ask()
  return { result, ask, unmount: () => act(() => root.render(null)) }
}

const dialog = () => document.querySelector<HTMLDialogElement>('dialog[open]')!

it('focuses Cancel and only approves a destructive action on explicit confirmation', async () => {
  const { result } = mount()
  expect(dialog().querySelector('h3')?.textContent).toBe('删除？')
  expect(dialog().querySelector('p')?.textContent).toBe('无法恢复。')
  expect(document.activeElement?.textContent).toBe('取消')
  const go = dialog().querySelector<HTMLButtonElement>('button.danger')!
  expect(go.textContent).toBe('删除')
  await act(async () => go.click())
  expect(result.mock.calls).toEqual([[true]])
  expect(dialog()).toBeNull()
})

it.each(['cancel', 'Escape', 'unmount'])('declines exactly once on %s', async how => {
  const { result, unmount } = mount()
  if (how === 'unmount') unmount()
  else if (how === 'cancel') act(() => dialog().querySelector('button')!.click())
  else act(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  await Promise.resolve()
  expect(result.mock.calls).toEqual([[false]])
  expect(dialog()).toBeNull()
})

it('rejects repeated requests without replacing the first decision', async () => {
  const { result, ask } = mount()
  ask()
  await Promise.resolve()
  expect(result.mock.calls).toEqual([[false]])
  await act(async () => dialog().querySelector<HTMLButtonElement>('.go')!.click())
  expect(result.mock.calls).toEqual([[false], [true]])
})

it.each([['zh', '知道了'], ['zh-Hant', '知道了'], ['en', 'Got it']] as const)('acknowledges a notice in %s', async (locale, label) => {
  setLocale(locale)
  const { result } = mount()
  await act(async () => dialog().querySelector('button')!.click())
  act(() => document.querySelector<HTMLButtonElement>('#inform')!.click())
  expect(dialog().querySelectorAll('button')).toHaveLength(1)
  expect(dialog().querySelector('p')).toBeNull()
  expect(document.activeElement?.textContent).toBe(label)
  await act(async () => dialog().querySelector('button')!.click())
  expect(result).toHaveBeenCalledTimes(2)
  expect(dialog()).toBeNull()
})

it('keeps a late error until the current decision is made and lets Escape dismiss it', async () => {
  const { result } = mount()
  act(() => document.querySelector<HTMLButtonElement>('#inform')!.click())
  await act(async () => dialog().querySelector('button')!.click())
  expect(result.mock.calls).toEqual([[false]])
  expect(dialog().querySelector('h3')?.textContent).toBe('Failed at W2.1.')
  expect(document.activeElement?.textContent).toBe('知道了')
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })))
  expect(dialog()).toBeNull()
  expect(result).toHaveBeenCalledTimes(2)
})
