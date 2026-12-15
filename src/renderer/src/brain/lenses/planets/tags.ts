import { metaLine, tokensLabel, type BrainNeuron } from '../../model'

export type DetailLevel = 0 | 1 | 2 | 3

/**
 * Slice 105a B3.6, moved here by slice 178 B6: the text lines of a name per zoom level. Level 0: none; 1: the name; 2: plus meta and tokens;
 * 3: plus kind and text. `name` is the name of the planet (`planets.ts` `nameOf`).
 */
export function tagLines(n: BrainNeuron, level: DetailLevel, name: string = n.title): string[] {
  if (level === 0) return []
  const lines = [name]
  if (level >= 2) lines.push(`${metaLine(n)} · ${tokensLabel(n.tokens)}`)
  if (level >= 3) lines.push(n.kind, n.text)
  return lines
}

/** The widest a name line gets (the old tags were 240 px wide too). */
export const TAG_MAX_W = 240
/** Text lines of kind and text show at most this many. */
export const TAG_MAX_LINES = 4

/**
 * Cuts `text` into lines no wider than `maxW` by `measure`, breaking at spaces (a longer word is cut), at most `maxLines`; the last
 * line ends with an ellipsis when text was left. A line break in the text is a space.
 */
export function wrapText(text: string, maxW: number, maxLines: number, measure: (s: string) => number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter((w) => w !== '')
  const lines: string[] = []
  let line = ''
  let left = false
  for (let word of words) {
    while (measure(word) > maxW && word.length > 1) {
      let cut = word.length - 1
      while (cut > 1 && measure(word.slice(0, cut)) > maxW) cut--
      if (line !== '') {
        lines.push(line)
        line = ''
      }
      lines.push(word.slice(0, cut))
      word = word.slice(cut)
      if (lines.length >= maxLines) break
    }
    if (lines.length >= maxLines) {
      left = true
      break
    }
    const next = line === '' ? word : `${line} ${word}`
    if (measure(next) <= maxW) line = next
    else {
      lines.push(line)
      line = word
      if (lines.length >= maxLines) {
        left = true
        line = ''
        break
      }
    }
  }
  if (line !== '' && lines.length < maxLines) lines.push(line)
  else if (line !== '') left = true
  if (left && lines.length > 0) {
    let last = lines[lines.length - 1]!
    while (last.length > 1 && measure(`${last}…`) > maxW) last = last.slice(0, -1)
    lines[lines.length - 1] = `${last}…`
  }
  return lines
}
