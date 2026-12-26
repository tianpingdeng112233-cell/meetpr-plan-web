import { useEffect, useRef, useState } from 'react'
import { copyText } from '../onboarding/install'
import type { Quota } from '../../api/referral'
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
export function Deals({ campaign = false }: { campaign?: boolean }) {
  const friend = campaign ? '教练' : '好友'
  return (
    <div className="deal">
      <div>
        <small>{friend}第 1 次付费</small>
        <b>8 折</b>
      </div>
      <div>
        <small>{friend}第 2 次付费</small>
        <b>9 折</b>
      </div>
      <div className="me">
        <small>{campaign ? '你得' : '我得好友'}前 3 次实付的</small>
        <b>10%</b>
      </div>
    </div>
  )
}
export function Rules({ total }: { total: number }) {
  return (
    <ol className="rules">
      <li>每个账号免费试用 30 天。</li>
      <li>首次付款前接受推荐的教练，第 1 次付费 8 折，第 2 次付费 9 折，之后按原价。升档也算一次付费。</li>
      <li>
        限前 {total} 位受邀付费的教练，以付款成功的先后为准，满 {total} 位即结束。
      </li>
      <li>推荐人得好友前 3 次实付金额的 10%。每笔付款满 14 天后的周三，发到你上传的收款码。</li>
      <li>退款的订单不计返现。</li>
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
