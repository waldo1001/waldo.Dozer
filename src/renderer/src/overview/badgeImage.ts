/** Slice 119b (B7, P7, P8): the red circle with the white number for the Windows taskbar, drawn on a canvas. */
export function badgeText(count: number): string {
  if (count <= 0) return ''
  return count > 9 ? '9+' : String(count)
}

export function badgeDescription(count: number): string {
  return count === 1 ? '1 session waiting for you' : `${count} sessions waiting for you`
}

/** A `16 x dpr` square PNG data URL. */
export function drawBadge(count: number, dpr: number, doc: Document = document): string {
  const size = 16 * dpr
  const canvas = doc.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx === null) return canvas.toDataURL('image/png')
  const text = badgeText(count)
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
  ctx.fillStyle = '#C42B1C'
  ctx.fill()
  ctx.fillStyle = '#FFFFFF'
  ctx.font = `bold ${(text.length > 1 ? 8.5 : 11) * dpr}px "Segoe UI", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, size / 2, size / 2 + dpr * 0.5)
  return canvas.toDataURL('image/png')
}
