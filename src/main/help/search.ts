import { EXCERPT_MAX, SEARCH_MAX } from '../../shared/help'
import type { Guide, GuidePage } from './guide'

/** Slice 152b (B4): keyword search over the guide. Pure. */

export interface SearchHit {
  page: string
  heading: string
  excerpt: string
  score: number
}

const STOP_WORDS = new Set('a an the to of in on for and or is are do does how what can i my me with it be this that'.split(' '))
const WORD = /[\p{L}\p{N}]+/gu
const isWordChar = (ch: string | undefined): boolean => ch !== undefined && /[\p{L}\p{N}]/u.test(ch)

const wordsOf = (text: string): string[] => (text.toLowerCase().match(WORD) ?? []).filter((w) => w.length >= 2)

/** Equal, or both at least 4 characters and one starts with the other. */
function matches(query: string, word: string): boolean {
  if (query === word) return true
  return query.length >= 4 && word.length >= 4 && (word.startsWith(query) || query.startsWith(word))
}

const matchesAny = (queries: string[], word: string): boolean => queries.some((q) => matches(q, word))

function excerptOf(text: string, queries: string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  let first = -1
  for (const m of flat.matchAll(WORD)) {
    if (matchesAny(queries, m[0].toLowerCase())) {
      first = m.index ?? 0
      break
    }
  }
  let start = first < 0 ? 0 : Math.max(0, first - 60)
  // From a cut inside the text go forward to the start of a word.
  while (start > 0 && start < flat.length && !(isWordChar(flat[start]) && !isWordChar(flat[start - 1]))) start++
  const end = start + EXCERPT_MAX
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}

export function searchGuide(guide: Guide, query: string): SearchHit[] {
  const queries = [...new Set(wordsOf(query).filter((w) => !STOP_WORDS.has(w)))]
  if (queries.length === 0) return []
  const pages: GuidePage[] = [...guide.pages, ...(guide.changelog ? [guide.changelog] : [])]
  const hits: Array<SearchHit & { order: number }> = []
  for (const page of pages) {
    const pageWords = wordsOf(`${page.id} ${page.title}`)
    page.sections.forEach((section, order) => {
      const headingWords = wordsOf(section.heading)
      const textWords = wordsOf(section.text)
      let score = 0
      for (const q of queries) {
        if (pageWords.some((w) => matches(q, w))) score += 3
        if (headingWords.some((w) => matches(q, w))) score += 2
        score += Math.min(5, textWords.filter((w) => matches(q, w)).length)
      }
      if (score > 0) hits.push({ page: page.id, heading: section.heading, excerpt: excerptOf(section.text, queries), score, order })
    })
  }
  hits.sort((a, b) => b.score - a.score || (a.page < b.page ? -1 : a.page > b.page ? 1 : 0) || a.order - b.order)
  return hits.slice(0, SEARCH_MAX).map(({ order: _order, ...hit }) => hit)
}
