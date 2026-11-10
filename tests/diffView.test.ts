import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { DiffCommit, DiffFile, SpaceDiff } from '../src/shared/contracts'
import { loadAppSettings } from '../src/main/appSettings/store'
import { parseSettingsChanges } from '../src/main/appSettings/validate'
import { EMPTY_LAYOUT } from '../src/renderer/src/workspace/layout'
import { TabStrip } from '../src/renderer/src/workspace/TabStrip'
import { DiffBody } from '../src/renderer/src/diff/DiffBody'
import { DiffList } from '../src/renderer/src/diff/DiffList'
import { pairRows, parsePatch } from '../src/renderer/src/diff/parsePatch'

const file = (path: string, over: Partial<DiffFile> = {}): DiffFile => ({ path, status: 'M', binary: false, tooLarge: null, patch: '@@ -1 +1 @@\n-a\n+b\n', ...over })
const commit = (n: number): DiffCommit => ({ hash: `h${n}`.padEnd(40, '0'), short: `abc123${n}`, author: 'Ann', date: '2026-11-09T10:30:00+00:00', subject: `subject ${n}`, files: [file(`f${n}.ts`)] })
const list = (diff: SpaceDiff, selected: string | null = null): string => renderToStaticMarkup(createElement(DiffList, { diff, selected, onSelect: () => undefined }))

describe('parsePatch', () => {
  it('P1 numbers the lines of a hunk', () => {
    const lines = parsePatch('@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d\n')
    expect(lines.map((l) => [l.kind, l.old, l.new])).toEqual([
      ['hunk', null, null],
      ['ctx', 1, 1],
      ['del', 2, null],
      ['add', null, 2],
      ['add', null, 3]
    ])
    expect(lines[1]?.text).toBe('a')
    expect(lines[0]?.text).toBe('@@ -1,2 +1,3 @@')
  })

  it('P1b a second hunk restarts the numbers; "\\ No newline" lines are dropped', () => {
    const lines = parsePatch('@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n@@ -10,2 +10,2 @@\n x\n-y\n+z\n')
    expect(lines.filter((l) => l.kind === 'hunk')).toHaveLength(2)
    expect(lines.map((l) => l.text)).not.toContain('\\ No newline at end of file')
    const x = lines.find((l) => l.text === 'x')
    expect([x?.old, x?.new]).toEqual([10, 10])
  })
})

describe('pairRows', () => {
  it('P4 pairs deletions with additions row by row and pads the shorter side', () => {
    const rows = pairRows(parsePatch('@@ -1 +1,3 @@\n-a\n+b\n+c\n+d\n'))
    expect(rows).toHaveLength(4)
    expect(rows[0]?.[0]?.kind).toBe('hunk')
    expect(rows[1]?.[0]?.kind).toBe('del')
    expect(rows[2]?.[0]).toBeNull()
    expect(rows[3]?.[0]).toBeNull()
    expect(rows.slice(1).map((r) => r[1]?.text)).toEqual(['b', 'c', 'd'])
  })

  it('P4b context lines pair with themselves', () => {
    const rows = pairRows(parsePatch('@@ -1,2 +1,2 @@\n a\n-b\n+c\n'))
    expect(rows[1]?.[0]?.kind).toBe('ctx')
    expect(rows[1]?.[1]?.kind).toBe('ctx')
    expect(rows[2]?.map((l) => l?.kind)).toEqual(['del', 'add'])
  })
})

describe('DiffList', () => {
  it('P2 section labels and the two notices', () => {
    const diff: SpaceDiff = { uncommitted: [file('a.ts'), file('b.ts'), file('c.ts', { status: 'R', oldPath: 'old.ts' })], notPushed: [commit(1), commit(2)], ahead: 6, olderNotShown: 4, truncated: true }
    const html = list(diff)
    expect(html).toContain('Uncommitted (3)')
    expect(html).toContain('Not pushed (6)')
    expect(html).toContain('and 4 older commits not shown')
    expect(html).toContain('Some changes are not shown')
    expect(html).toContain('abc1231')
    expect(html).toContain('subject 1')
    expect(html).toContain('Ann')
    expect(html).toContain('old.ts → c.ts')
  })

  it('P2b a section with no entries is left out', () => {
    const html = list({ uncommitted: [file('a.ts')], notPushed: [], ahead: 0, olderNotShown: 0, truncated: false })
    expect(html).toContain('Uncommitted (1)')
    expect(html).not.toContain('Not pushed')
  })

  it('P3 empty and error', () => {
    expect(list({ uncommitted: [], notPushed: [], ahead: 0, olderNotShown: 0, truncated: false })).toContain('No changes')
    const html = list({ error: 'git not found' })
    expect(html.replace(/<[^>]*>/g, '')).toBe('git not found')
  })

  it('P3b the selected row is marked', () => {
    const html = list({ uncommitted: [file('a.ts'), file('b.ts')], notPushed: [], ahead: 0, olderNotShown: 0, truncated: false }, 'u:b.ts')
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1)
  })
})

describe('DiffBody', () => {
  const body = (f: DiffFile, layout: 'unified' | 'split' = 'unified'): string => renderToStaticMarkup(createElement(DiffBody, { file: f, layout }))
  it('P6 binary and too large', () => {
    expect(body(file('x.bin', { binary: true, patch: '' }))).toContain('Binary file changed')
    expect(body(file('x.ts', { tooLarge: 4500, patch: '' }))).toContain('Diff too large (4500 lines)')
  })
  it('P7 unified marks additions, deletions and hunks; text is highlighted and escaped', () => {
    const html = body(file('x.ts', { patch: '@@ -1 +1 @@\n-const a = "<b>"\n+const b = 1\n' }))
    expect(html).toContain('df-hunk')
    expect(html).toContain('df-del')
    expect(html).toContain('df-add')
    expect(html).toContain('hljs-keyword')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;b&gt;')
  })
  it('P8 side by side has an old and a new column', () => {
    const html = body(file('x.ts', { patch: '@@ -1 +1,2 @@\n-a\n+b\n+c\n' }), 'split')
    expect(html).toContain('df-split')
    expect(html).toContain('df-empty')
  })
})

describe('diffLayout setting', () => {
  it('P5 defaults to unified and rejects other values', () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-difflayout-'))
    const f = join(dir, 'app-settings.json')
    writeFileSync(f, '{"usageMeter":false}')
    expect(loadAppSettings(f).diffLayout).toBe('unified')
    writeFileSync(f, '{"diffLayout":"split"}')
    expect(loadAppSettings(f).diffLayout).toBe('split')
    writeFileSync(f, '{"diffLayout":"wide"}')
    expect(loadAppSettings(f).diffLayout).toBe('unified')
    expect(() => parseSettingsChanges({ diffLayout: 'wide' })).toThrow('diffLayout must be unified or split')
    expect(parseSettingsChanges({ diffLayout: 'split' })).toEqual({ diffLayout: 'split' })
  })
})

describe('TabStrip branch button', () => {
  const noop = (): void => undefined
  const strip = (extra: { onOpenChanges?: () => void }): string =>
    renderToStaticMarkup(
      createElement(TabStrip, { tabs: [], layout: EMPTY_LAYOUT, name: 'r', width: 1000, splitDisabledReason: null, onSelect: noop, onOpenIn: noop, onDone: noop, onNew: noop, onToggleSplit: noop, branch: 'main', changes: { changed: 0, ahead: 0, state: null }, ...extra })
    )
  it('P9 with onOpenChanges the label is a button, also on a clean branch; without it stays a span', () => {
    const withButton = strip({ onOpenChanges: noop })
    expect(withButton).toMatch(/<button type="button" class="ws-branch" title="Branch: main" aria-label="Branch: main"/)
    expect(withButton).toContain('⎇ main')
    expect(strip({})).toMatch(/<span class="ws-branch"/)
  })
})
