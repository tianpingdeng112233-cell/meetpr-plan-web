export function payoutTypeOf(text: string) {
  if (/^wxp:\/\/\S+$/.test(text)) return 'wechat'
  if (!/^https:\/\//i.test(text)) return null
  try {
    const url = new URL(text)
    if (url.hostname === 'qr.alipay.com' && !url.username && !url.password) return 'alipay'
  } catch {
    /* unreadable */
  }
  return null
}

export async function readPayoutPixels({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>) {
  const { default: jsQR } = await import('jsqr')
  return payoutTypeOf(jsQR(data, width, height)?.data ?? '')
}

export async function identifyPayout(url: string) {
  const image = new Image()
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = reject
    image.src = url
  })
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const longest = Math.max(image.naturalWidth, image.naturalHeight)
  for (const size of new Set([Math.min(longest, 1024), 640, Math.min(longest, 1600), 360])) {
    const scale = size / longest
    canvas.width = Math.round(image.naturalWidth * scale)
    canvas.height = Math.round(image.naturalHeight * scale)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const type = await readPayoutPixels(ctx.getImageData(0, 0, canvas.width, canvas.height))
    if (type) return type
  }
  return null
}
