import {wallDate} from '../../../i18n/strings-wall'
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { CoachStudent, ExerciseStatsOverview, StudentOnboardingProfile } from '../../../api/types'
import { frontLayerOpen, isSuggestionTarget, TrainingOneRmContext } from './TrainingOneRmRow'
import { metricCells, Profile } from './ContextRail'
import { useGlobalKeyboardHandler } from '../../workspace/globalKeyboard'
import { S } from '../../../i18n/strings'

export interface StudentProfileProps {
  student: CoachStudent
  children: ReactNode
}

export function StudentProfile({student,children}:StudentProfileProps){
  return <section className="student-profile"><header><h3>{student.alias??student.display_name}</h3></header>
    {student.bond_status==='ended'&&<span className="student-ended-label">{S.workspace.studentRail.endedDate(student.ended_at?wallDate(student.ended_at,true):'—')}</span>}{children}</section>
}

/** Spec 042 §1: the student's profile hangs off the top-bar name instead of the history tab. */
export function StudentProfileCard({ student, studentName, profile, overview, disabled }: {
  student?: CoachStudent
  studentName: string
  profile?: StudentOnboardingProfile | null
  overview?: ExerciseStatsOverview | null
  disabled?: boolean
}) {
  const { openProfile, onProfileOpened } = useContext(TrainingOneRmContext) ?? {}
  const [open, setOpen] = useState(false)
  const [, relayout] = useState(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLElement>(null)
  const available = !!student && !disabled
  useEffect(() => { setOpen(false) }, [student?.id])
  // "Try it" in the what's-new dialog: a new token opens the card again.
  useEffect(() => {
    if (!available || !openProfile || openProfile.studentId !== student?.id) return
    setOpen(true)
    // Opened for the coach, not by them: start the keyboard on the name, so
    // Tab walks into the card like after a click.
    trigger.current?.focus({ preventScroll: true })
    onProfileOpened?.()
  }, [available, openProfile, student?.id, onProfileOpened])
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (trigger.current?.contains(target) || card.current?.contains(target)) return
      if (isSuggestionTarget(target)) return
      // A click elsewhere must leave the 1RM draft and any save error visible.
      if (card.current?.querySelector('.training-rm input')) return
      setOpen(false)
    }
    const resize = () => relayout(value => value + 1)
    document.addEventListener('mousedown', outside, true)
    window.addEventListener('resize', resize)
    return () => { document.removeEventListener('mousedown', outside, true); window.removeEventListener('resize', resize) }
  }, [open])
  useGlobalKeyboardHandler(({ event }) => {
    if (!open) return false
    // With a number typed the card stays open behind whatever the coach opens
    // next (account menu, change password). Keys typed there are not ours.
    const active = document.activeElement
    const items = [trigger.current, ...(card.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? [])]
      .filter((item): item is HTMLElement => !!item)
    const index = items.findIndex(item => item === active)
    if (frontLayerOpen()) return false
    // Shortcuts such as the command palette belong to the app.
    if (event.ctrlKey || event.metaKey || event.altKey) return false
    // Escape closes only the card; the open day card stays (higher than the editor's handlers).
    if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      trigger.current?.focus({ preventScroll: true })
      return true
    }
    // The card is portalled to the end of the page, so Tab would never reach
    // it from the name. Walk name → cells → buttons ourselves, and keep the
    // grid's shortcuts off keys meant for the card.
    if (index < 0) return false
    if (event.key === 'Tab' && items.length > 1) {
      event.preventDefault()
      const next = items[(index + (event.shiftKey ? items.length - 1 : 1)) % items.length]
      next.focus({ preventScroll: true })
      const panel = card.current
      if (panel?.contains(next)) {
        const bounds = panel.getBoundingClientRect()
        const control = next.getBoundingClientRect()
        // Leave room for the focus ring without scrolling the page behind the card.
        if (control.top < bounds.top + 4) panel.scrollTop += control.top - bounds.top - 4
        else if (control.bottom > bounds.bottom - 4) panel.scrollTop += control.bottom - bounds.bottom + 4
      }
    }
    return true
  }, 1000)
  const rect = open ? trigger.current?.getBoundingClientRect() : undefined
  return <>
    <button ref={trigger} type="button" className="block-student-name" data-student-profile-trigger="" title={studentName} disabled={!available}
      aria-haspopup="dialog" aria-expanded={!!open} onClick={() => setOpen(value => !value)}>
      <small>{S.block.student}</small> {studentName}{available && <span className="block-student-caret" aria-hidden="true">▾</span>}
    </button>
    {open && student && rect && createPortal(<section ref={card} role="dialog" aria-label={S.block.profileCard} className="student-profile-card"
      style={{ top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - 348)), maxHeight: Math.max(160, window.innerHeight - rect.bottom - 18) }}>
      <StudentProfile key={student.id} student={student}>
        <Profile studentId={student.bond_status === 'ended' ? undefined : student.id} profile={profile} compact />
        <div className="history-metrics">{metricCells({ level: 1, profile, detail: null, overview, reps: 0, weight: null }).map(cell => <div key={cell.label}><b>{cell.value}</b><small>{cell.label}</small></div>)}</div>
      </StudentProfile>
    </section>, document.body)}
  </>
}
