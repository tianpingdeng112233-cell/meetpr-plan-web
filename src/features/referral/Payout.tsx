import { useEffect, useState, useRef } from 'react'
import { getPayout, payoutLabel, savePayout, type PayoutType } from '../../api/referral'
import { identifyPayout } from './payoutQR'

type Picture = { url: string; type: PayoutType; file?: File }
export default function Payout({
  editing,
  onSaving,
  saved,
}: {
  editing: boolean
  onSaving: (saving: boolean) => void
  saved: (type: PayoutType, initial: string) => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [picture, setPicture] = useState<Picture>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(editing)
  const [error, setError] = useState('')
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!editing) return
    let active = true
    setBusy(true)
    setFailed(false)
    void getPayout()
      .then(
        (data) => {
          if (active && data) {
            setName(data.realName)
            setPicture({ url: data.imageUrl, type: data.type })
          }
        },
        () => {
          if (active) setFailed(true)
        },
      )
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [editing, attempt])
  useEffect(
    () => () => {
      if (picture?.file) URL.revokeObjectURL(picture.url)
    },
    [picture],
  )
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  async function choose(file: File) {
    setError('')
    if (file.size > 5242880) return setError('图片不能超过 5MB')
    if (!['image/png', 'image/jpeg'].includes(file.type)) return setError('只支持 JPG 或 PNG')
    setBusy(true)
    const url = URL.createObjectURL(file)
    const type = await identifyPayout(url).catch(() => null)
    if (type && mounted.current) setPicture({ url, type, file })
    else {
      URL.revokeObjectURL(url)
      setError('这不是微信或支付宝的收款码')
    }
    setBusy(false)
  }
  const chars = Array.from(name.trim())
  const ready = !!picture && !!chars.length && chars.length <= 30 && !busy
  async function submit() {
    if (!ready || !picture) return
    setBusy(true)
    setError('')
    try {
      onSaving(true)
      await savePayout(picture.type, name.trim(), picture.file)
      saved(picture.type, chars[0])
    } catch {
      setError('请求失败，请重试')
      setBusy(false)
    } finally {
      onSaving(false)
    }
  }
  if (failed)
    return (
      <p role="alert">
        加载失败 <button onClick={() => retry((n) => n + 1)}>重试</button>
      </p>
    )
  const pick = () => picker.current?.click()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <div className="fld">
        <small className="l">收款码</small>
        <input
          hidden
          ref={picker}
          type="file"
          accept="image/jpeg,image/png"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void choose(file)
          }}
        />
        {picture ? (
          <div className="up has">
            <img className="qr" src={picture.url} alt="收款码" referrerPolicy="no-referrer" />
            {payoutLabel[picture.type]}
            <button type="button" disabled={busy} onClick={pick}>
              换一张
            </button>
          </div>
        ) : (
          <button className="up" disabled={busy} type="button" onClick={pick}>
            上传收款码<span>微信或支付宝</span>
          </button>
        )}
        {error && (
          <p className="rf-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <label className="fld">
        <small className="l">真实姓名</small>
        <input
          className="box"
          autoComplete="off"
          value={name}
          disabled={busy}
          placeholder="与收款码实名一致"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <button className="btn block" style={{ marginTop: 20 }} disabled={!ready}>
        保存
      </button>
    </form>
  )
}
