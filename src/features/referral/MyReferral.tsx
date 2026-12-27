import { useEffect, useState } from 'react'
import { getCampaign, myReferral, type Referral } from '../../api/referral'
import { ApiException } from '../../api/client'
import { coachSelfSignupEnabled } from '../../api/coachSignupConfig'
import { CoachAccessPage } from '../auth/CoachAccessPage'
import StudentRegistration from './StudentRegistration'
import { CoachLoginPage } from '../auth/CoachLoginPage'
import { confirmLoginTerms } from '../auth/consent'
import { LoadFailure, AccessCard, ReferralPage, useAccount } from './Phone'
import ReferralDialog from './ReferralDialog'

function Access({ onLogin }: { onLogin: React.ComponentProps<typeof CoachLoginPage>['onLogin'] }) {
  const [busy, setBusy] = useState(false)
  const [coachAllowed, setCoachAllowed] = useState(false)
  const [register, setRegister] = useState(false)
  const [coach, setCoach] = useState(false)
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    let active = true
    void getCampaign().then(
      (data) => {
        if (!active || !data.enabled) return
        setEnabled(true)
        void coachSelfSignupEnabled().then((value) => {
          if (active) setCoachAllowed(value)
        })
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [])
  return (
    <AccessCard>
      <h1 className="h">登录后获取你的推荐码</h1>
      {enabled && (
        <div className="seg">
          {[false, true].map((signup) => (
            <button
              key={String(signup)}
              aria-pressed={register === signup}
              className={register === signup ? 'on' : ''}
              disabled={busy}
              onClick={() => setRegister(signup)}
            >
              {signup ? '注册' : '登录'}
            </button>
          ))}
        </div>
      )}
      {register ? (
        <>
          <div className="role">
            <button
              className={!coach ? 'on' : ''}
              aria-pressed={!coach}
              disabled={busy}
              onClick={() => setCoach(false)}
            >
              我是学员
            </button>
            {coachAllowed && (
              <button
                className={coach ? 'on' : ''}
                aria-pressed={coach}
                disabled={busy}
                onClick={() => setCoach(true)}
              >
                我是教练
              </button>
            )}
          </div>
          {coach ? (
            <CoachAccessPage
              onBusy={setBusy}
              embedded={() => setRegister(false)}
              purpose="register"
              onLogin={onLogin}
            />
          ) : (
            <StudentRegistration onBusy={setBusy} onLogin={onLogin} login={() => setRegister(false)} />
          )}
        </>
      ) : (
        <CoachLoginPage onBusy={setBusy} embedded="any" smsEnabled={false} onLogin={onLogin} />
      )}
    </AccessCard>
  )
}

function AccountPage({ student, logout }: { student: boolean; logout: () => void }) {
  const [data, setData] = useState<Referral>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    setFailed(false)
    void myReferral().then(
      (result) => {
        if (active) setData(result)
      },
      (error) => {
        if (!active) return
        if (error instanceof ApiException && error.status === 401) logout()
        else setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [attempt])
  if (failed) return <LoadFailure logout={logout} workspace={!student} retry={() => retry((n) => n + 1)} />
  if (!data) return null
  if (!data.visible)
    return (
      <ReferralPage logout={logout} workspace={!student} closed>
        <p className="rf-notice">活动暂未开放</p>
      </ReferralPage>
    )
  return (
    <ReferralPage logout={logout} workspace={!student} saving={saving}>
      {(desktop) => (
        <ReferralDialog
          desktop={desktop}
          student={student}
          data={data}
          onChange={setData}
          saving={saving}
          onSaving={setSaving}
        />
      )}
    </ReferralPage>
  )
}
export default function MyReferral() {
  const { user, setUser, logout } = useAccount()
  return user ? (
    <AccountPage
      key={user.id}
      student={user.role === 'coached_student' || user.role === 'self_train_student'}
      logout={logout}
    />
  ) : (
    <Access
      onLogin={(account) => {
        confirmLoginTerms()
        setUser(account)
      }}
    />
  )
}
