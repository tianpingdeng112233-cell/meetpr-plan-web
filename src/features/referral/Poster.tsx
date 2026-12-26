import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { getInvite, type Referral } from '../../api/referral'

function wordmark() {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = '/meetpr-wordmark.svg'
  })
}

async function poster({ code, link, quota }: Referral) {
  const [logo, invite] = await Promise.all([
    wordmark(),
    getInvite(code!).catch(() => null),
    document.fonts?.ready,
  ])
  const canvas = document.createElement('canvas')
  canvas.width = 1125
  canvas.height = 1407
  const ctx = canvas.getContext('2d')!
  const sans =
    '-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif'
  const mono = '"Archivo","SF Pro Display",-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif'
  const ink = '#111827',
    gold = '#9a4a06'
  ctx.scale(3, 3)
  ctx.fillStyle = '#fffdf8'
  ctx.fillRect(0, 0, 375, 469)
  ctx.drawImage(logo, 29, 31, (19 * logo.naturalWidth) / logo.naturalHeight, 19)
  ctx.textBaseline = 'middle'
  ctx.fillStyle = gold
  ctx.font = '600 11px ' + mono
  ctx.letterSpacing = '2px'
  ctx.fillText('上线限时 · 前 ' + quota.total + ' 位', 29, 83)
  ctx.font = '800 38px ' + sans
  ctx.letterSpacing = '-0.5px'
  const lines = ['免费用 30 天', '第 1 次付费 ', '第 2 次付费 ']
  lines.forEach((line, i) => {
    const y = 119 + 43.7 * i
    ctx.fillStyle = ink
    ctx.fillText(line, 29, y)
    ctx.fillStyle = gold
    if (i) ctx.fillText(i === 1 ? '8 折' : '9 折', 29 + ctx.measureText(line).width, y)
  })
  ctx.letterSpacing = '0px'
  ctx.font = '11.5px ' + sans
  ctx.fillStyle = '#6b7280'
  ctx.fillText('推荐码', 153, 381)
  ctx.fillStyle = ink
  ctx.font = '700 22px ' + mono
  ctx.letterSpacing = '3px'
  ctx.fillText(code!, 153, 402)
  if (invite?.referrerName) {
    ctx.fillStyle = '#4b5563'
    ctx.font = '12px ' + sans
    ctx.letterSpacing = '0px'
    ctx.fillText(invite.referrerName + ' 推荐', 153, 431, 193)
  }
  ctx.beginPath()
  ctx.moveTo(39, 330)
  ctx.arcTo(137, 330, 137, 438, 10)
  ctx.arcTo(137, 438, 29, 438, 10)
  ctx.arcTo(29, 438, 29, 330, 10)
  ctx.arcTo(29, 330, 137, 330, 10)
  ctx.closePath()
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.strokeStyle = '#e6e4e0'
  ctx.stroke()
  const matrix = QRCode.create(link!, { errorCorrectionLevel: 'M' }).modules
  const step = Math.floor(270 / matrix.size)
  const offset = (324 - step * matrix.size) / 2
  ctx.fillStyle = ink
  for (let y = 0; y < matrix.size; y++)
    for (let x = 0; x < matrix.size; x++) {
      if (matrix.get(y, x))
        ctx.fillRect(29 + (offset + x * step) / 3, 330 + (offset + y * step) / 3, step / 3, step / 3)
    }
  return canvas.toDataURL('image/png')
}
export default function Poster({ data, saved }: { data: Referral; saved: () => void }) {
  const [url, setUrl] = useState('')
  const [attempt, retry] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setFailed(false)
    void poster(data).then(
      (src) => {
        if (active) setUrl(src)
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [data, attempt])
  if (failed)
    return (
      <p role="alert">
        加载失败 <button onClick={() => retry((n) => n + 1)}>重试</button>
      </p>
    )
  return url ? (
    <div className="posterwrap">
      <img src={url} width="375" alt="二维码海报" />
      <a className="btn" download="MeetPR.png" href={url} onClick={saved}>
        保存图片
      </a>
    </div>
  ) : null
}
