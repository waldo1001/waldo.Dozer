const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}]/u.test(c)

/**
 * Small subsequence scorer for the Cmd+K switcher. 0 = no match, higher = better. Rewards a match at the start of the
 * text and of words, consecutive letters and short texts; penalizes gaps. Case-insensitive.
 */
export function fuzzyScore(query: string, target: string): number {
  const q = query.toLowerCase()
  const t = target.toLowerCase()
  if (q.length === 0) return 1
  let score = 0
  let from = 0
  let previous = -2
  for (const ch of q) {
    const at = t.indexOf(ch, from)
    if (at === -1) return 0
    let points = 10
    if (at === previous + 1) points += 15
    if (!isWordChar(t[at - 1])) points += 20
    if (at === 0) points += 10
    if (previous >= 0) points -= Math.min(20, 2 * (at - previous - 1))
    else points -= Math.min(10, at)
    score += points
    previous = at
    from = at + 1
  }
  return Math.max(1, score + Math.max(0, 40 - t.length) * 0.5)
}

const FIELD_WEIGHTS = [1, 0.8, 0.6]

/** Best weighted score over an item's fields (title first, then project, then profile). */
function itemScore(query: string, fields: string[]): number {
  return Math.max(0, ...fields.map((field, i) => fuzzyScore(query, field) * (FIELD_WEIGHTS[i] ?? 0.5)))
}

/** Best match first, non-matches dropped, ties keep their original order. An empty query keeps everything as is. */
export function rankByQuery<T>(query: string, items: readonly T[], fields: (item: T) => string[]): T[] {
  const q = query.trim()
  if (q.length === 0) return [...items]
  return items
    .map((item, index) => ({ item, index, score: itemScore(q, fields(item)) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item)
}
