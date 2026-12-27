import { lazy, useEffect, useState } from 'react'
import { myReferral, type Referral } from '../../api/referral'
import { money } from '../../api/vip'
import { ReferralBoundary } from './ReferralBoundary'
import { maxRewardCents } from './offer'
import './entry.css'

// React.lazy caches a rejected import. Give each opening a fresh attempt.
const loadDialog = () => lazy(() => import('./ReferralDialog'))

export default function ReferralEntry() {
  const [data, setData] = useState<Referral>()
  const [Dialog, setDialog] = useState<ReturnType<typeof loadDialog>>()
  const close = () => setDialog(undefined)
  useEffect(() => {
    let active = true
    void myReferral().then(
      (value) => {
        if (active) setData(value)
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [])
  if (!data?.visible) return null
  const due = data.totals.pendingCents
  return (
    <>
      <button className="rf-entry" onClick={() => setDialog(loadDialog)}>
        <em>¥</em>推荐返现<u>{due > 0 ? '待发放 ¥' + money(due) : '每位最高 ¥' + money(maxRewardCents)}</u>
      </button>
      {Dialog && (
        <ReferralBoundary onFailure={close}>
          <Dialog data={data} onChange={setData} close={close} />
        </ReferralBoundary>
      )}
    </>
  )
}
