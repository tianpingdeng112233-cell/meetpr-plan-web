import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { S } from '../../i18n/strings'
import './whatsNew.css'

interface Rect { x:number; y:number; width:number; height:number }
interface Frame { image:string; camera:{x:number; y:number; scale:number} }
export interface Step extends Frame {
  text:string
  target:Rect
  menu?:Rect
  result?:Frame
}
export interface Intro { key:string; title:string; steps:Step[]; go?:() => void }

function Demo({step, result}: {step:Step; result:boolean}) {
  const frame = result && step.result || step
  const {camera} = frame
  const {x,y,width,height} = step.target
  return <svg className="intro-demo" aria-hidden="true" viewBox="0 0 630 520">
    <g className="intro-camera" style={{transform:`translate(${-camera.x*camera.scale}px,${-camera.y*camera.scale}px) scale(${camera.scale})`}}>
      <image href={frame.image} width="1440" height="900" />
      {!result && <g key={step.image} className="intro-highlights">
        {[step.target,step.menu].map((box,i) => box && <g key={i}>
          {[14,3].map(stroke => <rect key={stroke} {...box} rx="14" fill="none" stroke="#f5a623"
            strokeWidth={stroke} strokeOpacity={stroke === 3 ? 1 : 0.25}/>)}
        </g>)}
      </g>}
      <g className="intro-pointer" opacity={result ? 0 : 1}
        style={{transform:`translate(${x+width*0.67}px,${y+height*0.55}px)`}}>
        <path key={step.image} d="M0 0 L5 26 L11 17 L23 15 Z" fill="#111827" stroke="white" strokeWidth="2" />
      </g>
    </g>
  </svg>
}

export function WhatsNew({items,onClose}: {items:Intro[]; onClose:() => void}) {
  const copy = S.workspace.whatsNew
  const dialog = useRef<HTMLDialogElement>(null)
  const [index,setIndex] = useState(0)
  const [active,setActive] = useState(0)
  const [result,setResult] = useState(false)
  const item = items[index]
  const step = item.steps[active]
  const [motion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)'))
  const [still,setStill] = useState(!!motion?.matches)
  useLayoutEffect(() => {
    const previous = document.activeElement
    const el = dialog.current!
    el.showModal?.()
    el.querySelector('button')?.focus()
    return () => {
      el.close?.()
      if (previous instanceof HTMLElement) previous.focus()
    }
  },[])
  useEffect(() => {
    const change = () => setStill(!!motion?.matches)
    motion?.addEventListener?.('change',change)
    return () => motion?.removeEventListener?.('change',change)
  },[motion])
  function jump(n:number) {
    setResult(false)
    setActive(n)
  }
  function turnPage(direction:-1 | 1) {
    const page = index + direction
    if (page < 0 || page >= items.length) return
    jump(0)
    setIndex(page)
    // The pressed arrow can become disabled at either end.
    dialog.current?.querySelector('h2')?.focus()
  }
  useEffect(() => {
    if (still) { setResult(false); return }
    const showResult = step.result ? window.setTimeout(() => setResult(true),2450) : undefined
    const next = (active+1) % item.steps.length
    const advance = window.setTimeout(() => jump(next),step.result ? 5600 : next ? 2600 : 4600)
    return () => { window.clearTimeout(showResult); window.clearTimeout(advance) }
  },[still,step,active,item.steps.length,index])
  return <dialog ref={dialog} className="whats-new" aria-label={copy.label} aria-modal="true"
    onCancel={e => { e.preventDefault(); onClose() }}
    onKeyDown={e => {
      e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); onClose() }
      if (items.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault()
        turnPage(e.key === 'ArrowLeft' ? -1 : 1)
      }
    }}
    onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="intro-body">
      <button className="intro-close" aria-label={S.common.close} onClick={onClose}>×</button>
      <section>
        <span>{copy.label}</span>
        <h2 tabIndex={-1} aria-live="polite">{item.title}</h2>
        <ol>{item.steps.map((s,i) => <li key={i}>
          <button aria-current={i === active ? 'step' : undefined} onClick={() => jump(i)}>
            <span>{i+1}</span>
            <span>{s.text.split('**').map((part,j) => j%2 ? <strong key={j}>{part}</strong> : part)}</span>
          </button>
        </li>)}</ol>
        <footer>
          <button onClick={() => { onClose(); item.go?.() }}>{item.go ? copy.tryIt : S.common.gotIt}</button>
          {items.length > 1 && <div className="intro-pages">
            <button aria-label={copy.previous} disabled={index === 0} onClick={() => turnPage(-1)}>‹</button>
            <span>{index+1} / {items.length}</span>
            <button aria-label={copy.next} disabled={index === items.length-1} onClick={() => turnPage(1)}>›</button>
          </div>}
        </footer>
      </section>
      <Demo key={item.key} step={step} result={result}/>
    </div>
  </dialog>
}
