import { useVip } from '../../vip/context'
import { S } from '../../../i18n/strings'
import { firstGroupVideo, type VideoGroup } from '../feedbackModel'

export function LockIcon() {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="7" width="10" height="7.5" rx="2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>
}

export function VideoMarker({ group, onOpen }: { group?: VideoGroup; onOpen: (videoId: string) => void }) {
  const { enforced } = useVip()
  if (!group?.total) return null
  const locked = enforced && firstGroupVideo(group)?.video_locked
  const hint = locked ? 'VIP · 视频已锁定' : S.block.videoHint(group.total, group.pending)
  return <button type="button" data-video-marker="" className={`block-video-marker ${group.pending ? 'pending' : 'viewed'}`} aria-label={hint} title={hint} data-hint={hint}
    onMouseDown={event => { event.preventDefault(); event.stopPropagation() }}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
    onClick={event => { event.stopPropagation(); const video = firstGroupVideo(group); if (video) onOpen(video.id) }}>
    <span aria-hidden="true">{locked ? <LockIcon/> : '▶'}</span>{!locked && group.pending > 0 && <span>{group.pending}</span>}
  </button>
}
