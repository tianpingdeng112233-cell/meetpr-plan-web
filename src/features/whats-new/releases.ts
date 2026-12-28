import type { Intro } from './WhatsNew'
import type { Release } from './selection'

export interface WorkspaceActions {
  tryBlockTemplate: (hasTemplates:boolean) => void
}

interface Entry extends Release {
  applies: (context:{hasStudents:boolean; hasPlan:boolean; hasTemplates:() => Promise<boolean>}) => boolean | Promise<boolean>
  load: (sources:{hasTemplates:() => Promise<boolean>}) => Promise<
    Omit<Intro,'go'> & {go?:(actions:WorkspaceActions) => void}
  >
}

export const releases:Entry[] = [{
  key:'coach_web_block_template',
  released:'2026-12-28T00:00:00+08:00',
  applies: context => context.hasStudents && (context.hasPlan || context.hasTemplates()),
  async load(sources) {
    const [hasTemplates,content] = await Promise.all([sources.hasTemplates(),import('./content')])
    return {key:this.key,...content.blockTemplate(hasTemplates),go:actions => actions.tryBlockTemplate(hasTemplates)}
  },
}, {
  key:'coach_web_single_lift_meet',
  released:'2026-12-28T00:00:00+08:00',
  applies: context => context.hasStudents,
  async load() {
    const content = await import('./content')
    // Nothing to try until an athlete has logged one.
    return {key:this.key,...content.singleLift()}
  },
}]
