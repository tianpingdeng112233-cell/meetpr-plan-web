import { endedPeriod, tierName, type Entitlement } from '../../api/vip'
import { expiringPeriod } from './context'

export function VipEntry({
  entitlement: e,
  banner,
  onOpen,
}: {
  entitlement: Entitlement
  banner: boolean
  onOpen: (page: 'account' | 'pick') => void
}) {
  if (e.billingEnforced !== true || banner !== (e.status === 'expired')) return null
  if (banner) {
    const period = endedPeriod(e)
    const vip = period.label === 'VIP'
    const heading = vip ? 'VIP 已到期' : period.label + '已结束'
    return (
      <div className="vip-banner locked">
        <span>
          <strong>{heading}</strong> · 已暂停新建、发布计划和看视频
        </span>
        <button onClick={() => onOpen('pick')}>{vip ? '续费' : '开通 VIP'}</button>
      </div>
    )
  }
  const warn = e.status === 'vip' && e.daysLeft <= 7
  const urgent = expiringPeriod(e)
  const md = (e.until ?? '').split('-').slice(1).map(Number).join('/')
  return (
    <button
      className={'vip-pill' + (urgent ? ' urgent' : warn ? ' warn' : '')}
      onClick={() => onOpen(e.status === 'vip' && !warn ? 'account' : 'pick')}
    >
      {warn ? (
        <>
          VIP {md} 到期 <b>续费</b>
        </>
      ) : e.status === 'vip' ? (
        'VIP · ' + (e.tier && tierName[e.tier])
      ) : e.daysLeft === 0 ? (
        e.status === 'trial' ? '试用今天到期' : '免费期今天到期'
      ) : (
        (e.status === 'trial' ? '试用' : '免费') + ' · 剩 ' + e.daysLeft + ' 天'
      )}
    </button>
  )
}
