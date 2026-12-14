export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** The worst aspect ratio of a row of areas laid along a side of length `side`. */
function worst(areas: readonly number[], side: number): number {
  const sum = areas.reduce((a, b) => a + b, 0)
  if (sum <= 0 || side <= 0) return Infinity
  let w = 0
  for (const a of areas) w = Math.max(w, (side * side * a) / (sum * sum), (sum * sum) / (side * side * a))
  return w
}

/**
 * Slice 173 B1: the squarified treemap of Bruls, Huizing and van Wijk. Items sort by `value` descending (ties keep input order), those with
 * `value <= 0` are skipped; each row lies along the shorter side of what is left while adding the next item does not worsen the worst aspect
 * ratio. The areas are proportional to `value` and fill `rect`. The result follows the sorted order.
 */
export function squarify<T>(items: readonly { value: number; item: T }[], rect: Rect): { rect: Rect; item: T }[] {
  const rest = items.filter((i) => i.value > 0 && Number.isFinite(i.value)).sort((a, b) => b.value - a.value)
  if (rest.length === 0) return []
  const total = rest.reduce((a, b) => a + b.value, 0)
  let { x, y } = rect
  let w = Math.max(0, rect.w)
  let h = Math.max(0, rect.h)
  const scale = (w * h) / total
  const areas = rest.map((i) => i.value * scale)
  const out: { rect: Rect; item: T }[] = []
  let at = 0
  while (at < rest.length) {
    const short = Math.min(w, h)
    let end = at + 1
    while (end < rest.length && worst(areas.slice(at, end + 1), short) <= worst(areas.slice(at, end), short)) end++
    const row = areas.slice(at, end)
    const sum = row.reduce((a, b) => a + b, 0)
    const thick = short > 0 ? sum / short : 0
    let offset = 0
    for (let i = at; i < end; i++) {
      const len = thick > 0 ? areas[i]! / thick : 0
      out.push({ rect: w >= h ? { x, y: y + offset, w: thick, h: len } : { x: x + offset, y, w: len, h: thick }, item: rest[i]!.item })
      offset += len
    }
    if (w >= h) {
      x += thick
      w -= thick
    } else {
      y += thick
      h -= thick
    }
    at = end
  }
  return out
}
