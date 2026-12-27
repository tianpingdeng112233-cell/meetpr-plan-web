import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import { getAdminUsers, type AdminUser } from '../../api/admin'
import { money, tierName, type Entitlement, type PaymentRow } from '../../api/vip'
import { useResource } from './useAdminResource'
import './vip-admin.css'

const ReferralRewards = lazy(() => import('./ReferralRewards'))

interface Grant {
  vip_tier: keyof typeof tierName | null
  vip_student_limit: number | null
  vip_until: string | null
  trial_until: string | null
  legacy_free_until: string | null
}
interface Detail {
  entitlement: Grant | null
  resolved: Pick<Entitlement, 'status' | 'studentLimit' | 'until'>
  events: { id: string; created_at: string; kind: string; note: string | null }[]
}
interface Coupon {
  id: string
  code: string
  percent_off: number
  valid_from: string
  valid_until: string
  max_uses: number | null
  disabled_at: string | null
}
interface AdminOrder extends PaymentRow {
  coach_user_id: string
  out_trade_no: string
  created_at: string
  refund_note?: string
}
const statusNames = {
  vip: 'VIP 有效',
  trial: '试用',
  legacy_free: '免费月',
  expired: '已到期',
}
const orderStatus: Record<string, string> = {
  pending: '待付款',
  paid: '已付款',
  closed: '已关闭',
  refunded: '已退款',
}
const endpoint = (id: string) => '/admin/coaches/' + encodeURIComponent(id) + '/entitlement'
const value = (form: FormData, name: string) => String(form.get(name) ?? '').trim()
function useWrite() {
  const lock = useRef(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('')
  const run = async (write: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setMessage('')
    try {
      await write()
      setMessage('已保存')
    } catch {
      setMessage('操作失败，请核对输入后重试')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { busy, run, message, clearMessage: () => setMessage(''), isPending: () => lock.current }
}
function Retry({ retry }: { retry: () => void }) {
  return (
    <p role="alert">
      加载失败{' '}
      <button className="admin-secondary" onClick={retry}>
        重试
      </button>
    </p>
  )
}
function CoachSelect({
  coaches,
  id,
  select,
  all,
}: {
  coaches: AdminUser[]
  id: string
  select: (id: string) => void
  all?: boolean
}) {
  return (
    <label>
      教练
      <select value={id} onChange={(ev) => select(ev.target.value)}>
        <option value="">{all ? '全部教练' : '选择教练'}</option>
        {coaches.map((c) => (
          <option key={c.id} value={c.id}>
            {c.displayName || c.id}
            {c.phone && ' · ' + c.phone}
          </option>
        ))}
      </select>
    </label>
  )
}
function GrantForm({ id, detail, reload }: { id: string; detail: Detail; reload: () => void }) {
  const current = detail.entitlement
  const [tier, setTier] = useState(current?.vip_tier ?? '')
  const write = useWrite()
  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    const form = new FormData(ev.currentTarget)
    const body: Partial<Grant> & { note: string } = { note: value(form, 'note') }
    const nextTier = (tier || null) as Grant['vip_tier']
    if (nextTier !== (current?.vip_tier ?? null)) body.vip_tier = nextTier
    if (
      tier === 'custom' &&
      (current?.vip_tier !== tier || current.vip_student_limit !== Number(form.get('seats')))
    )
      body.vip_student_limit = Number(form.get('seats'))
    for (const [key, input] of [
      ['vip_until', 'until'],
      ['trial_until', 'trial'],
      ['legacy_free_until', 'legacy'],
    ] as const) {
      const next = value(form, input) || null
      if (next !== (current?.[key]?.slice(0, 10) ?? null)) body[key] = next
    }
    if (Object.keys(body).length === 1) return
    if (body.note)
      void write.run(async () => {
        await api.put(endpoint(id), body)
        reload()
      })
  }
  return (
    <>
      <p>
        当前权益 · {statusNames[detail.resolved.status]}
        {detail.resolved.until && ' · 至 ' + detail.resolved.until.slice(0, 10)}
        {detail.resolved.studentLimit && ' · ' + detail.resolved.studentLimit + ' 人'}
      </p>
      <form onSubmit={submit}>
        <fieldset disabled={write.busy}>
          <label>
            VIP 档位
            <select value={tier} onChange={(ev) => setTier(ev.target.value)}>
              <option value="">无 VIP</option>
              {Object.entries(tierName).map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {tier === 'custom' && (
            <label>
              定制人数
              <input
                required
                name="seats"
                type="number"
                min="51"
                max="500"
                defaultValue={current?.vip_student_limit ?? 51}
              />
            </label>
          )}
          <label>
            VIP 有效期至
            <input
              type="date"
              name="until"
              required={!!tier}
              disabled={!tier}
              defaultValue={current?.vip_until?.slice(0, 10)}
            />
          </label>
          <label>
            试用至
            <input type="date" name="trial" defaultValue={current?.trial_until?.slice(0, 10)} />
          </label>
          <label>
            免费期至
            <input type="date" name="legacy" defaultValue={current?.legacy_free_until?.slice(0, 10)} />
          </label>
          <label>
            变更备注
            <input name="note" required pattern=".*\S.*" />
          </label>
          <button className="admin-primary">保存权益</button>
        </fieldset>
      </form>
      <p role="status">{write.message}</p>
      <h3>权益变更记录</h3>
      <table>
        <thead>
          <tr>
            <th>日期</th>
            <th>操作</th>
            <th>备注</th>
          </tr>
        </thead>
        <tbody>
          {detail.events.map((event) => (
            <tr key={event.id}>
              <td>{event.created_at.slice(0, 10)}</td>
              <td>{event.kind}</td>
              <td>{event.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
function Entitlements({
  coaches,
  id,
  select,
}: {
  coaches: AdminUser[]
  id: string
  select: (id: string) => void
}) {
  const detail = useResource(id || null, () => api.get<Detail>(endpoint(id)))
  return (
    <>
      <CoachSelect coaches={coaches} id={id} select={select} />
      {detail.error ? (
        <Retry retry={detail.retry} />
      ) : detail.data ? (
        <GrantForm key={id + detail.updatedAt?.getTime()} detail={detail.data} id={id} reload={detail.retry} />
      ) : (
        id && '正在加载…'
      )}
    </>
  )
}
function Pager({ offset, length, go }: { offset: number; length: number; go: (n: number) => void }) {
  if (!offset && length < 100) return null
  return (
    <div className="vip-admin-actions">
      <button className="admin-secondary" disabled={!offset} onClick={() => go(offset - 100)}>
        上一页
      </button>
      <button className="admin-secondary" disabled={length < 100} onClick={() => go(offset + 100)}>
        下一页
      </button>
    </div>
  )
}
function Coupons() {
  const [offset, go] = useState(0)
  const list = useResource('coupons:' + offset, () =>
    api.get<{ coupons: Coupon[] }>('/admin/vip/coupons?offset=' + offset),
  )
  const write = useWrite()
  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    const element = ev.currentTarget,
      form = new FormData(element)
    const code = value(form, 'code').toUpperCase()
    void write.run(async () => {
      await api.post('/admin/vip/coupons', {
        ...(code && { code }),
        percent_off: Number(form.get('percent')),
        valid_from: value(form, 'from'),
        valid_until: value(form, 'until'),
        max_uses: value(form, 'max') ? Number(form.get('max')) : null,
        note: value(form, 'note') || null,
      })
      element.reset()
      go(0)
      list.retry()
    })
  }
  return (
    <>
      <form onSubmit={submit}>
        <fieldset disabled={write.busy}>
          <label>
            优惠码
            <input name="code" placeholder="留空自动生成" pattern="[A-Za-z0-9]{1,64}" maxLength={64} />
          </label>
          <label>
            减免百分比
            <input name="percent" required type="number" min="1" max="99" />
          </label>
          <label>
            开始日期
            <input name="from" type="date" required />
          </label>
          <label>
            结束日期
            <input name="until" type="date" required />
          </label>
          <label>
            总次数上限
            <input name="max" type="number" min="1" placeholder="不限" />
          </label>
          <label>
            备注
            <input name="note" maxLength={500} />
          </label>
          <button className="admin-primary">生成优惠码</button>
        </fieldset>
      </form>
      <p role="status">{write.message}</p>
      {list.error ? (
        <Retry retry={list.retry} />
      ) : (
        <table>
          <thead>
            <tr>
              <th>优惠码</th>
              <th>减免</th>
              <th>有效期</th>
              <th>总次数上限</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {list.data?.coupons.map((c) => (
              <tr key={c.id}>
                <td>{c.code}</td>
                <td>{c.percent_off}%</td>
                <td>
                  {c.valid_from.slice(0, 10)} 至 {c.valid_until.slice(0, 10)}
                </td>
                <td>{c.max_uses ?? '不限'}</td>
                <td>
                  {c.disabled_at ? (
                    '已停用'
                  ) : (
                    <button
                      className="admin-secondary"
                      disabled={write.busy}
                      onClick={() =>
                        void write.run(async () => {
                          await api.post('/admin/vip/coupons/' + c.id + '/disable')
                          list.retry()
                        })
                      }
                    >
                      停用
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager offset={offset} length={list.data?.coupons.length ?? 0} go={go} />
    </>
  )
}
function orderAmount(order: AdminOrder) {
  return '¥' + money(order.payable_cents) + ' · ' + (order.channel === 'wechat' ? '微信支付' : '支付宝')
}
function RefundDialog({
  order,
  trigger,
  coach,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  order: AdminOrder
  trigger: HTMLButtonElement
  coach: string
  busy: boolean
  error: string
  onCancel: () => void
  onConfirm: (note: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [note, setNote] = useState('')
  function showDialog() {
    const element = dialog.current
    if (!element?.isConnected) return
    if (!element.open) {
      if (typeof element.showModal === 'function') element.showModal()
      else element.open = true
    }
    input.current?.focus()
  }
  useEffect(() => {
    showDialog()
    return () => {
      if (trigger.isConnected) trigger.focus()
    }
  }, [trigger])
  return (
    <dialog
      ref={dialog}
      className="admin-review-dialog refund-dialog"
      aria-modal="true"
      aria-labelledby="refund-title"
      aria-describedby="refund-description"
      closedby={busy ? 'none' : 'closerequest'}
      onCancel={(ev) => {
        ev.preventDefault()
        onCancel()
      }}
      // 正常取消和成功会卸载弹窗。连续 Esc 强制关闭尚在提交的弹窗时恢复它。
      onClose={showDialog}
    >
      <h2 id="refund-title">标记已退款</h2>
      <dl>
        <dt>教练</dt><dd>{coach}</dd>
        <dt>金额</dt><dd>{orderAmount(order)}</dd>
        <dt>订单号</dt><dd>{order.out_trade_no}</dd>
      </dl>
      <p id="refund-description">请先在商户后台原路退款。这里只改订单状态，权益需单独修改。</p>
      <form
        onSubmit={(ev) => {
          ev.preventDefault()
          if (note.trim()) onConfirm(note.trim())
        }}
      >
        <label>
          退款备注
          <input
            ref={input}
            name="note"
            aria-label="退款备注"
            value={note}
            onChange={(ev) => setNote(ev.target.value)}
            required
            maxLength={1000}
            disabled={busy}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button className="admin-secondary" type="button" disabled={busy} onClick={onCancel}>
            取消
          </button>
          <button className="admin-primary" disabled={busy || !note.trim()}>
            确认标记
          </button>
        </footer>
      </form>
    </dialog>
  )
}
function Orders({ coaches, edit }: { coaches: AdminUser[]; edit: (id: string) => void }) {
  const [coach, select] = useState(''),
    [status, setStatus] = useState(''),
    [offset, go] = useState(0)
  const [target, setTarget] = useState<{ order: AdminOrder; trigger: HTMLButtonElement } | null>(null)
  const coachName = (id: string) => coaches.find((c) => c.id === id)?.displayName || id
  const query = new URLSearchParams({
    offset: String(offset),
    ...(coach && { coach_user_id: coach }),
    ...(status && { status }),
  })
  const list = useResource(query.toString(), () => api.get<{ orders: AdminOrder[] }>('/admin/vip/orders?' + query))
  const write = useWrite()
  return (
    <>
      <div className="vip-admin-actions">
        <CoachSelect
          coaches={coaches}
          id={coach}
          all
          select={(id) => {
            select(id)
            go(0)
            setTarget(null)
          }}
        />
        <label>
          状态
          <select
            value={status}
            onChange={(ev) => {
              setStatus(ev.target.value)
              go(0)
              setTarget(null)
            }}
          >
            <option value="">全部</option>
            {Object.entries(orderStatus).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      {list.error ? (
        <Retry retry={list.retry} />
      ) : (
        <table>
          <thead>
            <tr>
              <th>订单号 / 教练</th>
              <th>档位</th>
              <th>金额 / 方式</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {list.data?.orders.map((o) => (
              <tr key={o.id}>
                <td>
                  {o.out_trade_no}
                  <br />
                  {coachName(o.coach_user_id)}
                </td>
                <td>{tierName[o.tier]}</td>
                <td>{orderAmount(o)}</td>
                <td>
                  {orderStatus[o.status]}
                  {o.needs_refund && ' · 待退款'}
                  {o.refund_note && <p>{o.refund_note}</p>}
                </td>
                <td>
                  {o.status === 'paid' && (
                    <button
                      disabled={write.busy}
                      className="admin-secondary"
                      onClick={(ev) => {
                        write.clearMessage()
                        setTarget({ order: o, trigger: ev.currentTarget })
                      }}
                    >
                      标记已退款
                    </button>
                  )}{' '}
                  <button className="admin-secondary" onClick={() => edit(o.coach_user_id)}>
                    查看权益
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {target && (
        <RefundDialog
          order={target.order}
          trigger={target.trigger}
          coach={coachName(target.order.coach_user_id)}
          busy={write.busy}
          error={write.message}
          onCancel={() => {
            if (write.isPending()) return
            write.clearMessage()
            setTarget(null)
          }}
          onConfirm={(note) => {
            void write.run(async () => {
              await api.post('/admin/vip/orders/' + target.order.id + '/refund', { note })
              setTarget(null)
              list.retry()
            })
          }}
        />
      )}
      {!target && <p role="status">{write.message}</p>}
      <Pager
        offset={offset}
        length={list.data?.orders.length ?? 0}
        go={(n) => {
          go(n)
          setTarget(null)
        }}
      />
    </>
  )
}
export function VipPage() {
  const [tab, setTab] = useState('教练权益'),
    [coach, select] = useState('')
  const users = useResource('vip-coaches', getAdminUsers)
  const coaches = users.data?.users.filter((u) => u.role === 'coach') ?? []
  return (
    <section className="vip-admin">
      <h1 className="text-[26px] font-bold">VIP</h1>
      <div className="vip-admin-actions">
        {['教练权益', '优惠码', '订单', '返现'].map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            className={tab === name ? 'admin-primary' : 'admin-secondary'}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <section className={tab === '返现' ? 'referral-batch' : 'rounded-[10px] border border-border bg-s1 p-5'}>
        {tab !== '返现' && <h2>{tab}</h2>}
        {users.error && tab !== '优惠码' && tab !== '返现' && <Retry retry={users.retry} />}
        {tab === '返现' ? (
          <Suspense fallback={null}><ReferralRewards /></Suspense>
        ) : tab === '教练权益' ? (
          <Entitlements coaches={coaches} id={coach} select={select} />
        ) : tab === '优惠码' ? (
          <Coupons />
        ) : (
          <Orders
            coaches={coaches}
            edit={(id) => {
              select(id)
              setTab('教练权益')
            }}
          />
        )}
      </section>
    </section>
  )
}
