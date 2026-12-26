import { useEffect, useState } from 'react'
import { getCampaign, type Campaign as Detail } from '../../api/referral'
import { LoadFailure, Phone, Timeline, useAccount } from './Phone'
import { Deals, QuotaBar, Rules } from './Shared'

export default function Campaign() {
  const { user } = useAccount()
  const [data, setData] = useState<Detail>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    setFailed(false)
    void getCampaign().then(
      (value) => {
        if (active) setData(value)
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [attempt])
  if (failed) return <LoadFailure retry={() => retry((n) => n + 1)} />
  if (!data) return null
  if (!data.enabled)
    return (
      <Phone>
        <p className="rf-notice">活动暂未开放</p>
        <a className="alt" href="/referral/me">
          登录
        </a>
      </Phone>
    )
  const { total } = data.quota
  return (
    <Phone>
      <div className="k2">上线限时 · 前 {total} 位</div>
      <h1 className="h" style={{ marginTop: 6, fontSize: 27 }}>
        推荐教练用 MeetPR，
        <br />
        他付费，你拿 10%
      </h1>
      <Deals campaign />
      <Timeline
        margin={14}
        steps={[
          ['拿到你的推荐码', ''],
          ['把链接发给教练', ''],
          ['教练付费，返现打到你的收款码', ''],
        ]}
      />
      <QuotaBar mobile quota={data.quota} />
      <a href="/referral/me" className="btn block" style={{ marginTop: 20 }}>
        {user ? '看' : '拿'}我的推荐码
      </a>
      <div className="cut" />
      <b style={{ fontSize: 15 }}>活动规则</b>
      <Rules total={total} />
    </Phone>
  )
}
