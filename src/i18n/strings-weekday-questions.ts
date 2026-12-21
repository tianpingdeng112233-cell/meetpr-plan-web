import type { Translations } from './types'

export const zhWeekdayQuestions = {
  title: (n: number) => `有 ${n} 个问题要你回答`,
  done: '问题都回答了',
  pending: '先回答上面的问题',
  openQuote: '「', closeQuote: '」',
  before: '表里的', after: (followUp: boolean) => followUp ? '排到星期几？' : '是星期几？',
  between: '和', both: (weekday: string) => `都写了${weekday}，`, schedule: '排到星期几？',
  trainingDay: (n: number) => `第 ${n} 个训练日`,
  noLabel: (n: number) => `第 ${n} 个训练日是星期几？`,
  location: '在表里的位置', sheet: (name: string) => `${name} 页`,
  copy: '复制位置', copied: (ref: string) => `已复制 ${ref}`, failed: '复制失败',
  separator: '、',
  scope: (weeks: string) => `${weeks} 也这样写，答一次就行`,
  edit: '改',
} as const

export const enWeekdayQuestions = {
  title: (n: number) => n === 1 ? '1 question to answer' : `${n} questions to answer`,
  done: 'All questions answered',
  pending: 'Answer the questions above first',
  openQuote: '“', closeQuote: '”',
  before: 'Which day of the week is ', after: () => ' in the sheet?',
  between: ' and ', both: (weekday: string) => ` both say ${weekday}. Which day should `, schedule: ' fall on?',
  trainingDay: (n: number) => `Training day ${n}`,
  noLabel: (n: number) => `Which day of the week is training day ${n}?`,
  location: 'Location in the sheet', sheet: (name: string) => `${name} sheet`,
  copy: 'Copy location', copied: (ref: string) => `Copied ${ref}`, failed: 'Copy failed',
  separator: ', ',
  scope: (weeks: string) => `Your answer also applies to ${weeks}.`,
  edit: 'Edit',
} satisfies Translations<typeof zhWeekdayQuestions>
