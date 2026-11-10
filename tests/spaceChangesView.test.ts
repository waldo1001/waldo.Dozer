import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { SpaceChanges } from '../src/shared/contracts'
import { changesTitle } from '../src/renderer/src/spaces/BranchLabel'
import { EMPTY_LAYOUT } from '../src/renderer/src/workspace/layout'
import { TabStrip } from '../src/renderer/src/workspace/TabStrip'

const noop = (): void => undefined
function strip(extra: { branch?: string | null; changes?: SpaceChanges | null }): string {
  return renderToStaticMarkup(
    createElement(TabStrip, { tabs: [], layout: EMPTY_LAYOUT, name: 'r', width: 1000, splitDisabledReason: null, onSelect: noop, onOpenIn: noop, onDone: noop, onNew: noop, onToggleSplit: noop, ...extra })
  )
}

describe('changesTitle', () => {
  it('V1 wording', () => {
    expect(changesTitle('main', null)).toBe('Branch: main')
    expect(changesTitle('main', { changed: 3, ahead: 2, state: null })).toBe('Branch: main · 3 changed · 2 not pushed')
    expect(changesTitle('main', { changed: 0, ahead: 2, state: 'merging' })).toBe('Branch: main (merging) · 2 not pushed')
  })
})

describe('TabStrip changes', () => {
  it('V2 shows the counts inside the branch label', () => {
    const html = strip({ branch: 'main', changes: { changed: 3, ahead: 2, state: null } })
    expect(html).toContain('⎇ main')
    expect(html).toMatch(/class="ws-dirty"[^>]*>● 3</)
    expect(html).toMatch(/class="ws-ahead"[^>]*>↑2</)
    expect(html).toContain('title="Branch: main · 3 changed · 2 not pushed"')
    expect(html).toContain('aria-label="Branch: main · 3 changed · 2 not pushed"')
    expect(html.indexOf('ws-branch')).toBeLessThan(html.indexOf('aria-label="New session in r"'))
  })
  it('V3 zero counts and null show nothing extra', () => {
    for (const changes of [{ changed: 0, ahead: 0, state: null } as SpaceChanges, null]) {
      const html = strip({ branch: 'main', changes })
      expect(html).not.toContain('ws-dirty')
      expect(html).not.toContain('ws-ahead')
      expect(html).toContain('title="Branch: main"')
    }
  })
  it('V4 a rebase shows in the name', () => {
    expect(strip({ branch: 'main', changes: { changed: 0, ahead: 0, state: 'rebasing' } })).toContain('⎇ main (rebasing)')
  })
})
