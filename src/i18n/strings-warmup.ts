import type { Translations } from './types'

export const zhWarmup = {
  plan: '计划', title: '热身', editor: '热身模板', add: '＋ 新建热身模板', untitled: '未命名热身',
  empty: '还没有热身模板', failed: '热身模板加载失败', count: (n: number) => `${n} 项`,
  remove: (name: string) => `删除「${name}」`, automatic: '自动', applies: '自动用于',
  hint: '写计划时，热身按当天的动作自动带上，不用逐天添加。',
  labels: { squat: '深蹲族', bench: '卧推族', deadlift: '硬拉族', all: '通用' },
  lifts: { squat: '深蹲', bench: '卧推', deadlift: '硬拉' },
  every: '每个训练日，自动带上这套热身。', manual: '不自动带上，需要时在训练日里手动添加。',
  match: (names: string[]) => `排了${names.join('、')}或其变式的训练日，自动带上这套热身。`,
  volume: '容量', note: '备注', heading: '小标题', exercise: '动作', unbound: '待选',
  addRow: '＋ 动作', addHeading: '＋ 小标题', create: (name: string) => `新建「${name}」`,
  createFailed: '新建动作失败，请重试', reorder: '拖动调换顺序', preview: '学员看到的', noRows: '还没有动作',
  reminder: '热身也是训练的一部分，热身做到位，', benefit: '正式组才能更好地发上力', complete: '热身完成',
  done: '✓ 已做', skipped: '没做', conflict: '模板已在别处修改，已保留本地内容，请刷新。',
  adjustLimit: '当天热身调整已达 100 项，请先移除一项。',
  limit: '已有 100 套热身模板，请先删除一套。', unsaved: (n: number) => `${n} 行没选动作，未保存`,
  updated: (n: number) => `已更新 ${n} 个还没练的训练日`,
}

export const enWarmup: Translations<typeof zhWarmup> = {
  plan: 'Plan', title: 'Warm-up', editor: 'Warm-up template', add: '＋ New warm-up template', untitled: 'Untitled warm-up',
  empty: 'No warm-up templates yet', failed: 'Could not load warm-up templates', count: n => `${n} ${n === 1 ? 'exercise' : 'exercises'}`,
  remove: name => `Delete “${name}”`, automatic: 'Auto', applies: 'Apply to',
  hint: 'Warm-ups are added automatically based on the exercises you plan for each day.',
  labels: { squat: 'Squat family', bench: 'Bench family', deadlift: 'Deadlift family', all: 'All' },
  lifts: { squat: 'squats', bench: 'bench presses', deadlift: 'deadlifts' },
  every: 'Added automatically to every training day.', manual: 'Add this warm-up manually on the days you need it.',
  match: names => `Added automatically on days with ${names.join(', ')} or their variations.`,
  volume: 'Volume', note: 'Note', heading: 'Heading', exercise: 'Exercise', unbound: 'Select',
  addRow: '＋ Exercise', addHeading: '＋ Heading', create: name => `Create “${name}”`,
  createFailed: 'Could not create exercise. Try again.', reorder: 'Drag to reorder', preview: 'Athlete view', noRows: 'No exercises yet',
  reminder: 'Warming up is part of training.', benefit: 'Warm up well to get more from your working sets.', complete: 'Warm-up complete',
  done: '✓ Done', skipped: 'Skipped', conflict: 'This template changed elsewhere. Your edits are still here. Refresh to see the latest version.',
  adjustLimit: 'This day has 100 warm-up adjustments. Remove one first.',
  limit: 'You have 100 warm-up templates. Delete one first.', unsaved: n => `${n === 1 ? '1 row' : n + ' rows'} without an exercise skipped`,
  updated: n => `Updated ${n} upcoming training ${n === 1 ? 'day' : 'days'}`,
}
