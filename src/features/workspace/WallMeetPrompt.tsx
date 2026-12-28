import { placeWallPopover, wallViewport } from './wallLayout'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  getCoachMeetResults,
  resolveOneRmPrompt,
  type CoachMeetResults,
  type TrainingOneRm,
} from '../../api/meetResults'
import type { MeetPrompt } from '../../api/overviewAlerts'
import { S } from '../../i18n/strings'
import { w, wallDate } from '../../i18n/strings-wall'

export function WallMeetPrompt({
  prompt,
  name,
  anchor,
  close,
  done,
}: {
  prompt: MeetPrompt
  name: string
  anchor: HTMLElement
  close: () => void
  done: (message: string) => void
}) {
  const [data, setData] = useState<CoachMeetResults['one_rm_prompt']>(null)
  const [selected, select] = useState<Partial<TrainingOneRm>>({})
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [attempt, retry] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    setError(false)
    getCoachMeetResults(prompt.student_id).then(
      ({ one_rm_prompt: p }) => {
        if (!live) return
        if (!p || p.meet_result_id !== prompt.meet_result_id) {
          setError(true)
          return
        }
        setData(p)
        select(
          Object.fromEntries(
            p.lifts
              .filter((l) => l.current_one_rm_kg == null || Number(l.meet_kg) > Number(l.current_one_rm_kg))
              .map((l) => [l.lift + '_1rm_kg', l.meet_kg]),
          ),
        )
      },
      () => {
        if (live) setError(true)
      },
    )
    return () => {
      live = false
    }
  }, [prompt, attempt])
  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (!busy && !panel.current?.contains(e.target as Node) && e.target !== anchor) close()
    }
    const key = (e: KeyboardEvent) => {
      if (!busy && e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [close, busy, anchor])
  async function submit(adopt: boolean) {
    if (busy || !data) return
    setBusy(true)
    setError(false)
    try {
      await resolveOneRmPrompt(
        prompt.student_id,
        prompt.meet_result_id,
        adopt ? { action: 'adopt', one_rm: selected } : { action: 'dismiss' },
      )
      done(w(adopt ? 'adopted' : 'dismissed', name))
    } catch {
      setError(true)
      setBusy(false)
    }
  }
  const [position, setPosition] = useState({ left: 0, top: 0 })
  useLayoutEffect(() => {
    const element = panel.current!
    function place() {
      const r = anchor.getBoundingClientRect()
      const { width, height } = element.getBoundingClientRect()
      setPosition(placeWallPopover(r, { width, height }, wallViewport()))
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(element)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      observer?.disconnect()
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [anchor])
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={w('resultBtn')}
      className="pop meet-prompt"
      style={{ position: 'fixed', ...position }}
    >
      <h4>
        {name}
        <span className="pill">
          {wallDate(prompt.meet_date)} {prompt.name}
        </span>
      </h4>
      {data?.lifts.map((l) => {
        const key = `${l.lift}_1rm_kg` as const
        return (
          <label key={key}>
            <input
              type="checkbox"
              disabled={busy}
              checked={selected[key] != null}
              onChange={(e) => {
                const next = { ...selected }
                if (e.target.checked) next[key] = l.meet_kg
                else delete next[key]
                select(next)
              }}
            />
            {w(l.lift)}
            <span>
              {l.current_one_rm_kg ?? '—'} → <b>{l.meet_kg}</b>
              {l.meet_date && l.meet_date < data.meet_date &&
                <small> <time dateTime={l.meet_date} title={l.meet_date}>{wallDate(l.meet_date)}</time></small>}
            </span>
          </label>
        )
      })}
      {!data && !error && S.common.loadingEllipsis}
      {error && (
        <p role="alert">
          {data ? S.common.retry : <button onClick={() => retry(attempt + 1)}>{S.common.retry}</button>}
        </p>
      )}
      <p className="base">{w('resultHint')}</p>
      <footer>
        <button className="clear" disabled={busy || !data} onClick={() => void submit(false)}>
          {w('dismiss')}
        </button>
        <span className="sp" />
        <button className="btn" disabled={busy} onClick={close}>
          {S.common.cancel}
        </button>
        <button
          className="btn p"
          disabled={busy || !Object.keys(selected).length}
          onClick={() => void submit(true)}
        >
          {w('update')}
        </button>
      </footer>
    </div>
  )
}
