import { S } from '../../i18n/strings'
import type { ChatConversation, CoachBindRequest, CoachStudent, StudentVideo } from '../../api/types'
import charPinyinData from '../../data/char-pinyin.json'
import { matchesPinyin } from '../plan-editor/pinyin'

const charPinyin = charPinyinData as Record<string, string[]>

function nameSortKey(name: string): string {
  return [...name].map(char => charPinyin[char]?.[0] ?? char.toLowerCase()).join('')
}

type RailVideo = Pick<StudentVideo, 'created_at' | 'viewed_at'>
export interface RailActivity {
  coachId?: string
  conversations?: readonly ChatConversation[] | null
  videosByStudent?: Readonly<Record<string, readonly RailVideo[] | null | undefined>>
}

export function pendingVideos(student: CoachStudent, videos?: readonly RailVideo[] | null): number {
  return videos?.filter(video => video.viewed_at == null).length ?? student.pending_video_count ?? 0
}

function studentActivity(student: CoachStudent, conversation: ChatConversation | undefined, activity: RailActivity) {
  const videos = activity.videosByStudent?.[student.id]
  const message = conversation?.last_message
  const unreadCount = conversation?.unread_count ?? 0
  const pendingVideoCount = pendingVideos(student, videos)
  let lastAt = message?.created_at ?? null
  let preview = message?.preview ?? ''
  if (message) {
    if (message.kind === 'image') preview = S.chat.imagePreview
    if (message.kind === 'video') preview = S.workspace.studentRail.videoPreview
    if (message.sender_id === activity.coachId) preview = S.workspace.studentRail.myPreview(preview)
  }
  let unreadAt = unreadCount && message && message.sender_id !== activity.coachId ? Date.parse(message.created_at) : 0
  for (const video of videos ?? []) {
    const at = Date.parse(video.created_at)
    if (video.viewed_at == null) unreadAt = Math.max(unreadAt, at)
    if (lastAt == null || at > Date.parse(lastAt)) {
      lastAt = video.created_at
      preview = S.workspace.studentRail.videoPreview
    }
  }
  return { preview, lastAt, unreadCount, pendingVideoCount, unreadAt, unread: unreadCount > 0 || pendingVideoCount > 0 }
}

export function buildStudentRail(students: readonly CoachStudent[], query: string, activity: RailActivity = {}) {
  const search = query.trim().toLowerCase()
  const byStudent = new Map(activity.conversations?.map(item => [item.other_party.id, item]))
  const rank = { completed: 0, scheduled: 1, rest: 2 }
  const rows = students.filter(student => [student.alias, student.display_name].some(name =>
    name != null && (name.toLowerCase().includes(search) || matchesPinyin(name, search)),
  )).map(student => ({
    student,
    displayName: student.alias ?? student.display_name,
    group: student.today?.state ?? 'rest',
    endedAt: student.ended_at ?? null,
    ...studentActivity(student, byStudent.get(student.id), activity),
  }))
  const active = rows.filter(row => row.student.bond_status !== 'ended').sort((a, b) => {
    const priority = rank[a.group] - rank[b.group] || Number(b.unread) - Number(a.unread) || b.unreadAt - a.unreadAt
    if (priority) return priority
    if (a.group === 'completed') {
      return Date.parse(a.student.today!.completed_at!) - Date.parse(b.student.today!.completed_at!)
    }
    return nameSortKey(a.displayName).localeCompare(nameSortKey(b.displayName), 'en')
  })
  return { active, ended: rows.filter(row => row.student.bond_status === 'ended') }
}

export type StudentRailRow = ReturnType<typeof buildStudentRail>['active'][number]

/** Browser-local month/day for the returning-student label; old responses have no marker. */
export function previouslyEnded(request: Pick<CoachBindRequest, 'previously_ended_at'>): string | null {
  if (!request.previously_ended_at) return null
  const date = new Date(request.previously_ended_at)
  if (Number.isNaN(date.getTime())) return null
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`
}

export function railInitial(name: string): string {
  return [...name.trim()][0]?.toUpperCase() ?? ''
}

export function railTime(at: string | null, today: Date): string {
  if (!at) return ''
  const date = new Date(at)
  if (!Number.isFinite(date.getTime())) return ''
  if (date.toDateString() === today.toDateString()) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return S.workspace.yesterday
  const monthDay = `${date.getMonth() + 1}/${date.getDate()}`
  return date.getFullYear() === today.getFullYear() ? monthDay : `${date.getFullYear()}/${monthDay}`
}
