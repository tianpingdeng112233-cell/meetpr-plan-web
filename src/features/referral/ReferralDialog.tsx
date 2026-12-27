import { lazy, Suspense, useRef, useState, useEffect } from 'react'
import { type Referral, type Reward, payoutLabel } from '../../api/referral'
import { money, dateLabel } from '../../api/vip'
import { QrImage, InstallOptions } from '../onboarding/install'
import { Deals, Highlight, QuotaBar, Rules, useToast } from './Shared'

const Payout = lazy(() => import('./Payout'))
const Poster = lazy(() => import('./Poster'))

function status(r: Reward) {
  if (r.status === 'voided') return '已退款'
  return r.status === 'paid' ? dateLabel(r.paidOn) + '已到账' : dateLabel(r.payableOn) + '发放'
}
function RewardTable({ rewards }: { rewards: Reward[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>好友</th>
          <th>付费</th>
          <th className="n">实付</th>
          <th className="n">返现</th>
          <th>状态</th>
        </tr>
      </thead>
      <tbody>
        {rewards.map((r) => (
          <tr key={r.id}>
            <td>{r.friend}</td>
            <td>第 {r.nth} 次</td>
            <td className="n">¥{money(r.paidCents)}</td>
            <td className="n">
              <b>¥{money(r.rewardCents)}</b>
            </td>
            <td>{r.status === 'paid' ? <span className="tag ok">{status(r)}</span> : status(r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const titles = { home: '推荐返现', rules: '活动规则', poster: '二维码海报', payout: '收款方式' }
const widths = { home: 640, rules: 520, poster: 460, payout: 440 }
type Props = {
  data: Referral
  onChange: (data: Referral) => void
} & (
  | { close: () => void; student?: never; desktop?: never; saving?: never; onSaving?: never }
  | { student: boolean; desktop: boolean; close?: never; saving: boolean; onSaving: (value: boolean) => void }
)
export default function ReferralDialog({
  data,
  close,
  onChange,
  student = false,
  desktop,
  saving: pageSaving,
  onSaving,
}: Props) {
  const [dialogSaving, setDialogSaving] = useState(false)
  const saving = pageSaving ?? dialogSaving
  const mobile = !close && !desktop
  const [install, setInstall] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, go] = useState<keyof typeof titles>('home')
  const { copy, toast, show } = useToast()
  useEffect(() => {
    dialog.current?.showModal?.()
  }, [])
  const { rewards, payout, totals, quota } = data
  const has = rewards.length > 0
  const actions = (
    <div className={mobile ? 'm-acts' : 'rf-acts'}>
      <button className="btn sm" onClick={() => copy(data.link!, '链接已复制')}>
        复制链接
      </button>
      <button className="btn sm ghost" onClick={() => go('poster')}>
        {mobile ? '保存海报' : '二维码海报'}
      </button>
      <button className="btn sm ghost" onClick={() => copy(data.code!, '推荐码已复制')}>
        复制推荐码
      </button>
    </div>
  )
  const payment = (
    <div className={mobile ? 'payrow' : 'pay'}>
      {payout ? (
        <>
          <span>收款方式</span>
          <b>
            {payoutLabel[payout.type]} · {payout.nameInitial}*
          </b>
          <button className="link" onClick={() => go('payout')}>
            修改
          </button>
        </>
      ) : (
        <>
          <span>还没传收款码</span>
          <button className="btn sm" onClick={() => go('payout')}>
            确认收款方式
          </button>
        </>
      )}
    </div>
  )
  const code = (
    <>
      <small className="l">我的推荐码</small>
      <div className="rf-code">{data.code}</div>
    </>
  )
  const qr = (
    <div className="qr" style={mobile && !has ? { width: 104, height: 104 } : undefined}>
      <QrImage value={data.link!} label="推荐二维码" margin={0} />
    </div>
  )
  const subpage = (
    <>
      <Suspense fallback={null}>
        {page === 'poster' && <Poster data={data} saved={() => show('图片已保存')} />}
        {page === 'payout' && (
          <Payout
            onSaving={onSaving ?? setDialogSaving}
            editing={!!payout}
            saved={(type, nameInitial) => {
              onChange({ ...data, payout: { type, nameInitial } })
              go('home')
              show('已保存')
            }}
          />
        )}
      </Suspense>
      {page === 'rules' && <Rules total={quota.total} />}
    </>
  )
  const back = page !== 'home' && (
    <button className="x" disabled={saving} aria-label="返回" onClick={() => go('home')}>
      ‹
    </button>
  )
  const history = mobile ? (
    <>
      <div className="m-nums">
        <div>
          <small>待发放</small>
          <b>¥{money(totals.pendingCents)}</b>
        </div>
        <div>
          <small>已到账</small>
          <b>¥{money(totals.paidCents)}</b>
        </div>
      </div>
      <div style={{ marginTop: 8 }}>
        {rewards.map((r) => (
          <div className="m-row" key={r.id}>
            <div>
              {r.friend} · 第 {r.nth} 次付费<span>{status(r)}</span>
            </div>
            <b>¥{money(r.rewardCents)}</b>
          </div>
        ))}
      </div>
    </>
  ) : (
    <>
      <div className="n">
        <small>待发放</small>
        <b>
          <em>¥</em>
          {money(totals.pendingCents)}
        </b>
      </div>
      <div className="n">
        <small>已到账</small>
        <b>
          <em>¥</em>
          {money(totals.paidCents)}
        </b>
      </div>
    </>
  )
  // Keep the action and payout buttons mounted when the layout changes.
  const home = (
    <>
      <div className={mobile ? 'm-code' : 'rf-top'}>
        <div>
          {code}
          {mobile && qr}
          {actions}
        </div>
        {!mobile && qr}
      </div>
      {data.enabled && !has && !mobile && (
        <>
          <Highlight />
          <Deals />
        </>
      )}
      {data.enabled && <QuotaBar mobile={mobile} quota={quota} />}
      {data.enabled && !has && mobile && <Highlight />}
      {has ? (
        <>
          <div className={mobile ? undefined : 'rf-h'}>
            {history}
            {payment}
          </div>
          {!mobile && <RewardTable rewards={rewards} />}
        </>
      ) : (
        <div className="empty">教练付费后，返现记在这里</div>
      )}
      {!mobile && (
        <div className="foot">
          <button onClick={() => go('rules')}>活动规则</button>
        </div>
      )}
    </>
  )
  if (!close)
    return (
      <>
        <div className="wcard mine" style={desktop ? { width: widths[page] } : undefined}>
          {page !== 'home' ? (
            <>
              <div className="subhead">
                {back}
                <h2>{titles[page]}</h2>
              </div>
              {subpage}
            </>
          ) : (
            <>
              {home}
              <div className="bottom">
                {!student && desktop ? (
                  <a className="btn" href="/coach">
                    进入工作台
                  </a>
                ) : (
                  <div className="payrow">
                    {student ? (
                      <>
                        <span>用同一个账号登录 App</span>
                        <button className="link" aria-expanded={install} onClick={() => setInstall(!install)}>
                          下载 App
                        </button>
                      </>
                    ) : (
                      <>
                        <span>用电脑打开 app.meetpr.cn 开始排计划</span>
                        <button className="link" onClick={() => copy('https://app.meetpr.cn', '网址已复制')}>
                          复制网址
                        </button>
                      </>
                    )}
                  </div>
                )}
                {install && (
                  <div className="rf-install">
                    <InstallOptions />
                  </div>
                )}
                {mobile && (
                  <a className="alt" href="/referral">
                    活动详情
                  </a>
                )}
              </div>
            </>
          )}
        </div>
        {toast}
      </>
    )
  return (
    <dialog
      ref={dialog}
      className="rf rf-dialog"
      style={{ width: widths[page] }}
      aria-label={titles[page]}
      onCancel={(e) => {
        e.preventDefault()
        if (!saving) close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        {back}
        <h3>{titles[page]}</h3>
        <button className="x" disabled={saving} aria-label="关闭" onClick={close}>
          ×
        </button>
      </header>
      {subpage}
      {page === 'home' && home}
      {toast}
    </dialog>
  )
}
