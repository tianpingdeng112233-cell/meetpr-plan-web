import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react'

/** A grip can be the entire chip or just the row number. */
export function useWarmupSort<T>(items: T[], axis: 'x' | 'y', update: (items: T[]) => void) {
  const source = useRef<number | null>(null)
  const [target, setTarget] = useState<{ at: number; after: boolean } | null>(null)
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= items.length) return
    const result = [...items]
    result.splice(to, 0, ...result.splice(from, 1))
    update(result)
  }
  function end() {
    source.current = null
    setTarget(null)
  }
  function after(e: DragEvent) {
    const rect = e.currentTarget.getBoundingClientRect()
    return axis === 'y' ? e.clientY > rect.top + rect.height / 2 : e.clientX > rect.left + rect.width / 2
  }
  return {
    grip: (at: number) => ({
      draggable: true,
      onKeyDown(e: KeyboardEvent) {
        if (!e.altKey) return
        const delta = e.key === (axis === 'x' ? 'ArrowLeft' : 'ArrowUp') ? -1
          : e.key === (axis === 'x' ? 'ArrowRight' : 'ArrowDown') ? 1 : 0
        if (delta) { e.preventDefault(); e.stopPropagation(); move(at, at + delta) }
      },
      onDragStart(e: DragEvent) {
        e.stopPropagation()
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', '')
        source.current = at
      },
      onDragEnd: end,
    }),
    destination: (at: number) => ({
      'data-insert': target?.at === at ? target.after ? 'after' : 'before' : undefined,
      onDragOver(e: DragEvent) {
        if (source.current == null) return
        e.preventDefault()
        setTarget({ at, after: after(e) })
      },
      onDrop(e: DragEvent) {
        if (source.current == null) return
        e.preventDefault()
        const slot = at + Number(after(e))
        move(source.current, slot - Number(source.current < slot))
        end()
      },
    }),
  }
}
