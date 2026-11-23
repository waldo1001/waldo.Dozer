import { describe, expect, it } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { mentionedPaths, parseFileUrl, parseLinkTarget, parsePathRef, pathFromToolInput, resolveDocLink, resolvePathRef } from '../src/shared/chatPaths'

describe('tool paths', () => {
  it('Read, Edit, Write and MultiEdit use file_path, NotebookEdit notebook_path, Bash none', () => {
    expect(pathFromToolInput('Read', { file_path: '/a/r.ts' })).toBe('/a/r.ts')
    expect(pathFromToolInput('Edit', { file_path: '/a/e.ts' })).toBe('/a/e.ts')
    expect(pathFromToolInput('Write', { file_path: '/a/w.ts' })).toBe('/a/w.ts')
    expect(pathFromToolInput('MultiEdit', { file_path: '/a/m.ts' })).toBe('/a/m.ts')
    expect(pathFromToolInput('NotebookEdit', { notebook_path: '/a/n.ipynb' })).toBe('/a/n.ipynb')
    expect(pathFromToolInput('Bash', { command: 'ls /a' })).toBeNull()
  })
  it('a missing, empty or non-string input is null', () => {
    expect(pathFromToolInput('Read', {})).toBeNull()
    expect(pathFromToolInput('Read', { file_path: '' })).toBeNull()
    expect(pathFromToolInput('Read', { file_path: 7 })).toBeNull()
  })
})

describe('path refs', () => {
  it('accepts absolute, home, dot and relative-with-slash paths', () => {
    expect(parsePathRef('/a/b')).toEqual({ path: '/a/b', line: null })
    expect(parsePathRef('~/x')).toEqual({ path: '~/x', line: null })
    expect(parsePathRef('./x')).toEqual({ path: './x', line: null })
    expect(parsePathRef('../x')).toEqual({ path: '../x', line: null })
    expect(parsePathRef('src/a.ts')).toEqual({ path: 'src/a.ts', line: null })
  })
  it('splits a :line suffix', () => {
    expect(parsePathRef('src/a.ts:12')).toEqual({ path: 'src/a.ts', line: 12 })
    expect(parsePathRef('/a/b.ts:3')).toEqual({ path: '/a/b.ts', line: 3 })
  })
})

describe('not paths', () => {
  it('urls, words with spaces, bare words and over-long strings are null', () => {
    expect(parsePathRef('https://x/y')).toBeNull()
    expect(parsePathRef('http://x/y')).toBeNull()
    expect(parsePathRef('mailto:a@b.c')).toBeNull()
    expect(parsePathRef('a b')).toBeNull()
    expect(parsePathRef('foo')).toBeNull()
    expect(parsePathRef('/' + 'a'.repeat(512))).toBeNull()
    expect(parsePathRef('a/`b')).toBeNull()
    expect(parsePathRef('')).toBeNull()
  })
  it('exactly 512 characters is still a path', () => {
    expect(parsePathRef('/' + 'a'.repeat(511))).not.toBeNull()
  })
})

describe('resolve', () => {
  it('home, relative and dot-dot against the project', () => {
    expect(resolvePathRef({ path: '~/x', line: null }, '/p', '/h')).toBe('/h/x')
    expect(resolvePathRef({ path: 'a/b', line: null }, '/p', '/h')).toBe('/p/a/b')
    expect(resolvePathRef({ path: '../q', line: null }, '/p', '/h')).toBe('/q')
    expect(resolvePathRef({ path: './z', line: 4 }, '/p', '/h')).toBe('/p/z')
    expect(resolvePathRef({ path: '/abs//x/../y', line: null }, '/p', '/h')).toBe('/abs/y')
  })
  it('never climbs above the root', () => {
    expect(resolvePathRef({ path: '../../../x', line: null }, '/p', '/h')).toBe('/x')
  })
})

describe('mentioned', () => {
  const assistant = (blocks: Extract<ChatEvent, { type: 'assistant_message' }>['blocks']): ChatEvent => ({
    type: 'assistant_message',
    messageId: 'm1',
    blocks,
    model: 'm',
    at: '2026-11-06T00:00:00.000Z'
  })
  it('a code span, a link target and a Read tool_use are all found', () => {
    const event = assistant([
      { type: 'text', text: 'See `src/a.ts:9` and [the doc](./l.md) please.' },
      { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/abs/read.ts' } }
    ])
    expect(mentionedPaths(event).sort()).toEqual(['./l.md', '/abs/read.ts', 'src/a.ts'].sort())
  })
  it('a plain word, a url and a Bash command give none', () => {
    const event = assistant([
      { type: 'text', text: 'Just words, `foo` and [site](https://x.y/z).' },
      { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'ls /etc' } }
    ])
    expect(mentionedPaths(event)).toEqual([])
  })
  it('other events give none', () => {
    expect(mentionedPaths({ type: 'user_message', id: 'u', text: 'see `src/a.ts`', attachments: [], at: '2026-11-06T00:00:00.000Z' })).toEqual([])
  })
})

describe('file:// links (slice 91, P8, P11, P13)', () => {
  it('file:/// and file://localhost are absolute paths', () => {
    expect(parsePathRef('file:///Users/x/a.md')).toEqual({ path: '/Users/x/a.md', line: null })
    expect(parsePathRef('file://localhost/Users/x/a.md')).toEqual({ path: '/Users/x/a.md', line: null })
    expect(parsePathRef('file://server/share/a.md')).toBeNull()
  })
  it('decodes percent escapes, spaces included, and takes the scheme in any case', () => {
    expect(parsePathRef('file:///Users/x/a%20b/c.md')).toEqual({ path: '/Users/x/a b/c.md', line: null })
    expect(parsePathRef('FILE:///Users/x/a.md')).toEqual({ path: '/Users/x/a.md', line: null })
  })
  it('#L<n> and #L<n>-L<m> give the line, other fragments and queries are dropped', () => {
    expect(parsePathRef('file:///Users/x/a.ts#L12')).toEqual({ path: '/Users/x/a.ts', line: 12 })
    expect(parsePathRef('file:///Users/x/a.ts#L12-L20')).toEqual({ path: '/Users/x/a.ts', line: 12 })
    expect(parsePathRef('file:///Users/x/a.ts#intro')).toEqual({ path: '/Users/x/a.ts', line: null })
    expect(parsePathRef('file:///Users/x/a.ts?q=1')).toEqual({ path: '/Users/x/a.ts', line: null })
  })
  it('refuses control characters, a backtick, the root alone and a broken escape', () => {
    expect(parsePathRef('file:///Users/x/a%0Ab.md')).toBeNull()
    expect(parsePathRef('file:///Users/x/a%60b.md')).toBeNull()
    expect(parsePathRef('file:///')).toBeNull()
    expect(parsePathRef('file:///Users/x/%E0%A4%A')).toBeNull()
    expect(parseFileUrl('file:///Users/x/' + 'a'.repeat(600))).toBeNull()
  })
  it('keeps the rules for everything else', () => {
    expect(parsePathRef('a b/c.md')).toBeNull()
    expect(parsePathRef('https://x/y')).toBeNull()
  })
  it('a file:// link target in an assistant text is a mentioned path', () => {
    const event: ChatEvent = {
      type: 'assistant_message',
      messageId: 'm1',
      blocks: [{ type: 'text', text: 'see [R](file:///Users/x/m/README.md)' }],
      model: 'm',
      at: '2026-11-06T00:00:00.000Z'
    }
    expect(mentionedPaths(event)).toContain('/Users/x/m/README.md')
  })
})

describe('resolveDocLink (slice 91, B2)', () => {
  it('relative links resolve against the file folder, absolute ones stay', () => {
    expect(resolveDocLink('WHSESCAN.md', '/u/m')).toEqual({ path: '/u/m/WHSESCAN.md', line: null })
    expect(resolveDocLink('../a.md', '/u/m')).toEqual({ path: '/u/a.md', line: null })
    expect(resolveDocLink('./s/b.md#L3', '/u/m')).toEqual({ path: '/u/m/s/b.md', line: 3 })
    expect(resolveDocLink('/abs/d.md', '/u/m')).toEqual({ path: '/abs/d.md', line: null })
    expect(resolveDocLink('~/e.md', '/u/m')).toEqual({ path: '~/e.md', line: null })
    expect(resolveDocLink('file:///Users/y/c.md', '/u/m')).toEqual({ path: '/Users/y/c.md', line: null })
  })
  it('anchors, empty, other schemes and whitespace give null', () => {
    for (const href of ['#top', '', 'https://x', 'mailto:a@b', 'a%20b.md']) expect(resolveDocLink(href, '/u/m')).toBeNull()
  })
})

describe('plain markdown link targets (decision 1067 amended)', () => {
  it('a percent-encoded space is decoded and allowed', () => {
    expect(parseLinkTarget('/Users/x/iFacto%20Troubleshooting/R.md')).toEqual({ path: '/Users/x/iFacto Troubleshooting/R.md', line: null })
    expect(parseLinkTarget('./a%20b/c.md')).toEqual({ path: './a b/c.md', line: null })
  })
  it('#L<n> and #L<n>-L<m> give the line, other fragments and queries are dropped', () => {
    expect(parseLinkTarget('/a/b.al#L39')).toEqual({ path: '/a/b.al', line: 39 })
    expect(parseLinkTarget('/a/b%20c/R.md#L12-L20')).toEqual({ path: '/a/b c/R.md', line: 12 })
    expect(parseLinkTarget('/a/b.md#intro')).toEqual({ path: '/a/b.md', line: null })
    expect(parseLinkTarget('/a/b.md?x=1')).toEqual({ path: '/a/b.md', line: null })
  })
  it('a :line suffix still works', () => {
    expect(parseLinkTarget('src/a.ts:12')).toEqual({ path: 'src/a.ts', line: 12 })
  })
  it('decodes once, never twice', () => {
    expect(parseLinkTarget('./a%2520b.md')).toEqual({ path: './a%20b.md', line: null })
  })
  it('file:// goes through parseFileUrl', () => {
    expect(parseLinkTarget('file:///Users/x/a%20b.md#L3')).toEqual({ path: '/Users/x/a b.md', line: 3 })
  })
  it('anchors, other schemes, bad escapes, control characters, backticks, bare words and over-long paths are null', () => {
    for (const href of ['', '#top', 'https://x/y', 'mailto:a@b', '/a/%E0%A4%A', '/a/b%0Ac', '/a/b%09c', '/a/%60b', 'foo', 'a%20b', '/', '/' + 'a'.repeat(512)]) {
      expect(parseLinkTarget(href)).toBeNull()
    }
  })
  it('code spans keep the no-whitespace rule', () => {
    expect(parsePathRef('/a/b c.md')).toBeNull()
  })
  it('mentionedPaths grants the decoded path of an encoded link, without its #L fragment', () => {
    const event: ChatEvent = {
      type: 'assistant_message',
      messageId: 'm2',
      blocks: [{ type: 'text', text: '- [R.md](/Users/x/iFacto%20T/R.md)\n- [C](/Users/x/C.al#L39)' }],
      model: 'm',
      at: '2026-11-23T00:00:00.000Z'
    }
    expect(mentionedPaths(event).sort()).toEqual(['/Users/x/C.al', '/Users/x/iFacto T/R.md'])
  })
})

describe('link targets: click and grant agree (review of decision 1114)', () => {
  const assistantText = (text: string): ChatEvent => ({
    type: 'assistant_message',
    messageId: 'm3',
    blocks: [{ type: 'text', text }],
    model: 'm',
    at: '2026-11-23T00:00:00.000Z'
  })
  it('a lone % is a literal percent on both sides, as micromark encodes it', () => {
    expect(parseLinkTarget('/a/100%.md')).toEqual({ path: '/a/100%.md', line: null })
    expect(parseLinkTarget('/a/100%25.md')).toEqual({ path: '/a/100%.md', line: null })
    expect(mentionedPaths(assistantText('[x](/a/100%.md)'))).toEqual(['/a/100%.md'])
  })
  it('an angle-bracket target is granted by its inner text', () => {
    expect(mentionedPaths(assistantText('[x](</a b/c.md>) and [y](</d/e.al#L4>)')).sort()).toEqual(['/a b/c.md', '/d/e.al'])
  })
  it('every C0 control, DEL and bidi override is null', () => {
    for (const href of ['/a/b%0Bc.md', '/a/b%7Fc.md', '/a/exe%E2%80%AE.md', '/a/x%E2%81%A6y.md']) expect(parseLinkTarget(href)).toBeNull()
  })
})
