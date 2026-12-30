import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiException } from '../../api/client'
import { decideOneRmSuggestion, type SuggestionAction } from '../../api/overviewAlerts'
import type { LiftFamily } from '../../api/types'
import { S } from '../../i18n/strings'
import { trainingKg } from './WorkspaceCommon'
import type { SuggestionCard } from './trainingAlertsModel'

const slot = (card: SuggestionCard) => `${card.studentId}:${card.suggestion.lift}`
// A lighter candidate may advance seen_through without changing the displayed
// record. Only the record's own timestamp changes when it reappears (111 R3).
export const suggestionVersion = (card: SuggestionCard) => `${card.alertKey}:${card.at}`

export function useOneRmSuggestions(
  adopt: (id: string, lift: LiftFamily, kg: string) => void,
  notify: (message: string) => void,
  refresh: () => Promise<void>,
  syncConflict: (id: string) => void,
  /** The suggestions in the snapshot on screen; a new array means a newer snapshot was applied. */
  snapshot: object | undefined,
) {
  const [resolved, setResolved] = useState(new Set<string>())
  const [busy, setBusy] = useState(new Set<string>())
  const [failed, setFailed] = useState(new Map<string, string>())
  // After a 409 the lift stays locked until a newer snapshot is on screen,
  // whichever refresh or poll brings it.
  const [outdated, setOutdated] = useState(new Map<string, object | undefined>())
  const latestSnapshot = useRef(snapshot)
  latestSnapshot.current = snapshot
  // Claim the athlete/lift synchronously, before React disables both buttons.
  const inFlight = useRef(new Set<string>())
  useEffect(() => () => inFlight.current.clear(), [])

  const status = useCallback((card: SuggestionCard) => {
    if (busy.has(slot(card)) || (outdated.has(slot(card)) && outdated.get(slot(card)) === snapshot)) return 'busy'
    if (failed.get(slot(card)) === suggestionVersion(card)) return 'failed'
  }, [busy, failed, outdated, snapshot])

  async function decide(card: SuggestionCard, action: SuggestionAction, name: string) {
    const key = slot(card)
    const version = suggestionVersion(card)
    if (status(card) === 'busy' || inFlight.current.has(key) || resolved.has(version)) return
    inFlight.current.add(key)
    setBusy(new Set(inFlight.current))
    const copy = S.workspace.trainingAlerts
    let result
    try {
      result = await decideOneRmSuggestion(card.suggestion, action)
      if (!inFlight.current.has(key)) return
    } catch (error) {
      if (!inFlight.current.has(key)) return
      if (!(error instanceof ApiException && error.status === 409 && error.code === 'ONE_RM_SUGGESTION_CHANGED')) {
        setFailed(previous => new Map(previous).set(key, version))
        return
      }
      notify(copy.suggestionChanged)
      setFailed(previous => {
        const next = new Map(previous)
        next.delete(key)
        return next
      })
      setOutdated(previous => new Map(previous).set(key, latestSnapshot.current))
      syncConflict(card.studentId)
      void refresh()
      return
    } finally {
      if (inFlight.current.delete(key)) setBusy(new Set(inFlight.current))
    }
    // Retire only the answered version, even if the next poll still contains it.
    setResolved(previous => new Set(previous).add(version))
    if (action === 'adopt' && result) {
      const { lift, kg } = card.suggestion
      const saved = result[`${lift}_1rm_kg`] ?? kg
      adopt(card.studentId, lift, saved)
      notify(copy.adopted(name, S.common.liftFamily[lift], trainingKg(saved)))
    } else void refresh()
  }

  /** The coach answered this card some other way: by typing the number. */
  const retire = (card: SuggestionCard) => setResolved(previous => new Set(previous).add(suggestionVersion(card)))

  return { resolved, status, decide, retire }
}
