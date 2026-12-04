import { describe, expect, it } from 'vitest'
import { versionSections, whatsNewText } from '../src/main/help/changelog'
import type { GuidePage } from '../src/main/help/guide'
import { helpHandlersOf, helpServer } from '../src/main/help/server'

// Slice 152b (B5, whats_new): the version sections of the changelog and the tool's text.

function changelogOf(versions: string[], extra: Array<[string, string]> = []): GuidePage {
  const sections = [
    { heading: '', text: '# What is new in Claunes Agents' },
    { heading: 'Unreleased', text: '- Not yet.' },
    ...versions.map((v, i) => ({ heading: `${v} (2026-01-${String(20 - i).padStart(2, '0')})`, text: `- Change of ${v}.\n- Second line of ${v}.` })),
    ...extra.map(([heading, text]) => ({ heading, text }))
  ]
  return { id: 'changelog', title: 'What is new', sections, raw: '' }
}

// 12 versions newer than 1.0.0, newest first: 1.12.0 ... 1.1.0, then 1.0.0.
const NEWER = Array.from({ length: 12 }, (_, i) => `1.${12 - i}.0`)
const FULL = changelogOf([...NEWER, '1.0.0'], [['Earlier versions', 'Old things.']])

const handlersFor = (changelog: GuidePage | null, versions: { current: string; previous: string | null }) =>
  helpHandlersOf(helpServer({ pages: [], changelog }, versions, { assistant: false }))!

describe('versionSections', () => {
  it('skips Unreleased, Earlier versions and the introduction, keeps order, version, date and text', () => {
    const sections = versionSections(FULL)
    expect(sections).toHaveLength(13)
    expect(sections[0]).toEqual({ version: '1.12.0', date: '2026-01-20', text: '- Change of 1.12.0.\n- Second line of 1.12.0.' })
    expect(sections.map((s) => s.version)).not.toContain('Unreleased')
    expect(sections[12]!.version).toBe('1.0.0')
  })
})

describe('whats_new (B5)', () => {
  it('sinceVersion 1.0.0 on 12 newer versions returns 10 sections and the left-out line', () => {
    const text = whatsNewText(FULL, { current: '1.12.0', previous: null }, '1.0.0').text
    const lines = text.split('\n')
    expect(lines[0]).toBe('What is new since 1.0.0:')
    expect(text.match(/^## /gm)).toHaveLength(10)
    expect(text).toContain('## 1.12.0 (2026-01-20)')
    expect(text).toContain('## 1.3.0')
    expect(text).not.toContain('## 1.2.0')
    expect(text).not.toContain('## 1.0.0')
    expect(lines[lines.length - 1]).toBe('[2 versions before 1.3.0 are left out.]')
    expect(text).not.toContain('Not yet')
    expect(text).not.toContain('Old things')
  })

  it('without sinceVersion and a previous version the first line is "What is new since <previous>:" and only newer versions follow', () => {
    const result = whatsNewText(FULL, { current: '1.12.0', previous: '1.10.0' }, undefined)
    expect(result.isError).toBe(false)
    expect(result.text.split('\n')[0]).toBe('What is new since 1.10.0:')
    expect(result.text).toContain('## 1.11.0')
    expect(result.text).not.toContain('## 1.10.0')
    expect(result.text).not.toContain('left out')
  })

  it('with previous null it is "What is new in Claunes <current>:" and the newest section alone', () => {
    const result = whatsNewText(FULL, { current: '1.12.0', previous: null }, undefined)
    expect(result.text.split('\n')[0]).toBe('What is new in Claunes 1.12.0:')
    expect(result.text.match(/^## /gm)).toHaveLength(1)
    expect(result.text).toContain('## 1.12.0 (2026-01-20)')
  })

  it('nothing newer gives "Nothing is new since 1.2.0. This is Claunes 1.2.0."', () => {
    const changelog = changelogOf(['1.2.0', '1.1.0'])
    expect(whatsNewText(changelog, { current: '1.2.0', previous: null }, '1.2.0')).toEqual({ text: 'Nothing is new since 1.2.0. This is Claunes 1.2.0.', isError: false })
  })

  it('a sinceVersion that is not X.Y.Z is the error of B5', () => {
    expect(whatsNewText(FULL, { current: '1.12.0', previous: null }, 'abc')).toEqual({ text: 'Give sinceVersion as X.Y.Z.', isError: true })
  })

  it('through the handler: no changelog is the error "The list of what is new is not part of this build."', () => {
    expect(handlersFor(null, { current: '1.0.0', previous: null }).whatsNew({})).toEqual({ text: 'The list of what is new is not part of this build.', isError: true })
  })

  it('through the handler: input without sinceVersion uses previous; a non-string sinceVersion is the error', () => {
    const h = handlersFor(FULL, { current: '1.12.0', previous: '1.11.0' })
    expect(h.whatsNew({}).text.split('\n')[0]).toBe('What is new since 1.11.0:')
    expect(h.whatsNew({ sinceVersion: 7 })).toEqual({ text: 'Give sinceVersion as X.Y.Z.', isError: true })
  })
})
