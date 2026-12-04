export const vipGateEvent = 'meetpr:vip-required'
export interface VipGate {
  action: 'video' | 'import' | 'capacity' | 'plan' | 'accept'
  status?: string
  requestId?: string
  student?: string
  limit?: number
}
export function showVipGate(detail: VipGate) {
  window.dispatchEvent(new CustomEvent(vipGateEvent, { detail }))
}
export function routeVipGate(path: string, details: Record<string, unknown>, student?: string) {
  const requestId = path.match(/^\/coach\/bind-requests\/([^/]+)\/accept$/)?.[1]
  const action =
    details.reason === 'expired'
      ? requestId
        ? 'accept'
        : 'plan'
      : details.reason === 'student_limit'
        ? 'capacity'
        : details.reason === 'video_requires_vip'
          ? 'video'
          : details.reason === 'trial_import_limit'
            ? 'import'
            : null
  if (action)
    showVipGate({
      action,
      requestId,
      student,
      status: String(details.status),
      limit: typeof details.limit === 'number' ? details.limit : undefined,
    })
}
