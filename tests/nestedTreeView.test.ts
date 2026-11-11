import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { NestedRows } from '../src/renderer/src/nested/NestedRows'
import type { SessionSummary } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

function buttons(node: ReactNode, out: ReactElement<{ className?: string; onClick?: () => void }>[] = []): ReactElement<{ className?: string; onClick?: () => void }>[] {
  if (Array.isArray(node)) node.forEach((n) => buttons(n, out))
  else if (isValidElement(node)) {
    const el = node as ReactElement<{ className?: string; onClick?: () => void; children?: ReactNode }>
    if (el.type === 'button') out.push(el)
    buttons(el.props.children, out)
  }
  return out
}

function props(active: SessionSummary[], over: Partial<Parameters<typeof NestedRows>[0]> = {}): Parameters<typeof NestedRows>[0] {
  return { active, activeId: null, onSelectSession: () => undefined, onSelectHistory: () => undefined, onContextMenu: () => undefined, ...over }
}

describe('nested rows in the sidebar (slice 62b, B25)', () => {
  const parent = summary({ id: 'P', title: 'Parent one' })
  const child = summary({ id: 'C', title: 'Child one', parentSessionId: 'P' })

  it('V1 the child row has class child and the arrow before the badge', () => {
    const html = renderToStaticMarkup(createElement(NestedRows, props([parent, child])))
    expect(html).toMatch(/class="sp-session child"/)
    expect(html).toContain('<span class="sp-child-mark" aria-hidden="true">↳</span>')
    const row = html.slice(html.indexOf('sp-session child'))
    expect(row.indexOf('sp-child-mark')).toBeLessThan(row.indexOf('tr-badge'))
    expect(html.indexOf('Parent one')).toBeLessThan(html.indexOf('Child one'))
    // the parent row is plain
    expect(html.slice(0, html.indexOf('Parent one'))).not.toContain('sp-child-mark')
  })

  it('V2 a Done parent in active is dimmed and its click selects the history route', () => {
    const doneParent = summary({ id: 'P', title: 'Parent one', status: 'done' })
    const onSelectSession = vi.fn()
    const onSelectHistory = vi.fn()
    const tree = NestedRows(props([doneParent, child], { onSelectSession, onSelectHistory }))
    const html = renderToStaticMarkup(createElement(NestedRows, props([doneParent, child])))
    expect(html).toContain('done-parent')
    expect(html.match(/done-parent/g)).toHaveLength(1)
    const [first, second] = buttons(tree)
    expect(first!.props.className).toContain('done-parent')
    first!.props.onClick!()
    expect(onSelectHistory).toHaveBeenCalledWith('P')
    expect(onSelectSession).not.toHaveBeenCalled()
    second!.props.onClick!()
    expect(onSelectSession).toHaveBeenCalledWith('C')
  })

  it('V3 a row without a parent keeps the old markup and the selected class', () => {
    const html = renderToStaticMarkup(createElement(NestedRows, props([parent], { activeId: 'P' })))
    expect(html).toContain('class="sp-session selected"')
    expect(html).not.toContain('child')
  })
})
