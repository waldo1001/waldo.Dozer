// Slice 159 (rules 3-4): is the caret on the first or last visual (wrapped) row of a textarea?

/** Pure: the tops (px) of a marker at the start, at the caret and at the end. An empty box is both first and last. */
export function rowFlags(tops: { start: number; caret: number; end: number }): { onFirstRow: boolean; onLastRow: boolean } {
  return { onFirstRow: Math.abs(tops.caret - tops.start) < 1, onLastRow: Math.abs(tops.caret - tops.end) < 1 }
}

const COPIED = [
  'boxSizing',
  'width',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'letterSpacing',
  'lineHeight',
  'tabSize',
  'textTransform',
  'wordSpacing',
  'textIndent'
] as const

/** Measures in a hidden copy of the textarea's text style, removed before it returns. */
export function caretRows(area: HTMLTextAreaElement, pos: number): { onFirstRow: boolean; onLastRow: boolean } {
  const style = getComputedStyle(area)
  const mirror = document.createElement('div')
  const target = mirror.style as unknown as Record<string, string>
  const source = style as unknown as Record<string, string>
  for (const name of COPIED) target[name] = source[name] ?? ''
  mirror.style.position = 'absolute'
  mirror.style.visibility = 'hidden'
  mirror.style.top = '0'
  mirror.style.left = '-9999px'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.style.overflowWrap = 'break-word'
  document.body.appendChild(mirror)
  try {
    const value = area.value
    const topAt = (p: number): number => {
      mirror.textContent = value.slice(0, p)
      const marker = document.createElement('span')
      marker.textContent = '​'
      mirror.appendChild(marker)
      return marker.offsetTop
    }
    return rowFlags({ start: topAt(0), caret: topAt(pos), end: topAt(value.length) })
  } finally {
    mirror.remove()
  }
}
