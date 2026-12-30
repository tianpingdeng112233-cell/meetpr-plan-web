import { useEffect, useRef, useState } from 'react'
import { batchStatus } from '../../api/batchImports'
import { planTemplates } from '../../api/planTemplates'
import { loadIntros, markIntros } from '../whats-new/intros'
import { releases, type WorkspaceActions } from '../whats-new/releases'
import { pickIntros } from '../whats-new/selection'

interface Startup {
  coach:string
  booting:boolean
  waiting:boolean
  blocked:boolean
  hasStudents:boolean
  hasPlan:boolean
  /** Undefined until the alerts that carry it have loaded. */
  oneRmAuto?:boolean
}

interface Presentation {
  Dialog:typeof import('../whats-new/WhatsNew').WhatsNew
  items:Awaited<ReturnType<typeof releases[number]['load']>>[]
  mark:string[]
}

const otherDialog = () => document.querySelector('dialog[open]:not(.whats-new), [role="dialog"]')
export function useWorkspaceIntros({coach,booting,waiting,blocked,hasStudents,hasPlan,oneRmAuto}: Startup) {
  const templates = useRef<Promise<boolean>>()
  const imports = useRef<Promise<boolean>>()
  const skipped = useRef(false)
  const [presentation,setPresentation] = useState<Presentation>()
  const [account,setAccount] = useState<Awaited<ReturnType<typeof loadIntros>>>()
  useEffect(() => {
    if (booting) return
    // Even when another modal wins, retry pending acknowledgements once per open.
    let live = true
    void loadIntros(coach).then(data => { if (live) setAccount(data) })
    return () => { live = false }
  },[booting,coach])

  useEffect(() => {
    if (booting || skipped.current) return
    // A slow optional read must never interrupt work already in progress.
    const events = ['pointerdown','keydown','input','click','wheel']
    const skip = () => { skipped.current = true; cleanup() }
    const cleanup = () => { for (const event of events) document.removeEventListener(event,skip,true) }
    for (const event of events) document.addEventListener(event,skip,true)
    return cleanup
  },[booting,presentation])

  useEffect(() => {
    if (booting) return
    if (blocked || otherDialog()) {
      skipped.current = true
      setPresentation(undefined)
      return
    }
    if (waiting || !account || skipped.current) return
    let live = true
    const sources = {
      hasTemplates:() => templates.current ??= planTemplates.list().then(rows => rows.length > 0),
      canImport:() => imports.current ??= batchStatus().then(status => status.enabled,() => false),
    }
    const prepare = async () => {
      const now = new Date().toISOString()
      const select = (applies: (entry:typeof releases[number]) => boolean) =>
        pickIntros(releases,account.seen,account.registeredAt,applies,now)
      const eligible = select(() => true).mark
      const applicable = await Promise.all(releases.filter(entry => eligible.includes(entry.key)).map(async entry =>
        await entry.applies({hasStudents,hasPlan,oneRmAuto:oneRmAuto === true,...sources}) ? entry : null))
      const {show,mark} = select(entry => applicable.includes(entry))
      // Another student's plans can arrive later in the serial roster load.
      if (!live || skipped.current || !show.length) return
      const [items,{WhatsNew}] = await Promise.all([Promise.all(show.map(entry => entry.load(sources))),import('../whats-new/WhatsNew')])
      if (!live || skipped.current) return
      skipped.current = true
      if (!otherDialog()) setPresentation({Dialog:WhatsNew,items,mark})
    }
    void prepare().catch(() => { if (live) skipped.current = true })
    return () => { live = false }
  },[booting,waiting,blocked,account,hasStudents,hasPlan,oneRmAuto])

  return (actions:WorkspaceActions) => {
    if (!presentation) return null
    const {Dialog,items,mark} = presentation
    return <Dialog items={items.map(item => ({...item,go:() => item.go(actions)}))} onClose={() => {
      setPresentation(undefined)
      void markIntros(coach,mark)
    }}/>
  }
}
