import { describe, expect, it } from 'vitest'
import type { Guide, GuidePage } from '../src/main/help/guide'
import { helpHandlersOf, helpInstructions, helpServer } from '../src/main/help/server'
import { READ_MAX } from '../src/shared/help'

// Slice 152b (B5, B6): the three tools of the dozer-help server, through the handlers the dev fake SDK uses.

function page(id: string, title: string, sections: Array<[string, string]>): GuidePage {
  const list = sections.map(([heading, text]) => ({ heading, text }))
  return { id, title, sections: list, raw: list.map((s) => (s.heading ? `## ${s.heading}\n\n${s.text}` : s.text)).join('\n\n') }
}
const GUIDE: Guide = {
  pages: [
    page('accounts', 'Accounts', [['', '# Accounts\n\nAn account is a login.'], ['What it is', 'A Claude login.'], ['Tips', 'Add a second one.']]),
    page('schedules', 'Schedules', [['', '# Schedules'], ['What it is', 'A schedule starts a session on a timer.'], ['Tips', 'Use a watch schedule.']])
  ],
  changelog: null
}
const handlers = (guide: Guide = GUIDE) => helpHandlersOf(helpServer(guide, { current: '1.0.0', previous: null }, { assistant: false }))!

describe('search_docs', () => {
  it('an empty query and a 201 character query are the error of B5', () => {
    const h = handlers()
    expect(h.search({ query: '   ' })).toEqual({ text: 'Give a query of 1 to 200 characters.', isError: true })
    expect(h.search({ query: 'a'.repeat(201) })).toEqual({ text: 'Give a query of 1 to 200 characters.', isError: true })
    expect(h.search({})).toEqual({ text: 'Give a query of 1 to 200 characters.', isError: true })
  })

  it('no hit names the query and the page ids', () => {
    expect(handlers().search({ query: 'zebra' })).toEqual({ text: 'Nothing in the Dozer guide matches "zebra". Pages: accounts, schedules.', isError: false })
  })

  it('a hit is "<n>. <page> > <heading>", the excerpt indented by 3 spaces, blocks separated by an empty line, and the closing line', () => {
    const result = handlers().search({ query: 'schedule' })
    expect(result.isError).toBe(false)
    const lines = result.text.split('\n')
    // The three sections of the page tie (3 for the page id plus 1 for the text); section order breaks it.
    expect(lines[0]).toBe('1. schedules > (introduction)')
    expect(lines[1]).toBe('   # Schedules')
    expect(lines[2]).toBe('')
    expect(lines[3]).toBe('2. schedules > What it is')
    expect(lines[4]).toBe('   A schedule starts a session on a timer.')
    expect(lines.slice(-2)).toEqual(['', 'Read more with read_doc(page, section).'])
  })

  it('the introduction is shown as (introduction)', () => {
    const result = handlers().search({ query: 'login' })
    expect(result.text).toContain('accounts > (introduction)')
  })
})

describe('read_doc', () => {
  it('an unknown page is an error with the page ids', () => {
    expect(handlers().read({ page: 'nope' })).toEqual({ text: 'No page "nope". Pages: accounts, schedules.', isError: true })
  })

  it('an unknown section is an error with the headings', () => {
    expect(handlers().read({ page: 'schedules', section: 'zzz' })).toEqual({ text: 'No section "zzz" in schedules. Sections: What it is | Tips.', isError: true })
  })

  it('the page as it is on disk, ids compared lowercase and trimmed', () => {
    const result = handlers().read({ page: ' Schedules ' })
    expect(result).toEqual({ text: GUIDE.pages[1]!.raw, isError: false })
  })

  it('a known section is "## <heading>" and its text; headings compared lowercase and trimmed', () => {
    expect(handlers().read({ page: 'schedules', section: ' tips ' })).toEqual({ text: '## Tips\n\nUse a watch schedule.', isError: false })
  })

  it('(introduction) reads the introduction', () => {
    expect(handlers().read({ page: 'accounts', section: '(introduction)' }).text).toContain('An account is a login.')
  })

  it('a page over 20,000 characters is cut there with the last line of B5', () => {
    const big: Guide = { pages: [{ id: 'big', title: 'Big', sections: [{ heading: '', text: 'x' }], raw: 'x'.repeat(READ_MAX + 500) }], changelog: null }
    const result = handlers(big).read({ page: 'big' })
    expect(result.isError).toBe(false)
    expect(result.text).toBe(`${'x'.repeat(READ_MAX)}\n[Cut at 20,000 characters. Read one section with read_doc(page, section).]`)
  })

  it('the changelog is a page named changelog, and the page list includes it', () => {
    const withLog: Guide = { ...GUIDE, changelog: page('changelog', 'What is new', [['1.0.0 (2026-01-01)', '- First.']]) }
    const h = handlers(withLog)
    expect(h.read({ page: 'nope' }).text).toBe('No page "nope". Pages: accounts, schedules, changelog.')
    expect(h.read({ page: 'changelog', section: '1.0.0 (2026-01-01)' }).text).toBe('## 1.0.0 (2026-01-01)\n\n- First.')
  })
})

describe('a guide without pages', () => {
  it('answers "The Dozer guide is not part of this build." for search and read', () => {
    const h = handlers({ pages: [], changelog: null })
    const error = { text: 'The Dozer guide is not part of this build.', isError: true }
    expect(h.search({ query: 'schedule' })).toEqual(error)
    expect(h.read({ page: 'schedules' })).toEqual(error)
  })
})

describe('helpInstructions (B6)', () => {
  const BASE =
    'For a question about the Dozer app itself (this app: sessions, chats, spaces, schedules, links between sessions, accounts, profiles, settings), call search_docs and read_doc and answer from them. whats_new lists what changed between versions. If the guide does not cover it, say so.'
  const SENTENCE =
    ' A session works in its own folder; Dozer, the built-in operator at the top of the Operators section, can start sessions and schedules in any space, and your own operators in the spaces on their list.'

  it('the Assistant gets the base text only; a project session gets the extra sentence at the end', () => {
    expect(helpInstructions(true)).toBe(BASE)
    expect(helpInstructions(false)).toBe(BASE + SENTENCE)
    expect(helpInstructions(true)).not.toContain('Dozer Assistant')
    expect(helpInstructions(false)).not.toContain('Chats header')
  })
})
