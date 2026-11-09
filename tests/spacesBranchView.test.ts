import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SpaceSubline, branchText, branchTitle } from '../src/renderer/src/spaces/BranchLabel'
import { EMPTY_LAYOUT } from '../src/renderer/src/workspace/layout'
import { TabStrip } from '../src/renderer/src/workspace/TabStrip'

const noop = (): void => undefined
function strip(extra: { branch?: string | null }): string {
  return renderToStaticMarkup(
    createElement(TabStrip, { tabs: [], layout: EMPTY_LAYOUT, name: 'r', width: 1000, splitDisabledReason: null, onSelect: noop, onOpenIn: noop, onDone: noop, onNew: noop, onToggleSplit: noop, ...extra })
  )
}
const subline = (branch: string | null, hint: string | null): string => renderToStaticMarkup(createElement(SpaceSubline, { branch, hint }))

describe('branch text', () => {
  it('V1 text and title', () => {
    expect(branchText('main')).toBe('⎇ main')
    expect(branchTitle('main')).toBe('Branch: main')
  })
})

describe('SpaceSubline', () => {
  it('V2 branch and hint in one line', () => {
    const html = subline('main', '~/Src')
    expect(html.match(/class="sp-hint"/g)).toHaveLength(1)
    expect(html).toContain('class="sp-branch"')
    expect(html).toContain('title="Branch: main"')
    expect(html).toContain('aria-label="Branch: main"')
    expect(html.replace(/<[^>]+>/g, '')).toBe('⎇ main · ~/Src')
  })
  it('V3 hint only', () => {
    const html = subline(null, '~/Src')
    expect(html).toBe('<span class="sp-hint">~/Src</span>')
  })
  it('V4 branch only', () => {
    const html = subline('main', null)
    expect(html).toContain('⎇ main')
    expect(html).not.toContain('·')
  })
  it('V5 nothing', () => {
    expect(subline(null, null)).toBe('')
  })
})

describe('TabStrip branch label', () => {
  it('V6 shows the label before +', () => {
    const html = strip({ branch: 'feat/x' })
    expect(html).toContain('class="ws-branch"')
    expect(html).toContain('title="Branch: feat/x"')
    expect(html).toContain('⎇ feat/x')
    expect(html.indexOf('ws-branch')).toBeLessThan(html.indexOf('aria-label="New session in r"'))
  })
  it('V7 no label for null or omitted', () => {
    expect(strip({ branch: null })).not.toContain('ws-branch')
    expect(strip({})).not.toContain('ws-branch')
  })
})
