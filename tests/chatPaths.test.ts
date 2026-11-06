import { describe, expect, it } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { mentionedPaths, parsePathRef, pathFromToolInput, resolvePathRef } from '../src/shared/chatPaths'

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
