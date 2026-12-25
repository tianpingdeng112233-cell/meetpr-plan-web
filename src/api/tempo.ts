import { api } from './client'
import type { TempoHistoryItem } from './types'

export async function getTempoPhases(): Promise<TempoHistoryItem[]> {
  try {
    const result = await api.get<{ items: TempoHistoryItem[] }>('/coach/tempo-phases', {retryRateLimit:false})
    return result.items ?? []
  } catch {
    // Pre-097 servers and offline editing still have local rows and presets.
    return []
  }
}
