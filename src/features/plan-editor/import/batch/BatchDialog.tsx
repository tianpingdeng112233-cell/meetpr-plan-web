import { MAX_WORKBOOK_BYTES } from '../sheets'
import { useEffect, useRef, useState } from 'react'
import { S } from '../../../../i18n/strings'
import { registerReloadBlocker } from '../../../../reloadSafety'
import { ImportPlanDialog, type ImportPlanDialogProps } from '../ImportPlanDialog'
import { assigned, guessStudent, type Student, type Owner } from './model'
import type { Picked } from './queue'
import './batch.css'

export function Avatar({ owner }: { owner: Owner }) {
  return <span className={'batch-avatar' + (!owner.trainee_id ? ' unbound' : '')}>{owner.student_label[0]}</span>
}
function Match({ value, students, onChange }: { value: Owner; students: Student[]; onChange: (v: Owner) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const t = S.batch
  const choose = (v: Owner) => {
    onChange(v)
    setOpen(false)
  }
  return (
    <div
      className="batch-match"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        className="batch-owner"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open)
          setName('')
        }}
      >
        <Avatar owner={value} />
        <b>{value.student_label || t.write}</b>
        {!value.trainee_id && <small>{t.unbound}</small>} ▾
      </button>
      {open && (
        <div className="batch-list">
          {students
            .filter((s) => s.bond_status !== 'ended')
            .map((s) => (
              <button key={s.id} onClick={() => choose(assigned(s))}>
                <Avatar owner={assigned(s)} />
                {assigned(s).student_label}
              </button>
            ))}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) choose({ student_label: name.trim(), trainee_id: null })
            }}
          >
            <input
              aria-label={t.write}
              placeholder={t.write}
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
            <button disabled={!name.trim()}>{t.ok}</button>
          </form>
        </div>
      )}
    </div>
  )
}
interface Props {
  single?: ImportPlanDialogProps
  students: Student[]
  onClose: () => void
  onView?: () => void
  onStart?: (files: Picked[]) => void
}
export function BatchDialog({ single, students, onStart, onClose, onView }: Props) {
  const t = S.batch
  const [one, setOne] = useState(!!single)
  const [files, setFiles] = useState<Picked[]>([])
  const [oversized, setOversized] = useState(false)
  const [limit, setLimit] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => registerReloadBlocker(() => true), [])
  function add(list: FileList) {
    const valid = Array.from(list).filter((file) => file.size <= MAX_WORKBOOK_BYTES)
    setOversized(valid.length !== list.length)
    const all = [...files, ...valid.map((file) => ({ file, ...guessStudent(file.name, students) }))]
    setLimit(!one && all.length > 30)
    setFiles(all.slice(0, one ? 1 : 30))
  }
  const modes = (
    <div className="batch-modes">
      {[true, false].map((isOne) => (
        <button
          key={String(isOne)}
          aria-pressed={one === isOne}
          onClick={() => {
            if (isOne !== one) {
              setOversized(false)
              setOne(isOne)
              setFiles([])
              setLimit(false)
            }
          }}
        >
          <svg width="34" height="32" aria-hidden="true">
            {(isOne ? [6] : [0, 5, 10]).map((x) => (
              <rect
                key={x}
                x={x + 2}
                y={isOne ? 3 : x / 2 + 1}
                width="20"
                height="24"
                rx="4"
                stroke="currentColor"
                strokeWidth="1.5"
                fill="white"
              />
            ))}
          </svg>
          <span>
            <b>{isOne ? t.single : t.multiple}</b>
            <small>{isOne ? (single ? t.forStudent(single.studentName) : t.one) : t.limit}</small>
          </span>
        </button>
      ))}
    </div>
  )
  if (one && single) return <ImportPlanDialog {...single} modes={onStart ? modes : undefined} />
  const close = () => {
    if (!busy) onClose()
  }
  return (
    <div className="import-overlay" onMouseDown={close}>
      <section
        className="import-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t.title}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
        }}
      >
        <h3 className="import-title">{t.title}</h3>
        {modes}
        {onView && (
          <button className="bi-btn" onClick={onView}>
            {t.view}
          </button>
        )}
        {(!one || !files.length) && (
          <button
            className="import-drop batch-drop"
            data-small={!!files.length}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              add(e.dataTransfer.files)
            }}
            onClick={() => input.current?.click()}
          >
            <span>↑</span>
            {files.length ? (
              t.add
            ) : (
              <>
                <div>
                  {one ? S.sheetImport.drop : t.drop}
                  <u>{S.sheetImport.chooseFile}</u>
                </div>
                <small>.xlsx · .xls · .csv · WPS</small>
              </>
            )}
          </button>
        )}
        <input
          hidden
          ref={input}
          type="file"
          accept=".xlsx,.xls,.csv,.et"
          multiple={!one}
          onChange={(e) => {
            if (e.target.files) add(e.target.files)
            e.target.value = ''
          }}
        />
        {oversized && <small role="alert">{S.sheetImport.errors.WORKBOOK_TOO_LARGE}</small>}
        {limit && <small role="alert">{t.limit}</small>}
        {!!files.length && (
          <div className="batch-files">
            {files.map((f, i) => (
              <div key={i}>
                <span title={f.file.name}>{f.file.name}</span>→
                <Match
                  value={f}
                  students={students}
                  onChange={(v) => setFiles(files.map((x) => (x === f ? { ...x, ...v } : x)))}
                />
                <button
                  aria-label={t.remove}
                  onClick={() => {
                    setFiles(files.filter((x) => x !== f))
                    setLimit(false)
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <footer>
          <small>{t.privacy}</small>
          <button onClick={close}>{S.common.cancel}</button>
          <button
            className="primary"
            disabled={
              busy || !files.length || files.some((f) => !f.student_label.trim() || f.student_label.length > 60)
            }
            onClick={async () => {
              setBusy(true)
              try {
                await onStart?.(files)
              } finally {
                setBusy(false)
              }
            }}
          >
            {files.length > 1 ? t.startMany(files.length) : t.start}
          </button>
        </footer>
      </section>
    </div>
  )
}
