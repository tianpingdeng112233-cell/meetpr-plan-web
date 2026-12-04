import type { InputHTMLAttributes, ReactNode, Ref } from 'react'
import trackImage from '../../../specs/033-coach-self-signup/assets/au-win--track-4759c063.webp'
import planImage from '../../../specs/033-coach-self-signup/assets/au-win--plan-822f4b91.webp'
import phoneImage from '../../../specs/033-coach-self-signup/assets/au-phone-ebd383dd.webp'
import './coach-access.css'

export function CoachAccessFrame({ children, action }: { children: ReactNode; action?: 'login' | 'signup' }) {
  return <main className="au-page" lang="zh-CN">
    <section className="au-left">
      <header className="au-top">
        <a href="https://meetpr.cn/"><img src="/meetpr-wordmark.svg" alt="MeetPR" /></a>
        {action === 'login' && <a className="au-nbtn" href="/coach/login">登录</a>}
        {action === 'signup' && <a className="au-nbtn au-nbtn--gold" href="/coach/register">免费试用</a>}
      </header>
      <div className="au-mid">{children}</div>
    </section>
    <aside className="au-right" aria-hidden="true">
      <div className="au-win au-win--track"><img src={trackImage} alt="" /></div>
      <div className="au-win au-win--plan"><img src={planImage} alt="" /></div>
      <div className="au-phone"><img src={phoneImage} alt="" /></div>
    </aside>
  </main>
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  name: string
  label: string
  error?: ReactNode
  action?: ReactNode
  soft?: boolean
  inputRef?: Ref<HTMLInputElement>
}
export function Field({ name, label, error, action, soft, inputRef, ...input }: FieldProps) {
  const id = 'coach-' + name
  return <div className={`au-f${error && !soft ? ' bad' : ''}`}>
    <label htmlFor={id}>{label}</label>
    <div className="au-row">
      <input ref={inputRef} className="au-in" id={id} name={name} aria-invalid={!!error && !soft}
        aria-describedby={error ? id + '-error' : undefined} {...input} />
      {action}
    </div>
    {error && <p className="au-err" id={id + '-error'} role="alert">{error}</p>}
  </div>
}
