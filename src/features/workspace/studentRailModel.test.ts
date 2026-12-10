import { afterEach, expect, it } from 'vitest'
import type { CoachBindRequest, CoachStudent } from '../../api/types'
import { buildStudentRail, previouslyEnded, railTime, railInitial } from './studentRailModel'
import { setLocale } from '../../i18n/strings'

afterEach(() => setLocale('zh'))

it('marks returning students with the previous unbind date and leaves legacy/new requests unmarked', () => {
  const request: CoachBindRequest = {
    id: 'request', student_id: 'student', display_name: '王明',
    submitted_at: '2026-11-02T12:00:00Z', expired_at: '2026-11-09T12:00:00Z',
    onboarding: { completed: true, upload_count: 0, deadlift_style: null },
  }
  expect(previouslyEnded({ ...request, previously_ended_at: new Date(2026, 0, 5, 23, 30).toISOString() })).toBe('01/05')
  expect(previouslyEnded(request)).toBeNull()
  expect(previouslyEnded({ ...request, previously_ended_at: null })).toBeNull()
})

function student(id: string, fields: Partial<CoachStudent> = {}): CoachStudent {
  return { id, display_name: id, status: 'active', evaluation: null, ...fields }
}

it('orders completed students by the server-provided earliest completion, then scheduled, then rest', () => {
  const roster = Object.freeze([
    student('rest', { today: { state: 'rest', completed_at: null } }),
    student('late', { today: { state: 'completed', completed_at: '2026-11-02T07:30:00Z' } }),
    student('scheduled', { today: { state: 'scheduled', completed_at: null } }),
    // The backend already chose the earliest completion of multiple training days.
    student('early', { today: { state: 'completed', completed_at: '2026-11-02T14:00:00+08:00' } }),
  ])
  expect(buildStudentRail(roster, '').active.map(row => row.student.id)).toEqual(['early', 'late', 'scheduled', 'rest'])
  expect(roster.map(row => row.id)).toEqual(['rest', 'late', 'scheduled', 'early'])
})

it.each(['小陈', '王强', 'xiaochen', 'xc', 'wangqiang', 'wq', '  XIAOCHEN  '])('searches alias and real name literally or by pinyin (%s)', query => {
  const roster = [student('other', { display_name: '李明' }), student('match', { display_name: '王强', alias: '小陈' })]
  expect(buildStudentRail(roster, query).active.map(row => row.student.id)).toEqual(['match'])
})

it('returns empty groups when no name matches', () => {
  expect(buildStudentRail([student('王强')], 'not-a-student')).toEqual({ active: [], ended: [] })
})

it('keeps ended students in a separate group and returns search hits regardless of UI collapse state', () => {
  const endedAt = '2026-10-31T12:00:00Z'
  const roster = [
    student('ended', { display_name: '李明', alias: '小李', bond_status: 'ended', ended_at: endedAt, today: null }),
    student('active', { display_name: '李强', bond_status: 'active' }),
    student('legacy', { display_name: '张明' }),
  ]
  const all = buildStudentRail(roster, '')
  expect(all.active.map(row => row.student.id)).toEqual(['active', 'legacy'])
  expect(all.ended.map(row => [row.student.id, row.endedAt])).toEqual([['ended', endedAt]])
  // Collapse belongs to the UI; the model always returns matching ended rows.
  const searched = buildStudentRail(roster, 'xl')
  expect(searched.active).toEqual([])
  expect(searched.ended.map(row => row.student.id)).toEqual(['ended'])
  expect(buildStudentRail(roster, 'not-a-student')).toEqual({ active: [], ended: [] })
})

it('sorts scheduled and rest groups by display-name pinyin, including legacy students without today', () => {
  const roster = [
    student('scheduled-zhou', { display_name: '周明', today: { state: 'scheduled', completed_at: null } }),
    student('rest-wang', { display_name: '王明', today: { state: 'rest', completed_at: null } }),
    student('legacy-zhang', { display_name: '张明' }),
    student('scheduled-chen', { display_name: '王强', alias: '陈强', today: { state: 'scheduled', completed_at: null } }),
    student('null-li', { display_name: '李明', today: null }),
  ]
  const { active } = buildStudentRail(roster, '')
  expect(active.map(row => row.student.id)).toEqual(['scheduled-chen', 'scheduled-zhou', 'null-li', 'rest-wang', 'legacy-zhang'])
  expect(active.map(row => row.displayName)).toEqual(['陈强', '周明', '李明', '王明', '张明'])
})

it('shows the newest message or upload, and orders unread students by their newest unread activity within the group', () => {
  const roster = ['quiet', 'both', 'chat', 'coach', 'image', 'clip'].map(id => student(id))
  const at = (hour: number) => new Date(2026, 11, 10, hour).toISOString()
  const conversation = (id: string, hour: number, unread_count: number, kind = 'text', sender_id = id) => ({
    id, other_party: { id, display_name: id }, unread_count, my_last_read: null, other_last_read: null,
    last_message_at: at(hour), last_message: { id, seq: 1, sender_id, kind, preview: '内容', created_at: at(hour) },
  })
  const rows = buildStudentRail(roster, '', {
    coachId: 'teacher', conversations: [conversation('both', 8, 2), conversation('chat', 10, 1),
      conversation('coach', 11, 0, 'text', 'teacher'), conversation('image', 9, 0, 'image'), conversation('clip', 9, 0, 'video')],
    videosByStudent: { both: [{ created_at: at(14), viewed_at: at(15) }, { created_at: at(9), viewed_at: null }],
      coach: [{ created_at: at(7), viewed_at: at(8) }] },
  }).active
  expect(rows.map(row => row.student.id)).toEqual(['chat', 'both', 'clip', 'coach', 'image', 'quiet'])
  expect(rows.map(row => row.preview)).toEqual(['内容', '[视频]', '[视频]', '我：内容', '[图片]', ''])
  expect(rows[1]).toMatchObject({ unreadCount: 2, pendingVideoCount: 1, lastAt: at(14) })
})

it('formats local calendar dates and the first character of a display name', () => {
  const today = new Date(2026, 11, 10)
  expect([new Date(2026, 11, 10, 7, 4), new Date(2026, 11, 9), new Date(2026, 1, 3), new Date(2025, 11, 1)]
    .map(date => railTime(date.toISOString(), today))).toEqual(['07:04', '昨天', '2/3', '2025/12/1'])
  expect(railInitial('kevin')).toBe('K')
  expect(railInitial('小林')).toBe('小')
})

it.each([
  ['zh', '我：[视频]', '我：[图片]', '昨天'],
  ['zh-Hant', '我：[影片]', '我：[圖片]', '昨天'],
  ['en', 'Me: [Video]', 'Me: [Image]', 'Yesterday'],
] as const)('uses the %s labels for media previews and yesterday', (locale, clip, image, yesterday) => {
  setLocale(locale)
  const created_at = new Date(2026, 11, 9, 23).toISOString()
  const conversations = ['video', 'image'].map(kind => ({
    id: kind, other_party: { id: kind, display_name: kind }, unread_count: 0,
    last_message_at: created_at, my_last_read: null, other_last_read: null,
    last_message: { id: kind, seq: 1, kind, sender_id: 'coach', preview: '', created_at },
  }))
  const { active } = buildStudentRail([student('image'), student('video')], '', { coachId: 'coach', conversations })
  expect(active.map(row => row.preview)).toEqual([image, clip])
  expect(railTime(created_at, new Date(2026, 11, 10))).toBe(yesterday)
})
