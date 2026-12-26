import { pixels } from './testPixels'
import { expect, it } from 'vitest'
import { payoutTypeOf, readPayoutPixels } from './payoutQR'

it.each([
  ['wxp://fixture', 'wechat'],
  ['HTTPS://QR.ALIPAY.COM/example', 'alipay'],
  ['https://qr.alipay.com.bad.invalid/', null],
  ['https://qr.alipay.com@bad.invalid', null],
  ['http://qr.alipay.com/test', null],
  ['wxp://', null],
  ['weixin://test', null],
  ['', null],
])('payoutTypeOf %s', (text, expected) => expect(payoutTypeOf(text)).toBe(expected))

it.each([
  ['wxp://fixture', 'wechat'],
  ['https://qr.alipay.com/example', 'alipay'],
  ['https://example.invalid', null],
])('真实二维码像素识别 %s', async (text, expected) =>
  expect(await readPayoutPixels(pixels(text!))).toBe(expected),
)
