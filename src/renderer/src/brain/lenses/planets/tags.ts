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
