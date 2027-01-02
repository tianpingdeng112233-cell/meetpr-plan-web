import type { StudentVideo } from '../../api/types'
import { formatActualReps } from '../plan-editor/actualReps'
import { badgeWordmark } from './wordmark'

export type BadgeData = Pick<StudentVideo, 'exercise_name' | 'weight_kg' | 'reps' | 'to_failure' | 'rpe'>
const numbers = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 1 })
function numberText(value: string | number | null | undefined) {
  if (value == null || String(value).trim() === '' || !Number.isFinite(Number(value))) return null
  return numbers.format(Number(value))
}

const disc = `<svg width="100" height="100" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <circle cx="50" cy="50" r="39" fill="#D97706"/>
  <g fill="none" stroke="#F5F6F8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M 22.8108 37.3215 A 30 30 0 0 1 60.3098 21.8272" stroke-width="2.6"/>
    <path d="M 31 60 L 45 60 L 64 39" stroke-width="7"/>
    <path d="M 46 60 L 62 60" stroke-width="6.4" stroke-opacity=".42"/>
  </g><circle cx="66" cy="37" r="6.4" fill="#F5F6F8"/></svg>`
async function image(svg: string) {
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  return img
}
const white = '#fff', unit = 'rgba(255,255,255,.58)'
const font = (size: number, weight: number) => `${weight} ${size}px "IBM Plex Sans","PingFang SC","Microsoft YaHei",sans-serif`

export async function makeBadge(width: number, height: number, data: BadgeData) {
  const [mark, wordmark] = await Promise.all([image(disc), image(badgeWordmark),
    document.fonts.load('500 19px "IBM Plex Sans"'), document.fonts.load('600 38px "IBM Plex Sans"')])
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const u = Math.min(width, height * 9 / 16) / 540
  const maxContent = 452 - 44
  let name = data.exercise_name?.trim() || ''
  ctx.font = font(19, 500)
  if (ctx.measureText(name).width > maxContent) {
    let prefix = ''
    for (const char of name) {
      if (ctx.measureText(prefix + char + '…').width > maxContent) break
      prefix += char
    }
    name = prefix + '…'
  }
  const nameWidth = ctx.measureText(name).width
  const tokens: { text: string; style: string; x: number; color: string }[] = []
  let rowWidth = 0, rowHeight = 0
  function token(text: string, size: number, weight: number, color: string, gap: number) {
    ctx.font = font(size, weight)
    rowWidth += gap
    tokens.push({ text, style: ctx.font, x: rowWidth, color })
    rowWidth += ctx.measureText(text).width
    rowHeight = Math.max(rowHeight, size)
  }
  const weight = numberText(data.weight_kg), rpe = numberText(data.rpe)
  if (weight !== null) {
    token(weight, 38, 600, white, 0)
    token('kg', 20, 500, unit, 7)
  }
  if (data.reps != null && Number.isFinite(data.reps)) token('× ' + formatActualReps(data), weight === null ? 38 : 29, 600, white, weight === null ? 0 : 7)
  if (rpe !== null) {
    token('RPE', 17, 500, unit, tokens.length ? 30 : 0)
    token(rpe, 24, 600, white, 6)
  }
  const logoWidth = 21 * 2443 / 605
  const cardWidth = 44 + Math.min(maxContent, Math.max(33 + logoWidth, rowWidth, nameWidth))
  const rowTop = 17 + 23 + (name ? 12 + 23 : 0) + (tokens.length ? (name ? 5 : 12) : 0)
  const cardHeight = rowTop + rowHeight + 19
  canvas.width = Math.ceil(cardWidth * u)
  canvas.height = Math.ceil(cardHeight * u)
  ctx.scale(u, u)
  ctx.beginPath()
  ctx.roundRect(0, 0, cardWidth, cardHeight, 22)
  ctx.fillStyle = 'rgba(12,12,14,.45)'
  ctx.fill()
  ctx.drawImage(mark, 22, 15, 27, 27)
  ctx.drawImage(wordmark, 55, 18, logoWidth, 21)
  ctx.font = font(19, 500)
  ctx.fillStyle = 'rgba(255,255,255,.74)'
  ctx.fillText(name, 22, 17 + 23 + 12 + 19)
  ctx.save()
  ctx.translate(22, rowTop)
  ctx.scale(Math.min(1, maxContent / (rowWidth || 1)), 1)
  for (const t of tokens) {
    ctx.font = t.style
    ctx.fillStyle = t.color
    ctx.fillText(t.text, t.x, rowHeight * .82)
  }
  ctx.restore()
  return { canvas, x: 44 * u, y: height - (214 + cardHeight) * u }
}
