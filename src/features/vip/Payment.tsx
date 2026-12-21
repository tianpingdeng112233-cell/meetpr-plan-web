import { useEffect, useRef, useState } from 'react'
import {
  checkoutVip,
  lookupOrder,
  dateLabel,
  errorCode,
  money,
  orderKind,
  quoteVip,
  seats,
  tierName,
  type Channel,
  type Checkout,
  type Entitlement,
  type Quote,
  type Tier,
} from '../../api/vip'
import { useOrderStatus } from './useOrderStatus'
import type { Receipt } from '../../api/vip'
import { QrImage } from '../onboarding/install'

export const upgradeSupport = '这次升档需要客服处理，请联系 support@meetpr.cn'
const channelName = { wechat: '微信支付', alipay: '支付宝' }
function ChannelIcon({ channel }: { channel: Channel }) {
  return (
    <img
      className="pi"
      alt=""
      width="18"
      height="18"
      src={channel === 'wechat' ? '/payments/wechat-pay.png' : '/payments/alipay.png'}
    />
  )
}
// Each new order closes the preceding one, so even a closed/reopened dialog must wait for its predecessor.
let ordering = Promise.resolve()
export interface CheckoutSession {
  lastId: string | null
  settled: Receipt | 'received' | null
}
export function Payment({
  e,
  tier,
  channel,
  switchChannel,
  session,
  coupon,
  applyCoupon,
  onResult,
  onReceived,
}: {
  e: Entitlement
  tier: Tier
  channel: Channel
  switchChannel: (c: Channel) => void
  session: React.MutableRefObject<CheckoutSession>
  coupon: string
  applyCoupon: (value: string) => void
  onReceived: () => void
  onResult: (r: Receipt) => void
}) {
  const kind = orderKind(e, tier)
  const outcomes = useRef({ onResult, onReceived })
  outcomes.current = { onResult, onReceived }
  const [editing, edit] = useState(false)
  const [input, setInput] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [checking, setChecking] = useState(false)
  const [attempt, retry] = useState(0)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [order, setOrder] = useState<Checkout | null>(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)
  const alipayQrUrl =
    channel === 'alipay' && order?.alipayQrUrl?.startsWith('https://') ? order.alipayQrUrl : undefined
  const hasQr = channel === 'wechat' || !!alipayQrUrl
  const { notice, refresh } = useOrderStatus(order, hasQr, onResult)
  const revision = useRef(0)
  useEffect(() => {
    const turn = ++revision.current
    const live = () => revision.current === turn
    const selection = { tier, kind, ...(coupon && { coupon }) }
    setError('')
    setQuote(null)
    setOrder(null)
    setChecking(false)
    function showSettlement() {
      const settled = session.current.settled
      if (!settled) return false
      if (live()) {
        if (settled === 'received') outcomes.current.onReceived()
        else outcomes.current.onResult(settled)
      }
      return true
    }
    const job = ordering.then(async () => {
      if (!live() || showSettlement()) return
      const priorId = session.current.lastId
      if (priorId) {
        const prior = await lookupOrder(priorId, false)
        if (prior.status === 'paid' || prior.status === 'refunded') session.current.settled = prior
        if (showSettlement() || !live()) return
      }
      const q = await quoteVip(selection)
      if (!live()) return
      setQuote(q)
      let o: Checkout
      try {
        o = await checkoutVip(selection, channel)
      } catch (err) {
        if (errorCode(err) !== 'PAYMENT_ALREADY_RECEIVED') throw err
        // Another selection can be queued while the backend settles the preceding payment.
        // Record its terminal result even if this render no longer owns the channel.
        const prior = priorId && (await lookupOrder(priorId, false).catch(() => null))
        session.current.settled = prior && prior.status === 'paid' ? prior : 'received'
        showSettlement()
        return
      }
      session.current.lastId = o.orderId
      if (!live()) return
      if (o.payableCents !== q.payableCents) throw Error('QUOTE_CHANGED')
      if (channel === 'alipay' ? !o.alipayPayUrl?.startsWith('https://') : !o.wechatCodeUrl)
        throw Error('CHANNEL_URL')
      setNow(Date.now())
      setOrder(o)
    })
    ordering = job.catch(() => {})
    void job.catch((err) => {
      if (!live()) return
      if (errorCode(err) === 'INVALID_COUPON') {
        setInvalid(true)
        edit(true)
      } else
        setError(
          errorCode(err) === 'UPGRADE_NEEDS_SUPPORT'
            ? upgradeSupport
            : errorCode(err) === 'RENEW_TIER_LOCKED'
              ? '有效期内不可降档'
              : '暂时无法获取付款信息，请重试',
        )
    })
    return () => {
      revision.current++
    }
  }, [tier, kind, coupon, channel, attempt, session])
  const submitCoupon = async () => {
    const code = input.trim().toUpperCase(),
      turn = revision.current
    if (!/^[A-Z0-9]{1,64}$/.test(code)) {
      setInvalid(true)
      return
    }
    setChecking(true)
    setError('')
    try {
      await quoteVip({ tier, kind, coupon: code })
      if (turn === revision.current) {
        if (code === coupon) retry((n) => n + 1)
        applyCoupon(code)
        edit(false)
        setInvalid(false)
      }
    } catch (err) {
      if (turn === revision.current) {
        if (errorCode(err) === 'INVALID_COUPON') setInvalid(true)
        else if (errorCode(err) === 'UPGRADE_NEEDS_SUPPORT') setError(upgradeSupport)
        else setError('优惠码暂时无法验证，请重试')
      }
    } finally {
      if (turn === revision.current) setChecking(false)
    }
  }
  const seconds = order ? Math.max(0, Math.ceil((Date.parse(order.expiresAt) - now) / 1000)) : 0
  useEffect(() => {
    if (!order) return
    const tick = window.setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= Date.parse(order.expiresAt)) clearInterval(tick)
    }, 1000)
    return () => clearInterval(tick)
  }, [order])
  if (error === upgradeSupport) return <p role="alert">{upgradeSupport}</p>
  const validRenew = kind === 'renew' && e.status === 'vip'
  return (
    <div className="pm-paygrid">
      <aside className="pm-sum">
        <div>
          <small>档位</small>
          <b>
            {tierName[tier]} · {seats[tier]} 人
          </b>
        </div>
        {quote && (validRenew || kind === 'upgrade' || coupon) && (
          <div className="pm-calc">
            {(kind === 'upgrade' || coupon) && (
              <div className="pm-sl">
                <span>{tierName[tier]} 一个月</span>
                <b>¥{money(quote.listCents)}</b>
              </div>
            )}
            {kind === 'upgrade' && (
              <div className="pm-sl">
                <span>
                  {e.tier && tierName[e.tier]}剩 {quote.creditDays} 天抵扣
                </span>
                <b className="minus">− ¥{money(quote.creditCents)}</b>
              </div>
            )}
            {validRenew && (
              <div className="pm-sl">
                <span>当前有效期至</span>
                <b>{dateLabel(e.until)}</b>
              </div>
            )}
            {coupon && (
              <div className="pm-sl">
                <span>
                  优惠码 <i className="pm-code">{coupon}</i>
                  {quote.couponPercentOff != null && (
                    <em className="pm-cpx">{(100 - quote.couponPercentOff) / 10} 折</em>
                  )}
                </span>
                <b className="minus">− ¥{money(quote.discountCents)}</b>
              </div>
            )}
          </div>
        )}
        {(!coupon || editing) &&
          (editing ? (
            <>
              <form
                className={'pm-cp' + (invalid ? ' bad' : '')}
                onSubmit={(ev) => {
                  ev.preventDefault()
                  void submitCoupon()
                }}
              >
                <input
                  autoFocus
                  aria-label="优惠码"
                  aria-invalid={invalid}
                  placeholder="优惠码"
                  value={input}
                  maxLength={64}
                  onChange={(ev) => {
                    setInput(ev.target.value)
                    setInvalid(false)
                  }}
                />
                <button className="pm-btn sm" disabled={checking}>
                  使用
                </button>
              </form>
              {invalid && (
                <p className="pm-cperr" role="alert">
                  优惠码无效或已过期
                </p>
              )}
            </>
          ) : (
            <button className="pm-cpl" onClick={() => edit(true)}>
              使用优惠码
            </button>
          ))}
        {quote && (
          <>
            <div className="pm-amt">
              <small>应付</small>
              <b>
                <em>¥</em>
                {money(quote.payableCents)}
              </b>
            </div>
            <div className="pm-until2">
              <small>VIP 有效期至</small>
              <b>{dateLabel(quote.until, true)}</b>
              <span>
                {validRenew
                  ? '在原有效期后顺延一个月'
                  : kind === 'upgrade'
                    ? '升档立即生效，从今天起一个月'
                    : '从今天起一个月'}
              </span>
            </div>
          </>
        )}
      </aside>
      <div className="pm-method">
        <div className="pm-tabs">
          {(['wechat', 'alipay'] as const).map((c) => (
            <button
              aria-pressed={c === channel}
              className={c === channel ? 'on' : ''}
              key={c}
              onClick={() => {
                if (c === channel) return
                setOrder(null)
                switchChannel(c)
              }}
            >
              <ChannelIcon channel={c} />
              {channelName[c]}
            </button>
          ))}
        </div>
        {error && (
          <p role="alert">
            {error} <button onClick={() => retry((n) => n + 1)}>重试</button>
          </p>
        )}
        {!order && !error && !invalid && <p role="status">正在获取付款信息…</p>}
        {order && hasQr && (
          <>
            <div className={'pm-qr' + (seconds === 0 ? ' exp' : '')}>
              {alipayQrUrl ? (
                <iframe
                  src={alipayQrUrl}
                  title="支付宝付款二维码"
                  width={200}
                  height={200}
                  scrolling="no"
                  tabIndex={seconds === 0 ? -1 : undefined}
                  style={{ border: 0 }}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                />
              ) : (
                <QrImage value={order.wechatCodeUrl!} label="微信付款二维码" margin={0} />
              )}
              {seconds === 0 && (
                <button className="pm-btn sm" onClick={() => retry((n) => n + 1)}>
                  刷新二维码
                </button>
              )}
            </div>
            <p className="pm-qrt">
              {seconds ? (
                <>
                  <ChannelIcon channel={channel} />
                  {channel === 'wechat' ? '微信扫码付款' : '支付宝扫码付款'}
                </>
              ) : (
                '二维码已失效'
              )}
            </p>
            {seconds > 0 && (
              <p className="pm-sub mono">
                {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')} 后失效
              </p>
            )}
            {alipayQrUrl && seconds > 0 && (
              <a className="pm-btn ghost sm" href={order.alipayPayUrl} target="_blank" rel="noopener noreferrer">
                用电脑登录支付宝付款
              </a>
            )}
          </>
        )}
        {order && !hasQr && (
          <div className="pm-wait">
            <span className="pm-spin" />
            <p className="pm-qrt">
              <ChannelIcon channel="alipay" />
              在支付宝页面完成付款
            </p>
            <div className="pm-row">
              <a className="pm-btn ghost" href={order.alipayPayUrl} target="_blank" rel="noopener noreferrer">
                重新打开支付宝
              </a>
              <button className="pm-btn" onClick={refresh}>
                已完成付款
              </button>
            </div>
          </div>
        )}
        {notice && (
          <p role="status">
            {notice} <button onClick={refresh}>再查一次</button>
          </p>
        )}
      </div>
    </div>
  )
}
