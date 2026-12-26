import { text } from '../onboarding/text'

interface Props {
  compact?: boolean
  checked: boolean
  disabled: boolean
  onChange: (value: boolean) => void
}

export function Agreement({ checked, disabled, onChange, compact }: Props) {
  return (
    <label className="au-agree">
      <input
        name="agreed"
        className="au-check"
        type="checkbox"
        required
        disabled={disabled}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {compact ? <>同意</> : text('已阅读并同意', 'I have read and agree to the ')}
        <a href="https://meetpr.cn/terms/" target="_blank" rel="noreferrer">
          {compact ? <>《用户协议》</> : text('《用户服务协议》', 'Terms of Service')}
        </a>
        {!compact && text('、', ' and ')}
        <a href="https://meetpr.cn/privacy/" target="_blank" rel="noreferrer">
          {text('《隐私政策》', 'Privacy Policy')}
        </a>
      </span>
    </label>
  )
}
