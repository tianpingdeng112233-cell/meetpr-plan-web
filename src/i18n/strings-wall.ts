import { resolveLocale } from './locale'
const phrases = {
  term: ['服务期', '服務期', 'Coaching term'],
  editTerm: ['修改服务期', '修改服務期', 'Edit coaching term'],
  plus: ['新增', '新增', 'Added'],
  minus: ['解绑', '解綁', 'Ended'],
  attention: ['需要处理', '需要處理', 'Needs attention'],
  normal: ['在训', '在訓', 'Active'],
  ended: ['已结束', '已結束', 'Ended'],
  scale: ['在训 · 近 6 个月', '在訓 · 近 6 個月', 'Active · Last 6 months'],
  people: ['人', '人', 'people'],
  meets: ['比赛 · 未来 4 个月', '比賽 · 未來 4 個月', 'Meets · Next 4 months'],
  noMeets: ['未来 4 个月没有比赛', '未來 4 個月沒有比賽', 'No meets in the next 4 months'],
  added: ['本月新增', '本月新增', 'Added this month'],
  lost: ['本月解绑', '本月解綁', 'Ended this month'],
  within: ['30 天内到期', '30 天內到期', 'Expires within 30 days'],
  invite: ['邀请学员', '邀請學員', 'Invite student'],
  step: ['申请出现在总览，你点「接受」', '申請出現在總覽，你點「接受」', 'Accept the request in Overview'],
  find: ['找学员', '找學員', 'Find student'],
  noMatch: ['没有这个学员', '沒有這個學員', 'No matching student'],
  only: ['只看：', '只看：', 'Showing: '],
  blank: ['没有进行中的计划', '沒有進行中的計畫', 'No active plan'],
  week: ['第 {0} 周 · 共 {1} 周', '第 {0} 週 · 共 {1} 週', 'Week {0} of {1}'],
  fresh: ['还没排计划', '還沒排計畫', 'No plan yet'],
  gap: ['计划还剩 {0} 天', '計畫還剩 {0} 天', 'Plan ends in {0} days'],
  today: ['计划今天结束', '計畫今天結束', 'Plan ends today'],
  past: ['计划已结束 {0} 天', '計畫已結束 {0} 天', 'Plan ended {0} days ago'],
  next: ['去排下周', '去排下週', 'Plan next week'],
  create: ['去排计划', '去排計畫', 'Create plan'],
  missing: ['未设服务期', '未設服務期', 'No service term'],
  extend: ['延长服务期', '延長服務期', 'Extend service'],
  until: ['服务至 {0}', '服務至 {0}', 'Service until {0}'],
  joined: ['刚加入', '剛加入', 'Just joined'],
  noWeek: ['本周没有训练', '本週沒有訓練', 'No training this week'],
  days: ['天', '天', 'days'],
  meet: ['比赛', '比賽', 'Meet'],
  meetDays: ['比赛 {0} 天', '比賽 {0} 天', 'Meet in {0} days'],
  meetWeeks: ['比赛 {0} 周', '比賽 {0} 週', 'Meet in {0} weeks'],
  done: ['已完成', '已完成', 'Completed'],
  due: ['今天待练', '今天待練', 'Due today'],
  miss: ['没练', '沒練', 'Missed'],
  plan: ['未到', '未到', 'Upcoming'],
  rest: ['休息', '休息', 'Rest'],
  session: ['第 {0} 周第 {1} 练', '第 {0} 週第 {1} 練', 'Week {0}, session {1}'],
  open: ['在计划工作台里打开', '在課表工作台裡開啟', 'Open in plan workspace'],
  request: ['新申请', '新申請', 'New request'],
  submitted: ['提交了邀请码', '提交了邀請碼', 'submitted an invite code'],
  current: ['（本月）', '（本月）', ' (this month)'],
  group: ['{0} 等 {1} 人', '{0} 等 {1} 人', '{0} and others ({1})'],
  unbound: ['已解绑 · {0}', '已解綁 · {0}', 'Unbound · {0}'],
  more: ['更多', '更多', 'More'],
  sets: ['组', '組', 'sets'],
} as const
export function w(key: keyof typeof phrases, ...values: (string | number)[]) {
  const locale = resolveLocale()
  return phrases[key][locale === 'en' ? 2 : locale === 'zh-Hant' ? 1 : 0].replace(/\{(\d+)\}/g, (_, i) =>
    String(values[Number(i)]),
  )
}
export function wallDate(date: string, year = false) {
  return new Intl.DateTimeFormat(resolveLocale() === 'en' ? 'en-US' : 'zh-CN', {
    month: 'short',
    day: 'numeric',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(date.slice(0, 10)))
}
export function weekday(date: string, narrow = false) {
  return new Intl.DateTimeFormat(resolveLocale() === 'en' ? 'en-US' : 'zh-CN', {
    weekday: narrow ? 'narrow' : 'short',
    timeZone: 'UTC',
  }).format(new Date(date))
}
export function monthLabel(month: string) {
  return new Intl.DateTimeFormat(resolveLocale() === 'en' ? 'en-US' : 'zh-CN', {
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(month + '-01'))
}
