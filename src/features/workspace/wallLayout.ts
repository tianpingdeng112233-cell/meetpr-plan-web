type Size = { width: number; height: number }

export function placeWallPopover(
  anchor: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  panel: Size,
  viewport: Size,
) {
  const margin = 8
  const maxLeft = viewport.width - panel.width - margin
  const left = anchor.left <= maxLeft ? anchor.left : anchor.right - panel.width
  const below = anchor.bottom + 4
  const maxTop = viewport.height - panel.height - margin
  const top = below <= maxTop ? below : anchor.top - panel.height - 4
  return {
    left: Math.max(margin, Math.min(maxLeft, left)),
    top: Math.max(margin, Math.min(maxTop, top)),
  }
}

export function wallViewport() {
  return {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: document.documentElement.clientHeight || window.innerHeight,
  }
}

export function meetMarkerWidth(label: string, dateLabel: string, dotSize: number) {
  const dateWidth = dateLabel.length * 12 + 2
  return { dateWidth, preferred: Math.max(label.length * 14 + dotSize + 12, dateWidth) }
}
