import { useEffect, useRef, useState } from 'react'
import {
  dateLabel,
  money,
  paymentHistory,
  requestCapacity,
  tierName,
  type Entitlement,
  type PaymentRow,
} from '../../api/vip'
import { copyText } from '../onboarding/install'

export function Account({ e, upgrade, renew }: { e: Entitlement; upgrade: () => void; renew: () => void }) {
  const [rows, setRows] = useState<PaymentRow[] | null>(null)
  const [error, setError] = useState(false)
  const [attempt, retry] = useState(0)
  const [copied, setCopied] = useState('')
  useEffect(() => {
    let live = true
    setError(false)
    paymentHistory()
      .then((data) => {
        if (live) setRows(data.orders)
      })
      .catch(() => {
        if (live) setError(true)
      })
    return () => {
      live = false
    }
  }, [attempt])
  return (
    <>
      <div className="pm-card">
        <div className="pm-cardl">
          <div className="pm-th">
            <b>{e.tier && tierName[e.tier]}</b>
            <span className="pm-cap">{e.studentLimit} 人</span>
            <span className="pm-tag ok">有效</span>
          </div>
          <p className="pm-until">
            有效期至 <b className="mono">{dateLabel(e.until, true)}</b>
          </p>
          <div className="pm-seat">
            <i>
              <em style={{ width: Math.min(100, (100 * e.boundStudents) / (e.studentLimit || 1)) + '%' }} />
            </i>
            <span className="mono">
              <b>{e.boundStudents}</b> / {e.studentLimit} 位学员
            </span>
          </div>
        </div>
        <div className="pm-row">
          {(e.tier === 'starter' || e.tier === 'growth') && (
            <button className="pm-btn ghost" onClick={upgrade}>
              升档
            </button>
          )}
          <button className="pm-btn" onClick={renew}>
            续费
          </button>
        </div>
      </div>
      <h4>付款记录</h4>
      <table className="pm-tbl">
        <thead>
          <tr>
            <th>日期</th>
            <th>内容</th>
            <th className="r">金额</th>
            <th>方式</th>
          </tr>
        </thead>
        <tbody>
          {rows?.map((row) => (
            <tr key={row.id}>
              <td className="mono">
                {new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date(row.paid_at))}
              </td>
              <td>
                {{ open: '开通', upgrade: '升档到', renew: '续费' }[row.kind]}
                {tierName[row.tier]}
                {row.status === 'refunded' && ' · 已退款'}
                {row.needs_refund && ' · 待退款'}
              </td>
              <td className="mono r">¥{money(row.payable_cents)}</td>
              <td>{row.channel === 'wechat' ? '微信支付' : '支付宝'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {error ? (
        <p role="alert">
          付款记录加载失败 <button onClick={() => retry((n) => n + 1)}>重试</button>
        </p>
      ) : (
        !rows?.length && <p className="pm-sub">{rows ? '暂无付款记录' : '正在加载…'}</p>
      )}
      <footer className="pm-help">
        <span>退款、发票</span>
        <b className="mono">support@meetpr.cn</b>
        <button
          className="pm-link"
          onClick={async () => {
            try {
              await copyText('support@meetpr.cn')
              setCopied('已复制')
            } catch {
              setCopied('请手动复制邮箱')
            }
          }}
        >
          {copied || '复制'}
        </button>
      </footer>
    </>
  )
}

export function Capacity({ onSent }: { onSent: () => void }) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault()
        const form = ev.currentTarget
        if (pending.current || !form.reportValidity()) return
        const data = new FormData(form)
        const wechat = String(data.get('wechat')).trim()
        if (!wechat) {
          setError('请输入微信号')
          return
        }
        pending.current = true
        setBusy(true)
        setError('')
        try {
          await requestCapacity(wechat, Number(data.get('count')))
          onSent()
        } catch {
          setError('提交失败，请稍后再试')
        } finally {
          pending.current = false
          setBusy(false)
        }
      }}
    >
      <div className="pm-form">
        <label>
          微信号
          <input name="wechat" required maxLength={40} />
        </label>
        <label>
          需要扩容到
          <span className="pm-unit">
            <input name="count" type="number" min="51" max="1000" required className="mono" />
            <em>人</em>
          </span>
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={busy} className="pm-btn wide">
          {busy ? '正在提交…' : '提交'}
        </button>
      </footer>
    </form>
  )
}
