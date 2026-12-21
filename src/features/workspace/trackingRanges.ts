export interface TrackingRange {
  start: string
  end: string
}

export const DAY_MS = 86_400_000

// These are UTC calendar ordinals. The caller supplies the coach's local today.
export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function validDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && utcDate(Date.parse(value)) === value
}

export function normalizeRange(input: TrackingRange, today: string): TrackingRange {
  let start = validDate(input.start) ? input.start : utcDate(Date.parse(today) - 29 * DAY_MS)
  let end = validDate(input.end) ? input.end : today
  if (start > end) [start, end] = [end, start]
  return { start: start > today ? today : start, end: end > today ? today : end }
}

export type TrackingCardId = 'e1rm' | 'volume' | 'rpe' | 'intensity' | 'intensityDist' | 'repsDist' | 'share'

function storageKey(coachId: string, card: TrackingCardId) {
  return `meetpr.tracking.ranges.v1.${coachId}.${card}`
}

export function readRange(coachId: string, card: TrackingCardId): TrackingRange | null {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(coachId, card)) ?? 'null')
    if (saved && validDate(saved.start) && validDate(saved.end)) return saved
  } catch {
    // Storage may be unavailable, or the saved JSON damaged.
  }
  return null
}

export function saveRange(coachId: string, card: TrackingCardId, range: TrackingRange): TrackingRange | null {
  try {
    localStorage.setItem(storageKey(coachId, card), JSON.stringify(range))
    return range
  } catch {
    return null
  }
}
