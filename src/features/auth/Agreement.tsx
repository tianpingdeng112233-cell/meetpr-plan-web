import { text } from '../onboarding/text'

interface Props {
  checked: boolean
  disabled: boolean
  onChange: (value: boolean) => void
}

export function Agreement({ checked, disabled, onChange }: Props) {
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
        {text('已阅读并同意', 'I have read and agree to the ')}
        <a href="https://meetpr.cn/terms/" target="_blank" rel="noreferrer">
          {text('《用户服务协议》', 'Terms of Service')}
        </a>
        {text('、', ' and ')}
        <a href="https://meetpr.cn/privacy/" target="_blank" rel="noreferrer">
          {text('《隐私政策》', 'Privacy Policy')}
        </a>
      </span>
    </label>
  )
}
