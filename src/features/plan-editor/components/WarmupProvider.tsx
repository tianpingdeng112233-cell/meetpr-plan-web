import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { WarmupEditor, type CloseWarmup } from './WarmupEditor'
import { newRowKey } from '../references'
import { S } from '../../../i18n/strings'
import { warmupTemplates } from '../../../api/warmups'
import type { WarmupTemplate } from '../../../api/types'
import type { PickerProps } from './WarmupExercise'
import type { ExerciseIndex } from '../exerciseIndex'
import './warmups.css'

interface Notice { text: string; undo?: () => void }
interface Library {
  edit: (target: HTMLElement, template: WarmupTemplate | null) => void
  editing?: string
  close: () => Promise<boolean>
  remove: (template: WarmupTemplate) => void
  items: WarmupTemplate[] | null
  retry: () => void
}
interface DayLibrary {
  items: WarmupTemplate[]
  byId: Map<string, WarmupTemplate>
  index?: ExerciseIndex | null
}
const Days = createContext<DayLibrary | null>(null)
export const useWarmupDays = () => useContext(Days)
const Context = createContext<Library | null>(null)
export const useWarmups = () => useContext(Context)

/** Shared by both cycles. Loading and the pre-098 404 expose no controls. */
export function WarmupProvider({ children, enabled, index, close, onOpen, create }: {
  create?: PickerProps['create']
  close: CloseWarmup; onOpen: () => void
  children: ReactNode; enabled: boolean; index?: ExerciseIndex | null
}) {
  const [created] = useState<PickerProps['created']>(() => new Map())
  const [items, setItems] = useState<WarmupTemplate[] | null>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let live = true
    async function load() {
      try {
        const list = await warmupTemplates.list()
        if (live) setItems(Array.isArray(list) ? list : null)
      } catch (error) {
        if (live) setItems((error as {status?: number})?.status === 404 ? undefined : null)
      }
    }
    void load()
    return () => { live = false }
  }, [attempt, enabled])
  const days = useMemo(() => items ? { items, index, byId: new Map(items.map(t => [t.id, t])) } : null, [items, index])
  const [editor, setEditor] = useState<{ session: string; id?: string; template: WarmupTemplate | null; rail: HTMLElement }>()
  const closeEditor = async () => close.current ? close.current() : true
  async function edit(target: HTMLElement, template: WarmupTemplate | null) {
    const rail = target.closest('aside')
    if (!rail || busy.current || !await closeEditor()) return
    if (template && template.id === editor?.id) return
    onOpen()
    setEditor({ session: newRowKey(), id: template?.id, template, rail })
  }
  const [notice, setNotice] = useState<Notice>()
  const busy = useRef(false)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), notice.undo ? 6000 : 3000)
    return () => clearTimeout(timer)
  }, [notice])
  function upsert(item: WarmupTemplate) {
    setItems(list => [...(list ?? []).filter(t => t.id !== item.id), item].sort((a,b) =>
      a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)))
  }
  async function remove(template: WarmupTemplate) {
    if (busy.current || (editor?.id === template.id && !await closeEditor())) return
    const undo = async () => {
      if (busy.current) return
      busy.current = true
      setNotice(undefined)
      try { upsert(await warmupTemplates.restore(template.id)) }
      catch { setNotice({ text: S.block.templateFailed, undo }) }
      finally { busy.current = false }
    }
    busy.current = true
    try {
      await warmupTemplates.remove(template.id)
      setItems(list => list?.filter(t => t.id !== template.id))
      setNotice({ text: S.block.templateDeleted(template.name), undo })
    } catch { setNotice({ text: S.block.templateFailed }) }
    finally { busy.current = false }
  }
  if (!enabled) return <>{children}</>
  return <Context.Provider value={items === undefined ? null : { items, remove, edit, editing:editor?.id, close:closeEditor, retry: () => retry(n => n + 1) }}>
    <Days.Provider value={days}>{children}</Days.Provider>
    {editor && <WarmupEditor key={editor.session} template={editor.template} rail={editor.rail} picker={{index,create,created}} close={close}
      onSaved={item => {
        upsert(item)
        if (!editor.id) setEditor(current => current?.session === editor.session ? { ...current, id: item.id } : current)
      }}
      onDone={text => { setEditor(undefined); if (text) setNotice({ text }) }} />}
    {notice && <div className="template-toast warmup-notice" role="status">{notice.text}
      {notice.undo && <button onClick={notice.undo}>{S.block.templateUndo}</button>}</div>}
  </Context.Provider>
}

export function WarmupShelf({ library }: { library: Library }) {
  const { items } = library
  return <div className="template-shelf warmup-shelf">
    <p>{S.warmup.hint}</p>
    {!items ? <p role="alert">{S.warmup.failed} <button onClick={library.retry}>{S.common.retry}</button></p> : <>
      {!items.length && <p>{S.warmup.empty}</p>}
      {items.map(item => <article key={item.id} className="warmup-card" data-open={library.editing === item.id || undefined}>
        <button title={item.name} onClick={e => library.edit(e.currentTarget,item)}>
          <header><strong>{item.name}</strong><small>{S.warmup.count(item.content.items.filter(row => row.kind === 'exercise').length)}</small></header>
          {item.families.map(f => <span key={f}>{S.warmup.labels[f]}</span>)}
        </button>
        <button className="warmup-delete" aria-label={S.warmup.remove(item.name)} onClick={() => library.remove(item)}>×</button>
      </article>)}
      {items.length >= 100 && <p role="status">{S.warmup.limit}</p>}
      <button className="warmup-new" disabled={items.length >= 100} onClick={e => library.edit(e.currentTarget,null)}>{S.warmup.add}</button>
    </>}
  </div>
}
