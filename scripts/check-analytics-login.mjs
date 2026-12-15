import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const origin = 'http://127.0.0.1:5326'
const out = 'docs/journal/evidence/049'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const [width, mode] of [
    [1440, 'password'],
    [390, 'sms'],
    [390, 'register'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
    const attempts = []
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) return route.abort()
      if (!url.pathname.startsWith('/api/')) return route.continue()
      if (url.pathname === '/api/app/config') return route.fulfill({ json: { coachSelfSignup: true } })
      attempts.push(url.pathname)
      return route.fulfill({ status: 401, json: { error: 'AUTH_INVALID_CREDENTIALS' } })
    })
    await page.goto(origin + (mode === 'register' ? '/coach/register' : '/coach/login'))
    if (mode === 'sms') await page.getByRole('button', { name: '验证码登录' }).click()
    const terms = page.locator('input[name=agreed]')
    await terms.waitFor()
    assert.equal(await terms.isChecked(), false)
    if (mode === 'password') {
      await page.fill('[name=account]', 'coach@example.test')
      await page.fill('[name=password]', 'synthetic')
    } else if (mode === 'sms') {
      await page.fill('[name=phone]', '13800138000')
      await page.fill('[name=code]', '123456')
    }
    const submit = page.locator('button.au-btn')
    assert.equal(await submit.isDisabled(), true)
    await page.locator('form').dispatchEvent('submit')
    assert.deepEqual(attempts, [])
    await page.screenshot({ path: out + '/' + mode + '.png', fullPage: true })
    if (mode !== 'register') {
      await terms.check()
      assert.equal(await submit.isEnabled(), true)
      await submit.click()
      await page.waitForSelector('[role=alert]')
      assert.deepEqual(attempts, [mode === 'sms' ? '/api/auth/coach/sms-login' : '/api/auth/email/login'])
    }
    await page.close()
  }
  console.log('Login, SMS, register and disabled-submit checks passed')
} finally {
  await browser.close()
}
