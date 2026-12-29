import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { utils } from 'xlsx'
import type { ImportBlock, SheetAxis, SourceCell } from '../../../api/planImports'
import { S } from '../../../i18n/strings'
import { copyText } from '../../onboarding/install'
import type { SheetCell } from './sheets'

function CopyLocation({ location }: { location: string }) {
  const t = S.weekdayQuestions
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 1600)
    return () => clearTimeout(timer)
  }, [message])
  async function copy() {
    try { await copyText(location); setMessage(t.copied(location)) }
    catch { setMessage(t.failed) }
  }
  return <button type="button" aria-live="polite" onClick={copy}>{message || t.copy}</button>
}

export function address([row, col]: SourceCell) {
  return utils.encode_col(col - 1) + row
}

export function SheetSource({ index, hits, labels = [], cells, block, hideLocation, tabs, pick, target }: {
  index: number
  hits: SourceCell[]
  labels?: SourceCell[]
  cells: SheetCell[]
  block?: ImportBlock
  hideLocation?: boolean
  tabs?: React.ReactNode
  target?: SourceCell
  pick?: { axis: SheetAxis; selected: number[]; range: boolean; toggle: (axis: SheetAxis, n: number) => void }
}) {
  const sheet = block?.weeks.find(w => w.index === index)?.region.sheet ?? block?.sheets[0]
  const first = hits[0] ?? target
  const hit = first && address(first)
  const marked = new Set(hits.map(address))
  const box = useRef<HTMLDivElement>(null)
  const activeCell = useRef<HTMLTableCellElement>(null)
  const { rows, cols, values, headings } = useMemo(() => {
    const content = cells.filter(c => c[2].trim())
    return {
      rows: [...new Set(content.map(c => c[0]))].sort((a,b) => a-b),
      cols: [...new Set(content.map(c => c[1]))].sort((a,b) => a-b),
      values: new Map(content.map(([r, c, text]) => [address([r, c]), text])),
      headings: new Set(content.filter(([, , text]) => /^(组数|組數|sets)$/i.test(text.trim())).map(c => c[0])),
    }
  }, [cells])
  const days = new Set(labels.map(address))
  // A sparse selection can have far more intersections than source cells.
  // Keep the full scroll range but mount just the viewport plus overscan.
  const large = rows.length * cols.length > 1600
  const [offset, setOffset] = useState({ row: 0, col: 0 })
  const fromRow = large ? Math.max(0, offset.row - 8) : 0
  const fromCol = large ? Math.max(0, offset.col - 5) : 0
  const visibleRows = large ? rows.slice(fromRow, fromRow + 26) : rows
  const visibleCols = large ? cols.slice(fromCol, fromCol + 20) : cols
  const left = fromCol * 132
  const right = (cols.length - fromCol - visibleCols.length) * 132
  const top = fromRow * 32
  const bottom = (rows.length - fromRow - visibleRows.length) * 32
  function updateWindow(node: HTMLDivElement) {
    const row = Math.floor(node.scrollTop/32), col = Math.floor(node.scrollLeft/132)
    setOffset(prev => prev.row === row && prev.col === col ? prev : {row,col})
  }
  useLayoutEffect(() => {
    const container = box.current
    if (large && container) {
      container.scrollTop = first ? Math.max(0, rows.indexOf(first[0])-2)*32 : 0
      container.scrollLeft = first ? Math.max(0, cols.indexOf(first[1])-1)*132 : 0
      updateWindow(container)
      return
    }
    const cell = activeCell.current
    if (!container || !cell) return
    // Leave room for both sticky headers. Only move this sheet, never the dialog.
    const viewport = container.getBoundingClientRect()
    const rect = cell.getBoundingClientRect()
    const question = container.closest('.import-question')
    container.scrollTop += rect.top - viewport.top - (question ? 88 : 30)
    if (!question) container.scrollLeft += rect.left - viewport.left - 35
    else if (rect.left < viewport.left + 35) container.scrollLeft += rect.left - viewport.left - 35
    else if (rect.right > viewport.right) container.scrollLeft += rect.right - viewport.right + 16
  }, [hit, index, large])

  const t = S.weekdayQuestions
  function selected(axis: SheetAxis, n: number) {
    if (!pick || axis !== pick.axis) return false
    const [start, end = start] = pick.selected
    return pick.range ? n >= start && n <= end : pick.selected.includes(n)
  }
  function header(axis: SheetAxis, n: number) {
    const label = axis === 'col' ? utils.encode_col(n - 1) : n
    return pick ? <button type="button" aria-pressed={selected(axis,n)} onClick={() => pick.toggle(axis,n)}>{label}</button> : label
  }
  function dayTag(r: number, c: number) {
    if (!pick || pick.range) return
    const row = pick.axis === 'row'
    if (row ? c !== cols[0] : r !== rows[0]) return
    const index = pick.selected.indexOf(row ? r : c)
    if (index >= 0) return S.importQuestions.day(index + 1)
  }
  return <div className="weekday-source">
    {!hideLocation && <div className="weekday-location">{t.location}
      {sheet && <b>{t.sheet(sheet)}</b>}{tabs}
      <b>{!tabs && `W${index + 1} · `}{hit}</b>
      {sheet && hit && <CopyLocation key={sheet + hit} location={`${sheet}!${hit}`} />}
    </div>}
    <div className={pick ? "weekday-sheet pick" : "weekday-sheet"} ref={box}
      onScroll={large ? e => updateWindow(e.currentTarget) : undefined} data-windowed={large || undefined}>
      <table><thead><tr><th />{left>0 && <th style={{minWidth:left}}/>}{visibleCols.map(c => <th key={c} className={selected('col',c) ? 'in' : undefined}>{header('col',c)}</th>)}{right>0 && <th style={{minWidth:right}}/>}</tr></thead>
        <tbody>{top>0 && <tr aria-hidden="true" style={{height:top}}/>}{visibleRows.map(r => <tr key={r} className={selected('row',r) ? 'in' : headings.has(r) ? 'head' : undefined}><td className="rn">{header('row',r)}</td>{left>0 && <td style={{minWidth:left}}/>}{visibleCols.map(c => {
          const ref = address([r, c])
          return <td key={c} ref={ref === hit ? activeCell : undefined} aria-label={ref}
            data-day={dayTag(r,c)} className={marked.has(ref) ? 'hit' : selected('col',c) ? 'in' : days.has(ref) ? 'day' : undefined}>{values.get(ref)}</td>
        })}{right>0 && <td style={{minWidth:right}}/>}</tr>)}{bottom>0 && <tr aria-hidden="true" style={{height:bottom}}/>}</tbody>
      </table>
    </div>
  </div>
}
