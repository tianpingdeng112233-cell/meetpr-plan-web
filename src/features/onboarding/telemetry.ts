import { trackPublic } from '../../analytics/coach'

export function trackOnboarding(name: Parameters<typeof trackPublic>[0], props: Record<string, string | boolean> = {}) {
  trackPublic(name, props)
}
