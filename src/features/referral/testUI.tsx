import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { installLocalStorageMock } from '../../test/localStorageMock'

export const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
export const failure = (error: string, status = 422) => reply({ error }, status)

export function ui() {
  let root: Root
  const host = document.createElement('div')
  const requests: { path: string; body: Record<string, unknown>; opts: RequestInit }[] = []
  const fetcher =
    vi.fn<(path: string, body: Record<string, unknown>, opts: RequestInit) => Response | Promise<Response>>()
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    installLocalStorageMock()
    sessionStorage.clear()
    document.body.append(host)
    root = createRoot(host)
    requests.length = 0
    fetcher.mockReset()
    vi.stubGlobal('fetch', (url: string, opts: RequestInit) => {
      const path = url.replace(/^\/api/, '')
      const body = typeof opts.body === 'string' ? JSON.parse(opts.body) : {}
      requests.push({ path, body, opts })
      return fetcher(path, body, opts)
    })
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  const render = async (node: ReactNode) => {
    await act(async () => root.render(node))
  }
  const button = (label: string) => {
    const matches = [...host.querySelectorAll('button,a')].filter((el) => el.textContent === label)
    expect(matches.length, label + ' in ' + host.textContent).toBeGreaterThan(0)
    return matches[matches.length - 1] as HTMLButtonElement
  }
  const click = async (label: string) => {
    await act(async () => button(label).click())
  }
  const input = (name: string) =>
    host.querySelector<HTMLInputElement>('input[name="' + name + '"],input[placeholder="' + name + '"]')!
  const fill = async (name: string, value: string) => {
    const el = input(name)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const wait = async (label: string) => {
    for (let i = 0; i < 100 && !host.textContent?.includes(label); i++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10))
      })
    expect(host.textContent).toContain(label)
  }
  return { host, requests, fetcher, render, click, button, fill, input, wait }
}
