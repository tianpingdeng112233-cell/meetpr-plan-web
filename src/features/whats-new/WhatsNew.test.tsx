import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WhatsNew } from './WhatsNew'

let host: HTMLDivElement, root: Root
const close = vi.fn()
const go = vi.fn()
const feature = {
  key:'first', title:'介绍', go,
  steps:['第一步','第二步','第三步'].map(text => ({text, image:'example.webp',
    target:{x:20,y:20,width:30,height:40}, camera:{x:0,y:0,scale:1}})),
}
function render(reduced = false) {
  vi.stubGlobal('matchMedia',() => ({matches:reduced}))
  act(() => root.render(<WhatsNew items={[{...feature},{...feature,key:'second',title:'另一条'}]} onClose={close} />))
}
const click = (label:string) => act(() => [...host.querySelectorAll('button')].find(b => b.textContent?.includes(label))!.click())
const current = () => host.querySelector('[aria-current=step]')?.textContent
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('advances, jumps, loops, and restores focus after Escape', () => {
  document.body.tabIndex = -1
  document.body.focus()
  render()
  expect(host.contains(document.activeElement)).toBe(true)
  expect(current()).toContain('第一步')
  act(() => vi.advanceTimersByTime(1300))
  render() // an unrelated workspace refresh must not restart the tour
  act(() => vi.advanceTimersByTime(1300))
  expect(current()).toContain('第二步')
  click('第三步')
  expect(current()).toContain('第三步')
  act(() => vi.advanceTimersByTime(4600))
  expect(current()).toContain('第一步')
  act(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})))
  expect(close).toHaveBeenCalledOnce()
  act(() => root.render(null))
  expect(document.activeElement).toBe(document.body)
  document.body.removeAttribute('tabindex')
})

it('keeps reduced motion still and supports paging and try it', () => {
  render(true)
  click('第二步')
  act(() => vi.advanceTimersByTime(30000))
  expect(current()).toContain('第二步')
  click('›')
  expect(host.textContent).toContain('另一条')
  expect(current()).toContain('第一步')
  click('去试试')
  expect(close).toHaveBeenCalledOnce()
  expect(go).toHaveBeenCalledOnce()
})

it('pages in both directions without wrapping, resetting only on a page change', () => {
  render()
  const arrow = (key:string) => act(() => document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})))
  const previous = host.querySelector<HTMLButtonElement>('[aria-label="上一条新功能"]')
  const next = host.querySelector<HTMLButtonElement>('[aria-label="下一条新功能"]')
  expect(host.textContent).not.toContain('下一个')
  expect(host.textContent).toContain('1 / 2')
  expect(previous?.disabled).toBe(true)
  expect(next?.disabled).toBe(false)
  click('第三步')
  arrow('ArrowLeft')
  expect(current()).toContain('第三步')
  act(() => { next!.focus(); next!.click() })
  expect(host.textContent).toContain('2 / 2')
  expect(current()).toContain('第一步')
  expect(previous?.disabled).toBe(false)
  expect(next?.disabled).toBe(true)
  expect(host.contains(document.activeElement)).toBe(true)
  click('第二步')
  arrow('ArrowRight')
  expect(current()).toContain('第二步')
  arrow('ArrowLeft')
  expect(host.textContent).toContain('1 / 2')
  expect(current()).toContain('第一步')
  act(() => vi.advanceTimersByTime(2000))
  arrow('ArrowRight')
  expect(host.textContent).toContain('2 / 2')
  act(() => vi.advanceTimersByTime(600))
  expect(current()).toContain('第一步')
  act(() => vi.advanceTimersByTime(2000))
  expect(current()).toContain('第二步')
  click('‹')
  expect(host.textContent).toContain('1 / 2')
  expect(current()).toContain('第一步')
  expect(close).not.toHaveBeenCalled()
})

it('hides both arrows and the counter for a single feature', () => {
  act(() => root.render(<WhatsNew items={[feature]} onClose={close} />))
  expect(host.querySelector('footer')?.textContent).toBe('去试试')
})

it('switches the button when paging and only closes a feature without an action', () => {
  const notice = {key:'notice',title:'通知',steps:feature.steps}
  act(() => root.render(<WhatsNew items={[notice,feature]} onClose={close} />))
  const button = () => host.querySelector('footer button')?.textContent
  expect(button()).toBe('知道了')
  click('›')
  expect(button()).toBe('去试试')
  click('‹')
  expect(button()).toBe('知道了')
  click('知道了')
  expect(close).toHaveBeenCalledOnce()
  expect(go).not.toHaveBeenCalled()
})

it('renders screenshots at their logical size in the demo viewport', () => {
  render()
  const image = host.querySelector<SVGImageElement>('svg image')!
  expect(image.ownerSVGElement?.getAttribute('viewBox')).toBe('0 0 630 520')
  expect(image.getAttribute('width')).toBe('1440')
  expect(image.getAttribute('height')).toBe('900')
})
