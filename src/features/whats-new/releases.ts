import type { Intro } from './WhatsNew'
import type { Release } from './selection'

export interface WorkspaceActions {
  tryBlockTemplate: (hasTemplates:boolean) => void
  tryBatchImport: () => void
  tryOneRm: () => void
}

interface Entry extends Release {
  applies: (context:{hasStudents:boolean; hasPlan:boolean; oneRmAuto:boolean; hasTemplates:() => Promise<boolean>; canImport:() => Promise<boolean>}) => boolean | Promise<boolean>
  load: (sources:{hasTemplates:() => Promise<boolean>}) => Promise<
    Omit<Intro,'go'> & {go:(actions:WorkspaceActions) => void}
  >
}

export const releases:Entry[] = [{
  key:'coach_web_training_one_rm',
  released:'2026-12-30T08:00:00+08:00',
  // Step 4 promises automatic updates: wait until the backend has them switched on.
  applies: context => context.hasStudents && context.oneRmAuto,
  async load() {
    const content = await import('./content')
    return {key:this.key,...content.trainingOneRm(),go:actions => actions.tryOneRm()}
  },
}, {
  key:'coach_web_batch_import',
  released:'2026-12-30T00:25:00+08:00',
  applies: context => context.canImport(),
  async load() {
    const content = await import('./content')
    return {key:this.key,...content.batchImport(),go:actions => actions.tryBatchImport()}
  },
}, {
  key:'coach_web_block_template',
  released:'2026-12-28T20:30:00+08:00',
  applies: context => context.hasStudents && (context.hasPlan || context.hasTemplates()),
  async load(sources) {
    const [hasTemplates,content] = await Promise.all([sources.hasTemplates(),import('./content')])
    return {key:this.key,...content.blockTemplate(hasTemplates),go:actions => actions.tryBlockTemplate(hasTemplates)}
  },
}]
