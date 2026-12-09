import { memo } from 'react'
import type { StudentVideo } from '../../../api/types'
import { useVip } from '../../vip/context'
import { S } from '../../../i18n/strings'
import { firstGroupVideo, type VideoGroup } from '../feedbackModel'

export function LockIcon() {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="7" width="10" height="7.5" rx="2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>
}

export function VideoMarker({ group, onOpen }: { group?: VideoGroup; onOpen: (videoId: string) => void }) {
  return group?.total ? <VideoBadge first={firstGroupVideo(group)} total={group.total} pending={group.pending} onOpen={onOpen} /> : null
}

export const VideoBadge = memo(function VideoBadge({ first, total, pending, onOpen }: {
  first: StudentVideo | undefined; total: number; pending: number; onOpen: (videoId: string) => void
}) {
  const { enforced } = useVip()
  const locked = enforced && first?.video_locked
  const hint = locked ? 'VIP · 视频已锁定' : S.block.videoHint(total, pending)
  return <button type="button" data-video-marker="" className={`block-video-marker ${pending ? 'pending' : 'viewed'}`} aria-label={hint} title={hint} data-hint={hint}
    onMouseDown={event => { event.preventDefault(); event.stopPropagation() }}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
    onClick={event => { event.stopPropagation(); if (first) onOpen(first.id) }}>
    <span aria-hidden="true">{locked ? <LockIcon/> : '▶'}</span>{!locked && pending > 0 && <span>{pending}</span>}
  </button>
})
