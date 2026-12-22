import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
  useLayoutEffect(() => {
    const container = box.current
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
  }, [hit, index])

  const content = cells.filter(c => c[2].trim())
  const values = new Map(content.map(([r, c, text]) => [address([r, c]), text]))
  const days = new Set(labels.map(address))
  const headings = new Set(content.filter(([, , text]) => /^(组数|組數|sets)$/i.test(text.trim())).map(c => c[0]))
  const rows = [...new Set(content.map(c => c[0]))].sort((a, b) => a - b)
  const cols = [...new Set(content.map(c => c[1]))].sort((a, b) => a - b)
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
    <div className={pick ? "weekday-sheet pick" : "weekday-sheet"} ref={box}>
      <table><thead><tr><th />{cols.map(c => <th key={c} className={selected('col',c) ? 'in' : undefined}>{header('col',c)}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r} className={selected('row',r) ? 'in' : headings.has(r) ? 'head' : undefined}><td className="rn">{header('row',r)}</td>{cols.map(c => {
          const ref = address([r, c])
          return <td key={c} ref={ref === hit ? activeCell : undefined} aria-label={ref}
            data-day={dayTag(r,c)} className={marked.has(ref) ? 'hit' : selected('col',c) ? 'in' : days.has(ref) ? 'day' : undefined}>{values.get(ref)}</td>
        })}</tr>)}</tbody>
      </table>
    </div>
  </div>
}
