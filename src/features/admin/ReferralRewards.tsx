import { useEffect, useRef, useState } from 'react'
import { ApiException } from '../../api/client'
import { exportBatch, getBatch, markPaid, payoutImage, payoutLabel, type RewardGroup } from '../../api/referral'
import { dateLabel, money, tierName } from '../../api/vip'
import { useToast } from '../referral/Shared'
import { useResource } from './useAdminResource'

const kinds = { open: '开通', renew: '续费', upgrade: '升档' }
const mask = (name: string | null) => (Array.from(name?.trim() || '')[0] ?? '') + '**'
const nameOf = ({ referrer: r }: RewardGroup) =>
  r.role === 'coach' ? r.displayName || '教练' : r.role ? '学员 ' + mask(r.displayName) : '—'
function payable(group: RewardGroup, date: string) {
  return group.rewards.filter((r) => r.status === 'pending' && r.payableOn <= date).map((r) => r.id)
}
function method(payout: RewardGroup['payout']) {
  return payout ? payoutLabel[payout.type] + ' · ' + payout.realName : ''
}
function day(value: string | null) {
  return value ? dateLabel(new Date(Date.parse(value) + 8 * 3600000).toISOString()) : '—'
}
function Scan({ group, close }: { group: RewardGroup; close: () => void }) {
  const id = group.referrer.id!
  const { data, error, retry } = useResource(id, () => payoutImage(id))
  return (
    <div className="scan">
      {error ? (
        <p role="alert">
          加载失败 <button onClick={retry}>重试</button>
        </p>
      ) : (
        data && <img className="qr" src={data.url} referrerPolicy="no-referrer" alt="收款码" />
      )}
      <div>
        <b>
          {nameOf(group)} · ¥{money(group.totalCents)}
        </b>
        {method(data)}
        <br />
        <button className="link" onClick={close}>
          收起
        </button>
      </div>
    </div>
  )
}

export default function ReferralRewards() {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [selection, select] = useState<{ section: 'current' | 'later'; id: string }>()
  const { toast, show } = useToast()
  const exportSession = useRef<string>()
  const { data, error, loading, retry } = useResource('referral', async () => {
    // Export uses the same authenticated batch refresh as the table, including token renewal.
    const session = exportSession.current
    exportSession.current = undefined
    const batch = await getBatch()
    if (session) {
      try {
        await exportBatch(batch.batchDate, session)
        show('已导出本批表格')
      } catch {
        setMessage('操作失败，请核对输入后重试')
      }
    }
    return batch
  })
  const disabled = busy || loading || error
  function download() {
    const session = localStorage.getItem('mpw.sessionId')
    if (!session) return setMessage('操作失败，请核对输入后重试')
    setMessage('')
    exportSession.current = session
    retry()
  }
  const scanningLater = selection?.section === 'later'
  const selected = data && selection && (scanningLater ? data.laterGroups : data.groups)?.find(
    (group) =>
      group.referrer.id === selection.id &&
      group.payout &&
      (scanningLater || payable(group, data.batchDate).length > 0),
  )
  useEffect(() => {
    if (!loading && !selected) select(undefined)
  }, [loading, selected])
  async function mark(id: string, pending: string[]) {
    if (disabled) return
    setBusy(true)
    setMessage('')
    try {
      await markPaid(id, pending)
      show('已标记')
      retry()
    } catch (err) {
      if (err instanceof ApiException && err.status === 409) {
        setMessage('数据已变化，请刷新后再试')
        retry()
      } else setMessage('操作失败，请核对输入后重试')
    } finally {
      setBusy(false)
    }
  }
  const groups = data?.groups.slice().sort((a, b) => Number(b.hasAttention) - Number(a.hasAttention))
  const scan = selected && !loading && !error && (
    <Scan key={selected.referrer.id} group={selected} close={() => select(undefined)} />
  )
  return (
    <div className="rf rf-admin">
      {message && <p role="alert">{message}</p>}
      {error && (
        <p role="alert">
          加载失败 <button onClick={retry}>重试</button>
        </p>
      )}
      {data && (
        <>
          <div className="kpis">
            <div>
              <small>{dateLabel(data.batchDate)}应发</small>
              <b>¥{money(data.dueCents)}</b>
            </div>
            <div>
              <small>收款人</small>
              <b>{data.payeeCount}</b>
            </div>
            <div>
              <small>之后待发</small>
              <b>¥{money(data.laterCents ?? 0)}</b>
            </div>
            <div>
              <small>名额</small>
              <b>
                {data.quota.used} / {data.quota.total}
              </b>
            </div>
            <div className="act">
              <button className="btn sm ghost" disabled={disabled} onClick={download}>
                导出本批
              </button>
            </div>
          </div>
          {groups?.length ? (
            <RewardTable
              groups={groups}
              disabled={disabled}
              onScan={(id) => select({ section: 'current', id })}
              batch={{ date: data.batchDate, mark }}
            />
          ) : (
            <div className="empty">本周没有要发的返现</div>
          )}
          {!scanningLater && scan}
          {!!data.laterGroups?.length && (
            <>
              <h2>之后待发</h2>
              <RewardTable
                groups={data.laterGroups}
                disabled={disabled}
                onScan={(id) => select({ section: 'later', id })}
              />
              {scanningLater && scan}
            </>
          )}
        </>
      )}
      {toast}
    </div>
  )
}

function RewardTable({
  groups,
  disabled,
  onScan,
  batch,
}: {
  groups: RewardGroup[]
  disabled: boolean
  onScan: (id: string) => void
  batch?: { date: string; mark: (id: string, pending: string[]) => void }
}) {
  return (
    <table>
      <thead>
        <tr>
          <th>好友</th>
          <th>付费</th>
          <th>付款日</th>
          <th className="n">实付</th>
          <th className="n">返现</th>
          <th>可发日</th>
          {batch && <th />}
        </tr>
      </thead>
      {groups.map((group) => {
        const { referrer: { id }, payout, rewards } = group
        const pending = batch ? payable(group, batch.date) : []
        const canScan = !batch || pending.length > 0
        const paid = rewards.find((r) => r.status === 'paid')
        return (
          <tbody key={id}>
            <tr className="grp">
              <td colSpan={4}>
                {nameOf(group)}
                <span>
                  {payout && id ? (
                    <button className="link" disabled={disabled || !canScan} onClick={() => onScan(id)}>
                      {method(payout)}
                      {canScan && ' · 点开扫码'}
                    </button>
                  ) : batch ? (
                    '还没传收款码，留到下一批'
                  ) : (
                    '还没传收款码'
                  )}
                </span>
              </td>
              <td className="n">¥{money(group.totalCents)}</td>
              <td />
              {batch && (
                <td className="n">
                  {payout &&
                    id &&
                    (pending.length ? (
                      <button
                        className="btn sm"
                        disabled={disabled}
                        onClick={() => void batch.mark(id, pending)}
                      >
                        标记已打款
                      </button>
                    ) : (
                      paid && <span className="paid">已打款 · {day(paid.rewardPaidAt)}</span>
                    ))}
                </td>
              )}
            </tr>
            {rewards.map((r) => (
              <tr key={r.id}>
                <td>{mask(r.coachDisplayName)}</td>
                <td>
                  第 {r.nth} 次 · {kinds[r.kind]}
                  {tierName[r.tier]}
                </td>
                <td>{day(r.paidAt)}</td>
                <td className="n">¥{money(r.paidCents)}</td>
                <td className="n">
                  <b>¥{money(r.rewardCents)}</b>
                </td>
                <td>{dateLabel(r.payableOn)}</td>
                {batch && (
                  <td className="n">
                    {r.status === 'needs_attention' ? (
                      <span className="tag gold">需人工处理</span>
                    ) : (
                      r.status === 'paid' &&
                      !!pending.length && <span className="paid">已打款 · {day(r.rewardPaidAt)}</span>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        )
      })}
    </table>
  )
}
