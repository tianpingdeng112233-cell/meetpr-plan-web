import { useEffect, useRef, useState } from 'react'
import { copyText } from '../onboarding/install'
import type { Quota } from '../../api/referral'
import { money, topTierListCents } from '../../api/vip'
import { maxRewardCents } from './offer'
import './referral.css'

export function QuotaBar({ quota, mobile = false }: { quota: Quota; mobile?: boolean }) {
  const { total, left } = quota
  return (
    <div className={mobile ? 'left' : 'quota'}>
      <span>
        还剩 <b>{left}</b> 个名额
      </span>
      <span className="meter">
        <i style={{ width: (total ? ((total - left) * 100) / total : 100) + '%' }} />
      </span>
      <span>共 {total}</span>
    </div>
  )
}
export function Highlight() {
  return (
    <div className="cash">
      <p className="lead2">
        教练首次付费起，连续 3 次付费，
        <br />
        你每次得实付金额的 <em>10%</em> 返现
      </p>
    </div>
  )
}
export function Deals() {
  return (
    <div className="deal">
      {[
        ['教练首月', '免费'],
        ['次月', '8 折'],
        ['第三个月', '9 折'],
      ].map(([when, offer]) => (
        <div key={when}>
          <small>{when}</small>
          <b>{offer}</b>
        </div>
      ))}
    </div>
  )
}
export function Rules({ total }: { total: number }) {
  return (
    <ol className="rules">
      <li>首月免费：每个账号免费试用 30 天。</li>
      <li>
        首次付款前接受推荐的教练，次月（第 1 次付费）8 折，第三个月（第 2 次付费）9 折，之后按原价。升档也算一次付费。
      </li>
      <li>
        限前 {total} 位受邀付费的教练，以付款成功的先后为准，满 {total} 位即结束。优惠以教练付款时的活动状态为准。
      </li>
      <li>
        教练首次付费起，连续 3 次付费，推荐人每次得实付金额的 10% 返现。每笔付款满 14 天后的周三，发到你上传的收款码。
      </li>
      <li>
        每位最高奖励 ¥{money(maxRewardCents)}，按教练选择最高档 ¥{topTierListCents / 100}{' '}
        月套餐、连续实付满三个月计算，实际返现以教练实付金额为准。退款的订单不计返现。
      </li>
      <li>推荐折扣可以和优惠码一起用，先算推荐折扣，再算优惠码。</li>
    </ol>
  )
}
export function useToast() {
  const [message, setMessage] = useState('')
  const timer = useRef<number>()
  useEffect(() => () => clearTimeout(timer.current), [])
  function show(text: string) {
    setMessage(text)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(''), 1400)
  }
  function copy(value: string, text: string) {
    void copyText(value).then(
      () => show(text),
      () => show('请求失败，请重试'),
    )
  }
  return {
    show,
    copy,
    toast: (
      <div role="status" className={'rf-toast' + (message ? ' on' : '')}>
        {message}
      </div>
    ),
  }
}
