import { useEffect, useRef, useState } from 'react'
import {
  checkoutVip,
  submitVipCode,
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
import { ApiException } from '../../api/client'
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
  onReferralLayout,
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
  onReferralLayout?: (active: boolean) => void
  onResult: (r: Receipt) => void
}) {
  const kind = orderKind(e, tier)
  const outcomes = useRef({ onResult, onReceived })
  outcomes.current = { onResult, onReceived }
  const [editing, edit] = useState(false)
  const [input, setInput] = useState('')
  const [invalid, setInvalid] = useState('')
  const [bindingConflict, setBindingConflict] = useState(false)
  const [check, setCheck] = useState<{ order: Checkout } | null>(null)
  // The coupon this quote or order relies on is no longer usable.
  const [rejected, setRejected] = useState(false)
  const replacement = useRef<Quote>()
  const [checking, setChecking] = useState(false)
  const [attempt, retry] = useState(0)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [order, setOrder] = useState<Checkout | null>(null)
  const verifying = !!order && check?.order === order
  // Paying a code whose coupon is used up would only lead to a refund. Its status polling continues.
  const covered = verifying || (!!order && rejected)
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
    const fresh = replacement.current
    replacement.current = undefined
    setCheck(null)
    setRejected(false)
    setQuote(fresh ?? null)
    setOrder(null)
    setInvalid('')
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
      let q: Quote
      let o: Checkout
      try {
        for (let attempt = 0; ; attempt++) {
          if (priorId) {
            const prior = await lookupOrder(priorId, false)
            if (prior.status === 'paid' || prior.status === 'refunded') session.current.settled = prior
            if (showSettlement() || !live()) return
          }
          q = !attempt && fresh ? fresh : await quoteVip(selection)
          if (!live()) return
          setQuote(q)
          try {
            o = await checkoutVip(selection, channel, q.nth == null ? undefined : q.payableCents)
            break
          } catch (err) {
            if (attempt || !(err instanceof ApiException && err.status === 409 && err.code === 'QUOTE_CHANGED'))
              throw err
            if (!live()) return
          }
        }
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
        setInvalid('优惠码无效或已过期')
        setRejected(true)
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
  useEffect(() => {
    if (!order || !hasQr || quote?.nth == null) return
    // Remember a return even while a code submission is in flight. The latest return wins.
    const requestCheck = () => {
      if (!document.hidden && Date.now() < Date.parse(order.expiresAt)) setCheck({ order })
    }
    window.addEventListener('focus', requestCheck)
    document.addEventListener('visibilitychange', requestCheck)
    return () => {
      window.removeEventListener('focus', requestCheck)
      document.removeEventListener('visibilitychange', requestCheck)
    }
  }, [order, quote?.nth, hasQr])
  useEffect(() => {
    if (!verifying || !check || checking) return
    let live = true
    // Only ever move the coach to a cheaper price. The open order stays payable and keeps its
    // status polling when the check fails, costs no less, or finds that order already settled.
    async function verify({ order }: { order: Checkout }) {
      try {
        const next = await quoteVip({ tier, kind, ...(coupon && { coupon }) })
        if (!live) return
        if (next.payableCents === order.payableCents) setQuote(next)
        else if (
          next.payableCents < order.payableCents &&
          (await lookupOrder(order.orderId, false)).status === 'pending' &&
          live
        ) {
          // Reuse this quote in the serialized checkout, after checking the preceding order.
          replacement.current = next
          setOrder(null)
          retry((n) => n + 1)
        }
      } catch (err) {
        // Any other failure keeps the open order as it was.
        if (live && coupon && errorCode(err) === 'INVALID_COUPON') {
          setInvalid('优惠码无效或已过期')
          setRejected(true)
          edit(true)
        }
      } finally {
        if (live) setCheck(null)
      }
    }
    void verify(check)
    // A stalled check must not keep a payable code covered.
    const giveUp = window.setTimeout(() => {
      live = false
      setCheck(null)
    }, 5000)
    return () => {
      live = false
      window.clearTimeout(giveUp)
    }
  }, [verifying, check, checking, tier, kind, coupon])
  const both = !!quote?.referralCodeAllowed
  const checkingCode = checking && both
  const submitDisabled = (!quote && !rejected) || verifying || checking || (both && !order)
  const applied = quote?.referralState === 'applied'
  const full = quote?.referralState === 'quota_full'
  const referral = applied || full || both
  useEffect(() => {
    if (quote) onReferralLayout?.(referral)
  }, [quote, referral, onReferralLayout])
  const placeholder = both ? (coupon ? '推荐码' : '推荐码或优惠码') : '优惠码'
  const invalidText = both ? placeholder + '无效' : '优惠码无效或已过期'
  const submitCoupon = async () => {
    if (submitDisabled) return
    const code = input.trim().toUpperCase(),
      turn = revision.current
    if (!/^[A-Z0-9]{1,64}$/.test(code)) {
      setInvalid(invalidText)
      return
    }
    setBindingConflict(false)
    setChecking(true)
    setError('')
    try {
      if (both) {
        // A reopened checkout must wait for this write before requesting its quote.
        const binding = submitVipCode(code)
        ordering = binding.then(
          () => {},
          () => {},
        )
        const result = await binding
        if (turn !== revision.current) return
        if (result.type === 'referral') {
          setInput('')
          edit(false)
          retry((n) => n + 1)
          return
        }
        if (coupon) {
          setInvalid(invalidText)
          return
        }
      } else await quoteVip({ tier, kind, coupon: code })
      if (turn === revision.current) {
        if (code === coupon) retry((n) => n + 1)
        applyCoupon(code)
        setInput('')
        edit(false)
        setInvalid('')
      }
    } catch (err) {
      if (turn === revision.current) {
        const reasons: Record<string, string> = {
          REFERRAL_OWN_CODE: '不能填自己的推荐码',
          REFERRAL_ALREADY_PAID: '已付过费，不能再填推荐码',
          INVALID_CODE: invalidText,
          INVALID_COUPON: invalidText,
        }
        if (both && errorCode(err) === 'REFERRAL_ALREADY_SET') {
          setBindingConflict(true)
          setOrder(null)
          setInput('')
          edit(false)
          retry((n) => n + 1)
        } else if (reasons[errorCode(err)]) setInvalid(reasons[errorCode(err)])
        else if (errorCode(err) === 'UPGRADE_NEEDS_SUPPORT') setError(upgradeSupport)
        else if (both) {
          // The code might already be bound. Never restore a pre-discount QR on an ambiguous write.
          setOrder(null)
          setError('暂时无法获取付款信息，请重试')
        } else setError('优惠码暂时无法验证，请重试')
      }
    } finally {
      if (turn === revision.current) {
        setChecking(false)
      }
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
  const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10)
  const deferred = kind === 'open' && quote?.periodStart && quote.periodStart > today
  return (
    <div className="pm-paygrid">
      <aside className="pm-sum">
        <div>
          <small>档位</small>
          <b>
            {tierName[tier]} · {seats[tier]} 人
          </b>
        </div>
        {quote && (validRenew || kind === 'upgrade' || coupon || referral) && (
          <div className="pm-calc">
            {(kind === 'upgrade' || coupon || referral) && (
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
            {validRenew && !applied && (
              <div className="pm-sl">
                <span>当前有效期至</span>
                <b>{dateLabel(e.until)}</b>
              </div>
            )}
            {applied && (
              <div className="pm-sl">
                <span>
                  好友推荐 · 第 {quote.nth} 次付费 {(100 - quote.referralPercentOff!) / 10} 折
                </span>
                <b className="minus">− ¥{money(quote.referralDiscountCents!)}</b>
              </div>
            )}
            {full && (
              <div className="pm-sl">
                <span>好友推荐</span>
                <span className="pm-tag">{quote.quotaTotal} 个名额已满</span>
              </div>
            )}
            {coupon && (
              <div className="pm-sl">
                <span>
                  优惠码 <i className="pm-code">{coupon}</i>
                  {quote.couponPercentOff != null && (
                    <em className="pm-cpx">{(100 - quote.couponPercentOff) / 10} 折</em>
                  )}
                  {referral && (
                    <button
                      className="pm-cpx"
                      aria-label="移除优惠码"
                      disabled={checking || verifying}
                      onClick={() => applyCoupon('')}
                    >
                      ×
                    </button>
                  )}
                </span>
                <b className="minus">− ¥{money(quote.discountCents)}</b>
              </div>
            )}
          </div>
        )}
        {(!coupon || editing || both) &&
          (editing || both ? (
            <>
              <form
                className={'pm-cp' + (invalid ? ' bad' : '')}
                onSubmit={(ev) => {
                  ev.preventDefault()
                  void submitCoupon()
                }}
              >
                <input
                  autoFocus={!both}
                  disabled={checking || verifying}
                  aria-label={placeholder}
                  aria-invalid={!!invalid}
                  placeholder={placeholder}
                  value={input}
                  maxLength={64}
                  onChange={(ev) => {
                    setBindingConflict(false)
                    setInput(ev.target.value)
                    setInvalid('')
                  }}
                />
                <button className={referral ? 'pm-btn sm ghost' : 'pm-btn sm'} disabled={submitDisabled}>
                  使用
                </button>
              </form>
              {invalid && (
                <p className="pm-cperr" role="alert">
                  {invalid}
                </p>
              )}
            </>
          ) : (
            <button className="pm-cpl" onClick={() => edit(true)}>
              使用优惠码
            </button>
          ))}
        {bindingConflict && (
          <p className="pm-cperr" role="alert">
            已有推荐人，不能更换
          </p>
        )}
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
                {deferred
                  ? (e.status === 'legacy_free' ? '免费期到 ' : '试用到 ') +
                    dateLabel(quote.periodStart!) +
                    '，之后一个月'
                  : validRenew
                    ? applied
                      ? '当前有效期至 ' + dateLabel(e.until) + '，顺延一个月'
                      : '在原有效期后顺延一个月'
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
              disabled={checkingCode || verifying}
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
        {!order && !error && !invalid && !rejected && <p role="status">正在获取付款信息…</p>}
        {order && hasQr && !checkingCode && (
          <>
            <div
              className={'pm-qr' + (seconds === 0 ? ' exp' : '')}
              aria-hidden={covered || undefined}
              style={covered ? { filter: 'blur(18px)', pointerEvents: 'none' } : undefined}
            >
              {alipayQrUrl ? (
                <iframe
                  src={alipayQrUrl}
                  title="支付宝付款二维码"
                  width={200}
                  height={200}
                  scrolling="no"
                  tabIndex={seconds === 0 || covered ? -1 : undefined}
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
                {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}{' '}
                后失效
              </p>
            )}
            {alipayQrUrl && seconds > 0 && (
              <a
                className="pm-btn ghost sm"
                style={covered ? { visibility: 'hidden' } : undefined}
                href={covered ? undefined : order.alipayPayUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                用电脑登录支付宝付款
              </a>
            )}
          </>
        )}
        {order && !hasQr && !checkingCode && (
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
