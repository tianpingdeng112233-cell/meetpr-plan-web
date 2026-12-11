import { S } from '../../i18n/strings'
import { useLayoutEffect, useRef, useState } from 'react'
import { request } from '../../api/client'
import type { CoachView } from './CoachShell'
import './coach-tour.css'

const steps: { view: CoachView; title: string; body: string }[] = [
  { view: 'board', title: '总览', body: '每位学员的完成率、提醒和 e1RM 都在这里，需要注意的排在最前。' },
  { view: 'editor', get title() { return S.workspace.nav.editor }, body: '按周给学员写计划，写完点「发布给学员」，学员在 App 里收到。' },
  { view: 'catalog', title: '动作库', body: '写计划用的动作都在这里，也可以新建自己的动作。' },
  { view: 'tracking', title: '追踪', body: '查看每位学员的 e1RM、容量和 RPE 趋势。' },
  { view: 'board', title: '先邀请学员', body: '把邀请消息或二维码发给学员，学员提交后在右边点「接受」。' },
]

export function CoachTour({ onView, onComplete }: { onView: (view: CoachView) => Promise<boolean>; onComplete: () => void }) {
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const lock = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const popover = useRef<HTMLElement>(null)
  const nextButton = useRef<HTMLButtonElement>(null)
  const [spot, setSpot] = useState<DOMRect | null>(null)
  const step = steps[index]
  const last = index === steps.length - 1

  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal?.()
    return () => { el.close?.() }
  }, [])
  useLayoutEffect(() => {
    const target = document.querySelector<HTMLElement>(last ? '.overview-page .overview-invite' : `[data-tour-nav="${step.view}"]`)
    if (!target) return
    const measure = () => setSpot(target.getBoundingClientRect())
    measure()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(target)
    if (popover.current) observer?.observe(popover.current)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [step, last])
  useLayoutEffect(() => {
    if (!busy) nextButton.current?.focus()
  }, [index, busy])

  async function advance(finish: boolean) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setFailed(false)
    try {
      if (finish) {
        await request('/coach/tour/complete', { method: 'POST', retryRateLimit: false })
        onComplete()
      } else if (await onView(steps[index + 1].view)) {
        setIndex(index + 1)
      }
    } catch { setFailed(true) }
    finally { lock.current = false; setBusy(false) }
  }

  const left = spot && Math.max(8, Math.min(last ? spot.left : spot.right + 17, window.innerWidth - 348))
  const top = spot && Math.max(8, Math.min(last ? spot.bottom + 16 : spot.top - 9,
    window.innerHeight - (popover.current?.offsetHeight ?? 180) - 8))
  return <dialog className="coach-tour" ref={dialog} role="dialog" aria-modal="true" aria-label="首次引导"
    onCancel={event => { event.preventDefault(); void advance(true) }}
    onKeyDown={event => event.stopPropagation()}>
    {spot && <div aria-hidden="true" className="coach-tour-spot" style={{ left: spot.left, top: spot.top, width: spot.width, height: spot.height }} />}
    <section ref={popover} className={`coach-tour-pop${last ? ' below' : ''}`} style={{ left: left ?? 16, top: top ?? 16 }}>
      <h3>{step.title}</h3>
      <p>{step.body}</p>
      {failed && <p role="alert">保存失败，请重试</p>}
      <footer><span>{index + 1} / 5</span>
        {!last && <button type="button" disabled={busy} onClick={() => void advance(true)}>跳过</button>}
        <button ref={nextButton} type="button" disabled={busy} onClick={() => void advance(last)}>{last ? '完成' : '下一步'}</button>
      </footer>
    </section>
  </dialog>
}
