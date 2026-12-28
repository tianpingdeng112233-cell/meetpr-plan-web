import { api } from '../../api/client'

const storageKey = (coach: string) => 'meetpr.whats-new.pending.' + coach

function pending(coach: string): string[] {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(storageKey(coach)) ?? '[]')
    return Array.isArray(keys) ? keys.filter(k => typeof k === 'string' && /^coach_web_[a-z0-9_]{1,40}$/.test(k)) : []
  } catch { return [] }
}

function remember(coach: string, keys: string[]) {
  try {
    if (keys.length) localStorage.setItem(storageKey(coach), JSON.stringify(keys))
    else localStorage.removeItem(storageKey(coach))
  } catch { /* The account write can still succeed without browser storage. */ }
}

export async function markIntros(coach: string, keys: string[]) {
  // Persist before starting the write so an immediate refresh is safe too.
  remember(coach, [...new Set([...pending(coach), ...keys])])
  await Promise.all(keys.map(async key => {
    try {
      await api.put('/me/intros/' + key, undefined, {retryRateLimit:false, keepalive:true})
      remember(coach, pending(coach).filter(k => k !== key))
    } catch { /* Retry next time this coach opens the workspace. */ }
  }))
}

export async function loadIntros(coach: string) {
  try {
    const data = await api.get<{seen:string[]; registered_at?:string}>('/me/intros',{retryRateLimit:false})
    if (!Array.isArray(data.seen) || !data.registered_at) return null
    const missing = pending(coach).filter(key => !data.seen.includes(key))
    remember(coach,missing)
    if (missing.length) await markIntros(coach,missing)
    return {seen:[...data.seen,...missing], registeredAt:data.registered_at}
  } catch { return null }
}
