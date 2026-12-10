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

/** Slice 162: the mirror's style, sized to the textarea's text width (`clientWidth`, so a scrollbar is left out). Pure. */
export function mirrorStyle(source: Readonly<Record<string, string>>, clientWidth: number): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of COPIED) out[name] = source[name] ?? ''
  out.width = `${clientWidth}px`
  out.boxSizing = 'border-box'
  out.borderTopWidth = '0px'
  out.borderRightWidth = '0px'
  out.borderBottomWidth = '0px'
  out.borderLeftWidth = '0px'
  return out
}

/** Slice 163: the full text split around the character at `pos` (a zero-width space past the end), for one row measurement. Pure. */
export function markerParts(value: string, pos: number): { before: string; marked: string; after: string } {
  if (pos >= value.length) return { before: value, marked: '\u200b', after: '' }
  const high = value.charCodeAt(pos)
  const low = pos + 1 < value.length ? value.charCodeAt(pos + 1) : 0
  const width = high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff ? 2 : 1
  return { before: value.slice(0, pos), marked: value.slice(pos, pos + width), after: value.slice(pos + width) }
}

/** Measures in a hidden copy of the textarea's text style, removed before it returns. */
export function caretRows(area: HTMLTextAreaElement, pos: number): { onFirstRow: boolean; onLastRow: boolean } {
  const mirror = document.createElement('div')
  const target = mirror.style as unknown as Record<string, string>
  const styles = mirrorStyle(getComputedStyle(area) as unknown as Record<string, string>, area.clientWidth)
  for (const name of COPIED) target[name] = styles[name] ?? ''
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
      const { before, marked, after } = markerParts(value, p)
      mirror.textContent = ''
      const marker = document.createElement('span')
      marker.textContent = marked
      mirror.append(document.createTextNode(before), marker, document.createTextNode(after))
      return marker.offsetTop
    }
    return rowFlags({ start: topAt(0), caret: topAt(pos), end: topAt(value.length) })
  } finally {
    mirror.remove()
  }
}
