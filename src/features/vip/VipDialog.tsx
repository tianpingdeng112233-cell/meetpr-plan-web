import { useEffect, useRef, useState } from 'react'
import {
  dateLabel,
  endedPeriod,
  expiredVip,
  getVipTiers,
  errorCode,
  money,
  orderKind,
  quoteVip,
  seats,
  tierName,
  tiers,
  unavailable,
  type Entitlement,
  type Quote,
  type TierCard,
  type Tier,
} from '../../api/vip'
import type { VipGate } from '../../api/vipGate'
import { LockIcon } from '../plan-editor/components/VideoMarker'
import { Account, Capacity } from './Account'
import { Payment, upgradeSupport as support, type CheckoutSession } from './Payment'
import type { Channel, Receipt } from '../../api/vip'
import './vip.css'

export type VipStart = 'pick' | 'account' | 'upgrade' | 'capacity'
interface Props {
  entitlement: Entitlement
  initial: VipStart
  gate?: VipGate
  onClose: () => void
  onPaid: () => void
  onDone?: () => void
}
function Header({ title, back, close }: { title: string; back?: () => void; close: () => void }) {
  return (
    <header>
      {back && (
        <button className="pm-back" aria-label="返回" onClick={back}>
          ‹
        </button>
      )}
      <h3>{title}</h3>
      <button className="pm-x" aria-label="关闭" onClick={close}>
        ×
      </button>
    </header>
  )
}
function GateReason({ gate, e }: { gate?: VipGate; e: Entitlement }) {
  if (!gate) return null
  const vip = expiredVip(e) || e.status.startsWith('vip')
  const expired = gate.status === 'expired' || e.status === 'expired'
  let title = vip ? 'VIP 已到期' : endedPeriod(e).label + '已结束'
  const verb = vip ? '续费' : '开通'
  let detail = verb + '后可继续新建和发布计划'
  if (gate.action === 'capacity') {
    title = (e.tier ? tierName[e.tier] : '当前档位') + '最多带 ' + (gate.limit ?? e.studentLimit) + ' 位学员'
    detail = '升档后可接受' + (gate.student ?? '新学员') + '，申请会保留'
  } else if (gate.action === 'video') {
    if (!expired) title = '试用期不含视频'
    detail = expired ? verb + '后可继续看视频' : '开通后可看，试用期收到的视频都保留着'
  } else if (gate.action === 'import') {
    title = '试用期 ' + (gate.limit ?? 10) + ' 次表格导入已用完'
    detail = '开通后每位学员每天 5 次'
  } else if (gate.action === 'accept') detail = verb + '后可接受' + (gate.student ?? '新学员') + '，申请会保留'
  return (
    <div className="pm-reason">
      <i aria-hidden="true">
        <LockIcon />
      </i>
      <div>
        <b>{title}</b>
        <span>{detail}</span>
      </div>
    </div>
  )
}
function selectionMeta(e: Entitlement) {
  if (e.status === 'vip' && e.tier) return tierName[e.tier] + ' · 有效期至 ' + dateLabel(e.until)
  if (e.status === 'trial' || e.status === 'legacy_free')
    return (e.status === 'trial' ? '试用' : '免费期') + '剩 ' + e.daysLeft + ' 天'
  const period = endedPeriod(e)
  return (
    period.label +
    (period.label === 'VIP' ? ' 已' : '已') +
    (period.day ? '于 ' + dateLabel(period.day) : '') +
    period.verb
  )
}
function Picker({
  e,
  tier,
  coupon,
  clearCoupon,
  select,
  next,
  capacity,
}: {
  e: Entitlement
  tier: Tier
  coupon: string
  clearCoupon: () => void
  select: (tier: Tier) => void
  next: () => void
  capacity: () => void
}) {
  const [cards, setCards] = useState<TierCard[]>([])
  const [catalogError, setCatalogError] = useState(false)
  const [current, setCurrent] = useState<Quote | null>(null)
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let live = true
    setCatalogError(false)
    getVipTiers()
      .then((result) => {
        if (live) setCards(result.tiers)
      })
      .catch(() => {
        if (live) setCatalogError(true)
      })
    return () => {
      live = false
    }
  }, [attempt])
  useEffect(() => {
    let live = true
    setCurrent(null)
    setError('')
    if (!unavailable(e, tier))
      quoteVip({ tier, kind: orderKind(e, tier), ...(coupon && { coupon }) })
        .then((q) => {
          if (live) setCurrent(q)
        })
        .catch((err) => {
          if (!live) return
          if (coupon && errorCode(err) === 'INVALID_COUPON') {
            clearCoupon()
            return
          }
          setError(
            errorCode(err) === 'UPGRADE_NEEDS_SUPPORT'
              ? support
              : errorCode(err) === 'RENEW_TIER_LOCKED'
                ? '有效期内不可降档'
                : '报价暂时无法获取',
          )
        })
    return () => {
      live = false
    }
  }, [e, tier, coupon, attempt])
  return (
    <>
      <p className="pm-meta">
        {selectionMeta(e)} · 带 {e.boundStudents} 位学员
      </p>
      <div className="pm-tiers">
        {cards.map(({ tier: id, listCents, studentLimit }) => {
          const why = unavailable(e, id),
            currentTier = e.tier === id
          return (
            <button
              className={['pm-tier', !why && id === 'growth' && 'main', tier === id && !why && 'on', why && 'off']
                .filter(Boolean)
                .join(' ')}
              key={id}
              disabled={!!why}
              aria-pressed={!why && tier === id}
              onClick={() => select(id)}
            >
              <span className="pm-th">
                <b>{tierName[id]}</b>
                <span className="pm-cap">{studentLimit} 人</span>
                {currentTier ? (
                  <span className="pm-tag">当前</span>
                ) : (
                  !why && id === 'growth' && <span className="pm-tag gold">主推</span>
                )}
              </span>
              <span className="pm-price">
                <small>¥</small>
                {money(listCents).replace(/\.00$/, '')}
                <span>/ 月</span>
              </span>
              <span className="pm-tf">
                <i className="pm-radio" />
                <span className="pm-why">
                  {why === '有效期内不可降档' && studentLimit < e.boundStudents && (
                    <>已带 {e.boundStudents} 位 · </>
                  )}
                  {why || (orderKind(e, id) === 'upgrade' && '升档')}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      {catalogError && (
        <p role="alert">
          档位加载失败 <button onClick={() => retry((n) => n + 1)}>重试</button>
        </p>
      )}
      {error && (
        <p role="alert">
          {error} {error !== support && <button onClick={() => retry((n) => n + 1)}>重试</button>}
        </p>
      )}
      <footer>
        <span className="pm-fine">
          按月预付 · 不自动续费 · 开通 3 天内可全额退款
          <br />
          <button className="pm-link" onClick={capacity}>
            50 人以上？
          </button>
        </span>
        <button className="pm-btn" disabled={!cards.length || (!current && error !== support)} onClick={next}>
          去付款{current && ' ¥' + money(current.payableCents).replace(/\.00$/, '')}
        </button>
      </footer>
    </>
  )
}
export function VipDialog({ entitlement: e, initial, gate, onClose, onDone, onPaid }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal?.()
  }, [])
  const [tier, select] = useState<Tier>(() => {
    const candidates = tiers.filter((t) => !unavailable(e, t))
    if (initial === 'upgrade') return candidates.find((t) => orderKind(e, t) === 'upgrade') ?? 'senior'
    if (e.tier && e.tier !== 'custom' && candidates.includes(e.tier)) return e.tier
    return candidates.includes('growth') ? 'growth' : (candidates[0] ?? 'growth')
  })
  const [page, setPage] = useState<'pick' | 'pay' | 'account' | 'capacity' | 'sent' | 'received' | 'result'>(
    initial === 'upgrade' ? 'pay' : initial,
  )
  const [coupon, applyCoupon] = useState('')
  const [channel, setChannel] = useState<Channel>('wechat')
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const session = useRef<CheckoutSession>({ lastId: null, settled: null })
  const popup = useRef<Window | null>(null)
  const switchChannel = (c: Channel) => {
    if (c === 'alipay') {
      popup.current = window.open('about:blank', '_blank')
      if (popup.current) popup.current.opener = null
    }
    setChannel(c)
  }
  const kind = orderKind(e, tier)
  const success = receipt?.status === 'paid' && !receipt.needsRefund && !!receipt.until
  const resultTitle =
    success && receipt
      ? { open: 'VIP 已开通', renew: '已续费', upgrade: '已升到' + tierName[receipt.tier] }[receipt.kind]
      : receipt?.status === 'closed'
        ? '付款没有完成'
        : '请联系客服'
  const titles = {
    received: '已收到付款',
    sent: '已提交',
    capacity: '50 人以上',
    account: '我的 VIP',
    result: resultTitle,
    pay: { open: '付款', renew: '续费', upgrade: '升档' }[kind],
    pick: kind === 'open' ? '开通 VIP' : '续费',
  }
  const layouts = {
    result: 'res',
    received: 'res',
    sent: 'res',
    account: 'acct',
    capacity: 'sm',
    pay: 'pay',
    pick: 'pick',
  }
  const resultScreen = layouts[page] === 'res'
  let back: (() => void) | undefined
  if (page === 'capacity') back = () => setPage('pick')
  if (page === 'pay' && kind !== 'upgrade') back = () => setPage('pick')
  if (page === 'pick' && initial === 'account') back = () => setPage('account')
  return (
    <dialog
      ref={dialog}
      className={'pm pm--' + layouts[page]}
      aria-label={titles[page]}
      onCancel={(ev) => {
        ev.preventDefault()
        onClose()
      }}
      onKeyDown={(ev) => ev.stopPropagation()}
    >
      {!resultScreen && <Header title={titles[page]} close={onClose} back={back} />}
      {(page === 'pick' || (page === 'pay' && kind === 'upgrade')) && <GateReason gate={gate} e={e} />}
      {page === 'pay' && kind === 'upgrade' && e.tier && (
        <div className="pm-from">
          <span className="pm-chip">
            {tierName[e.tier]} · {e.studentLimit} 人
          </span>
          <i>→</i>
          {tiers
            .filter((id) => orderKind(e, id) === 'upgrade')
            .map((id) => (
              <button
                key={id}
                disabled={!!unavailable(e, id)}
                className={'pm-chip' + (id === tier ? ' on' : '')}
                onClick={() => select(id)}
              >
                {tierName[id]} · {seats[id]} 人
              </button>
            ))}
        </div>
      )}
      {page === 'pay' && (
        <Payment
          e={e}
          tier={tier}
          channel={channel}
          switchChannel={switchChannel}
          popup={popup}
          session={session}
          coupon={coupon}
          applyCoupon={applyCoupon}
          onReceived={() => {
            setPage('received')
            onPaid()
          }}
          onResult={(r) => {
            setReceipt(r)
            setPage('result')
            if (r.status === 'paid' && !r.needsRefund && r.until) onPaid()
          }}
        />
      )}
      {page === 'account' && (
        <Account
          e={e}
          renew={() => {
            if (e.tier && e.tier !== 'custom' && !unavailable(e, e.tier)) select(e.tier)
            setPage('pick')
          }}
          upgrade={() => {
            const higher = tiers.find((id) => orderKind(e, id) === 'upgrade' && !unavailable(e, id))
            if (higher) {
              select(higher)
              setPage('pay')
            } else setPage('capacity')
          }}
        />
      )}
      {page === 'capacity' && <Capacity onSent={() => setPage('sent')} />}
      {page === 'received' && (
        <>
          <h3>已收到付款</h3>
          <p className="pm-sub big">请在「我的 VIP」查看付款记录。</p>
          <button className="pm-btn" onClick={onClose}>
            好的
          </button>
        </>
      )}
      {page === 'sent' && (
        <>
          <div className="pm-ok">✓</div>
          <h3>已提交</h3>
          <p className="pm-sub big">我们会在 3 个工作日内联系你</p>
          <button className="pm-btn" onClick={onClose}>
            知道了
          </button>
        </>
      )}
      {page === 'result' && receipt && (
        <>
          <div className={'pm-ok' + (success ? '' : ' bad')}>{success ? '✓' : '!'}</div>
          <h3>{resultTitle}</h3>
          <p className="pm-sub big">
            {success
              ? tierName[receipt.tier] +
                ' · ' +
                seats[receipt.tier] +
                ' 人 · 有效期至 ' +
                dateLabel(receipt.until, true)
              : receipt.status === 'closed'
                ? '订单已关闭，没有扣款'
                : '请联系 support@meetpr.cn 核对这笔付款'}
          </p>
          {receipt.status === 'closed' ? (
            <div className="pm-row">
              <button
                className="pm-btn ghost"
                onClick={() => {
                  switchChannel(channel === 'wechat' ? 'alipay' : 'wechat')
                  setPage('pay')
                }}
              >
                换{channel === 'wechat' ? '支付宝' : '微信'}付款
              </button>
              <button
                className="pm-btn"
                onClick={() => {
                  switchChannel(channel)
                  setPage('pay')
                }}
              >
                重新付款
              </button>
            </div>
          ) : (
            <button className="pm-btn" onClick={success ? (onDone ?? onClose) : onClose}>
              {success && receipt.kind === 'open' ? '开始使用' : '好的'}
            </button>
          )}
        </>
      )}
      {page === 'pick' && (
        <Picker
          e={e}
          tier={tier}
          coupon={coupon}
          clearCoupon={() => applyCoupon('')}
          select={select}
          next={() => setPage('pay')}
          capacity={() => setPage('capacity')}
        />
      )}
    </dialog>
  )
}
