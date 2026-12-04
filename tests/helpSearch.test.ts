import { describe, expect, it } from 'vitest'
import type { Guide, GuidePage } from '../src/main/help/guide'
import { searchGuide } from '../src/main/help/search'
import { EXCERPT_MAX, SEARCH_MAX } from '../src/shared/help'

// Slice 152b (B4): keyword search over the guide, pure.

function page(id: string, title: string, sections: Array<[string, string]>): GuidePage {
  const list = sections.map(([heading, text]) => ({ heading, text }))
  return { id, title, sections: list, raw: list.map((s) => (s.heading ? `## ${s.heading}\n${s.text}` : s.text)).join('\n') }
}
const guideOf = (...pages: GuidePage[]): Guide => ({ pages, changelog: null })

describe('searchGuide (B4)', () => {
  it('a query word in the page id outranks one only in the text (3 against 1)', () => {
    const guide = guideOf(page('alpha', 'Alpha', [['What it is', 'Mentions pelican once.']]), page('pelican', 'Pelican', [['What it is', 'Nothing relevant here.']]))
    const hits = searchGuide(guide, 'pelican')
    expect(hits.map((h) => [h.page, h.score])).toEqual([
      ['pelican', 3],
      ['alpha', 1]
    ])
  })

  it('a heading match adds 2', () => {
    const guide = guideOf(page('alpha', 'Alpha', [['Pelican nests', 'Nothing else.']]))
    expect(searchGuide(guide, 'pelican')[0]!.score).toBe(2)
  })

  it('the text count is at most 5', () => {
    const guide = guideOf(page('alpha', 'Alpha', [['What it is', 'pelican pelican pelican pelican pelican pelican pelican pelican']]))
    expect(searchGuide(guide, 'pelican')[0]!.score).toBe(5)
  })

  it('"schedule" matches "schedules" and "scheduled"; "do" and "the" are ignored', () => {
    const guide = guideOf(page('alpha', 'Alpha', [['What it is', 'The schedules run.']]), page('beta', 'Beta', [['What it is', 'A scheduled run.']]), page('gamma', 'Gamma', [['What it is', 'Nothing.']]))
    expect(searchGuide(guide, 'schedule').map((h) => h.page)).toEqual(['alpha', 'beta'])
    expect(searchGuide(guide, 'do the')).toEqual([])
  })

  it('a word shorter than 4 characters matches only exactly', () => {
    const guide = guideOf(page('alpha', 'Alpha', [['What it is', 'The sessions run.']]), page('beta', 'Beta', [['What it is', 'A ses is here.']]))
    expect(searchGuide(guide, 'ses').map((h) => h.page)).toEqual(['beta'])
  })

  it('at most 5 hits; ties by page id, then section order; score 0 is absent', () => {
    const pages = ['g', 'e', 'a', 'c', 'b', 'd', 'f'].map((id) => page(id, id.toUpperCase(), [['One', 'pelican'], ['Two', 'pelican']]))
    pages.push(page('zzz', 'Zzz', [['One', 'nothing']]))
    const hits = searchGuide(guideOf(...pages), 'pelican')
    expect(hits).toHaveLength(SEARCH_MAX)
    expect(hits.map((h) => `${h.page}/${h.heading}`)).toEqual(['a/One', 'a/Two', 'b/One', 'b/Two', 'c/One'])
    expect(searchGuide(guideOf(...pages), 'nothing').map((h) => h.page)).toEqual(['zzz'])
  })

  it('splits query and text on every non letter or digit', () => {
    const guide = guideOf(page('alpha', 'Alpha', [['What it is', 'Use the send-to-session tool.']]))
    expect(searchGuide(guide, 'send_to_session').map((h) => h.page)).toEqual(['alpha'])
  })

  it('the excerpt is at most 300 characters plus the marks, starts near the first match, and has no line break', () => {
    const lead = Array.from({ length: 40 }, (_, i) => `word${i}`).join('\n')
    const tail = Array.from({ length: 80 }, (_, i) => `tail${i}`).join(' ')
    const guide = guideOf(page('alpha', 'Alpha', [['What it is', `${lead}\n  pelican   here  ${tail}`]]))
    const hit = searchGuide(guide, 'pelican')[0]!
    expect(hit.excerpt).not.toMatch(/[\n\r]/)
    expect(hit.excerpt.startsWith('…')).toBe(true)
    expect(hit.excerpt.endsWith('…')).toBe(true)
    const body = hit.excerpt.slice(1, -1)
    expect(body.length).toBeLessThanOrEqual(EXCERPT_MAX)
    expect(body).toContain('pelican here')
    expect(body.indexOf('pelican')).toBeLessThanOrEqual(60)
    // The cut forward goes to a word start: the body does not begin inside a word.
    expect(body).toMatch(/^word\d+ /)
  })

  it('a short section has no marks and starts at 0', () => {
    const guide = guideOf(page('alpha', 'Alpha', [['What it is', 'A pelican.']]))
    expect(searchGuide(guide, 'pelican')[0]!.excerpt).toBe('A pelican.')
  })

  it('a section matched only by its page id starts at 0', () => {
    const guide = guideOf(page('pelican', 'Pelican', [['What it is', 'Plain words only.']]))
    expect(searchGuide(guide, 'pelican')[0]!.excerpt).toBe('Plain words only.')
  })

  it('the introduction has the heading ""', () => {
    const guide = guideOf(page('alpha', 'Alpha', [['', 'An intro with pelican.']]))
    expect(searchGuide(guide, 'pelican')[0]!.heading).toBe('')
  })
})
