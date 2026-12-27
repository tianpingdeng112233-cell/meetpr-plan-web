import { useEffect, useRef, useState } from 'react'
import { getInvite, type Invite } from '../../api/referral'
import { getEntitlement, submitVipCode, dateLabel, errorCode } from '../../api/vip'
import { coachSelfSignup } from '../../api/coachSignupConfig'
import { ApiException } from '../../api/client'
import { CoachAccessPage } from '../auth/CoachAccessPage'
import { CoachLoginPage } from '../auth/CoachLoginPage'
import { confirmLoginTerms, consentSession } from '../auth/consent'
import type { AuthUser } from '../../api/types'
import { AccessCard, ReferralPage, Timeline, useAccount } from './Phone'
import { QuotaBar, useToast } from './Shared'

const rejection: Record<string, string> = {
  REFERRAL_OWN_CODE: '不能接受自己的推荐',
  REFERRAL_ALREADY_SET: '已有推荐人，不能更换',
  REFERRAL_ALREADY_PAID: '已付过费，不能再接受推荐',
}
type Decision = { outcome: 'ordinary' } | { outcome: 'accepted' | 'rejected'; title: string }
type Result = { title: string; trial: string | null; outcome: Decision['outcome'] }
type Page = 'claim' | 'login' | 'register' | 'busy' | 'retry'

export default function Claim({ code }: { code: string }) {
  const [busy, setBusy] = useState(false)
  const [invite, setInvite] = useState<Invite>()
  const [page, go] = useState<Page>('claim')
  // Leaving for /coach/register drops the code, so only an explicit "off" does that.
  const [signup, setSignup] = useState<boolean | null>()
  const [result, finish] = useState<Result>()
  const { user, setUser, logout } = useAccount()
  const { copy, toast } = useToast()
  const pending = useRef<{ session: string; decision?: Decision }>()
  const presentedSession = consentSession()
  function resetClaim() {
    pending.current = undefined
    finish(undefined)
    go('claim')
  }
  useEffect(() => {
    const sync = () => {
      if (pending.current && pending.current.session !== consentSession()) resetClaim()
    }
    window.addEventListener('storage', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      pending.current = undefined
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [])
  useEffect(() => {
    let active = true
    void getInvite(code).then(
      (value) => {
        if (active) setInvite(value)
      },
      () => {
        if (active) setInvite({ valid: false, quota: null, referrerName: null })
      },
    )
    void coachSelfSignup().then((enabled) => {
      if (active) setSignup(enabled)
    })
    return () => {
      active = false
    }
  }, [code])
  if (!invite || signup === undefined) return null
  const name = invite.referrerName || '你的朋友'
  const offered = invite.valid && invite.quota.left > 0
  async function confirm(): Promise<Decision> {
    if (invite?.valid) {
      try {
        const response = await submitVipCode(code, 'link')
        if (offered && response.type === 'referral')
          return { outcome: 'accepted', title: '已接受' + (response.referrerName || name) + '的推荐' }
      } catch (error) {
        if (error instanceof ApiException && error.status === 401) throw error
        const reason = errorCode(error)
        if (offered && rejection[reason]) return { outcome: 'rejected', title: rejection[reason] }
        if (offered && reason !== 'INVALID_CODE') throw error
      }
    }
    return { outcome: 'ordinary' }
  }
  async function accept(session: string | null) {
    if (!session || session !== consentSession()) return resetClaim()
    const attempt = (pending.current ??= { session })
    function current() {
      if (pending.current !== attempt) return false
      if (attempt.session === consentSession()) return true
      resetClaim()
      return false
    }
    if (!current()) return
    go('busy')
    try {
      // Once confirmed, a retry only needs the entitlement, never another write.
      const decision = (attempt.decision ??= await confirm())
      if (!current()) return
      const e = await getEntitlement()
      if (!current()) return
      const free = e.status === 'trial' || e.status === 'legacy_free'
      const title = decision.outcome === 'ordinary' ? (free ? '试用已开始' : '登录成功') : decision.title
      finish({ title, trial: free ? e.until : null, outcome: decision.outcome })
    } catch (error) {
      if (pending.current !== attempt) return
      // A failed refresh clears tokens before the client reports the original 401.
      if (
        error instanceof ApiException &&
        error.status === 401 &&
        (consentSession() === session || !localStorage.getItem('mpw.sessionId'))
      ) {
        pending.current = undefined
        logout()
        go('login')
      } else if (current()) go('retry')
    }
  }
  function onLogin(account: AuthUser) {
    if (account.role !== 'coach') {
      logout()
      go('login')
      return
    }
    confirmLoginTerms()
    setUser(account)
    void accept(consentSession())
  }
  function start(mode: 'login' | 'register') {
    if (user?.role === 'coach') void accept(presentedSession)
    else go(mode)
  }
  if (page === 'login' || page === 'register') {
    const registering = page === 'register'
    return (
      <AccessCard>
        <div className="claim-title">
          <button className="x" disabled={busy} onClick={() => go('claim')} aria-label="返回">
            ‹
          </button>
          <b>{registering ? '注册' : '登录'}</b>
        </div>
        {registering ? (
          <CoachAccessPage onBusy={setBusy} purpose="register" embedded={go} onLogin={onLogin} />
        ) : (
          <CoachLoginPage
            onBusy={setBusy}
            embedded="coach"
            switchMode={go}
            smsEnabled={signup === true}
            onLogin={onLogin}
          />
        )}
        {signup === false ? (
          <a className="alt" href="/coach/register">
            注册
          </a>
        ) : (
          <button className="alt" disabled={busy} onClick={() => go(registering ? 'login' : 'register')}>
            {registering ? '登录' : '注册'}
          </button>
        )}
      </AccessCard>
    )
  }
  const startLabel = offered ? '接受推荐，开始试用' : '开始试用'
  const deal: [string, string][] = [
    ['次月', '8 折'],
    ['第三个月', '9 折'],
  ]
  const regular: [string, string][] = [['之后', '原价']]
  if (result) {
    const steps: [string, string][] = []
    if (result.trial) steps.push(['首月，到 ' + dateLabel(result.trial), '免费'])
    if (result.outcome === 'accepted') steps.push(...deal)
    else if (result.outcome === 'ordinary') steps.push(...regular)
    return (
      <ReferralPage>
        {(desktop) => (
          <>
            <div className="w2 claim result">
              <div className="wl">
                <div className="done">{result.outcome !== 'rejected' && '✓'}</div>
                <h1 className="h">{result.title}</h1>
              </div>
              {!!steps.length && (
                <div className="wr">
                  <Timeline steps={steps} />
                </div>
              )}
              <div className="wa">
                {desktop ? (
                  <a className="btn big" href="/coach">
                    进入工作台
                  </a>
                ) : (
                  <>
                    <div className="url">
                      <small className="l">用电脑打开，开始排计划</small>
                      <b>app.meetpr.cn</b>
                    </div>
                    <div className="bottom">
                      <button
                        className="btn block big ghost"
                        onClick={() => copy('https://app.meetpr.cn', '网址已复制')}
                      >
                        复制网址
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
            {toast}
          </>
        )}
      </ReferralPage>
    )
  }
  return (
    <ReferralPage
      login={
        page === 'retry'
          ? undefined
          : {
              label: offered ? '已有账号，登录后接受' : '已有账号，登录',
              disabled: page === 'busy',
              onClick: () => start('login'),
            }
      }
    >
      <div className="w2 claim">
        <div className="wl">
          {invite.valid && (
            <div className="who">
              <b>{name}</b> 推荐你用 MeetPR
            </div>
          )}
          <h1 className={invite.valid ? 'h' : 'h ordinary'}>
            带学员练力量举，
            <br />
            首月免费
          </h1>
        </div>
        <div className="wr">
          <Timeline steps={[['首月', '免费'], ...(offered ? deal : regular)]} />
          {invite.valid &&
            (offered ? (
              <QuotaBar mobile quota={invite.quota} />
            ) : (
              <div className="left">
                <span className="tag">推荐折扣的 {invite.quota.total} 个名额已满</span>
              </div>
            ))}
        </div>
        <div className="wa bottom">
          {page === 'retry' ? (
            <p role="alert">
              请求失败，<button onClick={() => void accept(pending.current?.session ?? null)}>重试</button>
            </p>
          ) : signup === false && user?.role !== 'coach' ? (
            <a className="btn block big" href="/coach/register">
              {startLabel}
            </a>
          ) : (
            <button className="btn block big" disabled={page === 'busy'} onClick={() => start('register')}>
              {startLabel}
            </button>
          )}
        </div>
      </div>
    </ReferralPage>
  )
}
