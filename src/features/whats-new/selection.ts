export interface Release { key: string; released: string }

export function pickIntros<T extends Release>(items: readonly T[], seen: string[], registeredAt: string | undefined,
  applicable: (item: T) => boolean, now: string) {
  // Old servers return seen without a registration time. Never guess eligibility.
  const joined = Date.parse(registeredAt ?? '')
  const current = Date.parse(now)
  const eligible = items.filter(item => {
    const launch = Date.parse(item.released)
    return launch <= current && joined < launch && !seen.includes(item.key) && applicable(item)
  }).sort((a,b) => Date.parse(b.released) - Date.parse(a.released))
  return { show:eligible.slice(0,3), mark:eligible.map(item => item.key) }
}
