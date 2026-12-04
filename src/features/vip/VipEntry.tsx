import { dateLabel, endedPeriod, tierName, type Entitlement } from '../../api/vip'

export function VipEntry({
  entitlement: e,
  banner,
  onOpen,
}: {
  entitlement: Entitlement
  banner: boolean
  onOpen: (page: 'account' | 'pick') => void
}) {
  const grace = e.status === 'vip_grace'
  if (banner !== (grace || e.status === 'expired')) return null
  if (banner) {
    const period = endedPeriod(e)
    const vip = period.label === 'VIP'
    const heading = grace
      ? 'VIP 已于 ' + dateLabel(period.day) + '到期'
      : vip ? 'VIP 已到期' : period.label + '已结束'
    // graceUntil is inclusive. Format the following calendar day without consulting the client clock.
    const next =
      grace && e.graceUntil
        ? new Date(Date.parse(e.graceUntil.slice(0, 10) + 'T00:00:00Z') + 86400000).toISOString()
        : null
    return (
      <div className={'vip-banner ' + (grace ? 'grace' : 'locked')}>
        <span>
          <strong>{heading}</strong> · {grace ? dateLabel(next) + '起暂停' : '已暂停'}
          新建、发布计划和看视频
        </span>
        <button onClick={() => onOpen('pick')}>{vip ? '续费' : '开通 VIP'}</button>
      </div>
    )
  }
  const warn = e.status === 'vip' && e.daysLeft <= 7
  const md = (e.until ?? '').split('-').slice(1).map(Number).join('/')
  return (
    <button
      className={'vip-pill' + (warn ? ' warn' : '')}
      onClick={() => onOpen(e.status === 'vip' && !warn ? 'account' : 'pick')}
    >
      {warn ? (
        <>
          VIP {md} 到期 <b>续费</b>
        </>
      ) : e.status === 'vip' ? (
        'VIP · ' + (e.tier && tierName[e.tier])
      ) : (
        (e.status === 'trial' ? '试用' : '免费') + ' · 剩 ' + e.daysLeft + ' 天'
      )}
    </button>
  )
}
