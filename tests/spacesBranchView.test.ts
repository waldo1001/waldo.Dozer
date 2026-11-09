import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as BranchLabel from '../src/renderer/src/spaces/BranchLabel'
import { branchText, branchTitle } from '../src/renderer/src/spaces/BranchLabel'
import { EMPTY_LAYOUT } from '../src/renderer/src/workspace/layout'
import { TabStrip } from '../src/renderer/src/workspace/TabStrip'

const noop = (): void => undefined
function strip(extra: { branch?: string | null }): string {
  return renderToStaticMarkup(
    createElement(TabStrip, { tabs: [], layout: EMPTY_LAYOUT, name: 'r', width: 1000, splitDisabledReason: null, onSelect: noop, onOpenIn: noop, onDone: noop, onNew: noop, onToggleSplit: noop, ...extra })
  )
}

describe('branch text', () => {
  it('V1 text and title', () => {
    expect(branchText('main')).toBe('⎇ main')
    expect(branchTitle('main')).toBe('Branch: main')
  })
})

describe('sidebar (decision 495)', () => {
  it('V8 the Spaces sidebar shows no branch; only the tab strip does', () => {
    const section = readFileSync(join(__dirname, '../src/renderer/src/spaces/SpacesSection.tsx'), 'utf8')
    expect(section).not.toMatch(/branch|BranchLabel|SpaceSubline/i)
    expect(Object.keys(BranchLabel)).not.toContain('SpaceSubline')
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
