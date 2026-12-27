import { useEffect, useState } from 'react'
import { getCampaign, type Campaign as Detail } from '../../api/referral'
import { LoadFailure, ReferralPage, Timeline, useAccount } from './Phone'
import { Deals, Highlight, QuotaBar, Rules } from './Shared'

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
  const login = (!user || data?.enabled === false) && (
    <a className="btn sm ghost" href="/referral/me">
      登录
    </a>
  )
  const workspace = !!user && user.role !== 'coached_student' && user.role !== 'self_train_student'
  if (failed) return <LoadFailure tools={login} workspace={workspace} retry={() => retry((n) => n + 1)} />
  if (!data) return null
  if (!data.enabled)
    return (
      <ReferralPage tools={login} workspace={workspace}>
        {(desktop) => (
          <>
            <p className="rf-notice">活动暂未开放</p>
            {!desktop && (
              <a className="alt" href="/referral/me">
                登录
              </a>
            )}
          </>
        )}
      </ReferralPage>
    )
  const { total } = data.quota
  return (
    <ReferralPage tools={login} workspace={workspace}>
      <div className="w2 campaign">
        <div className="wl">
          <div className="k2">上线限时 · 前 {total} 位</div>
          <h1 className="h">
            教练享专属折扣，
            <br />
            你享现金返现
          </h1>
          <Highlight />
        </div>
        <div className="wr">
          <Deals />
          <Timeline
            steps={[
              ['获取你的推荐码', ''],
              ['把链接发给教练', ''],
              ['教练付费后，返现打到你的收款码', ''],
            ]}
          />
          <QuotaBar mobile quota={data.quota} />
        </div>
        <div className="wa">
          <a href="/referral/me" className="btn block big">
            {user ? '看' : '获取'}我的推荐码
          </a>
        </div>
      </div>
      <div className="wrules">
        <div className="cut" />
        <b>活动规则</b>
        <Rules total={total} />
      </div>
    </ReferralPage>
  )
}
