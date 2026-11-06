import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OpenPathContext } from '../src/renderer/src/chat/openPath'
import { ToolCard } from '../src/renderer/src/chat/ToolCard'
import type { ViewBlock } from '../src/renderer/src/chat/model'

type ToolBlock = Extract<ViewBlock, { type: 'tool' }>
const block = (name: string, input: Record<string, unknown>): ToolBlock => ({ type: 'tool', id: 't1', name, input, result: null, children: [] }) as ToolBlock

function html(b: ToolBlock, open: boolean): string {
  const card = createElement(ToolCard, { block: b, live: false })
  return renderToStaticMarkup(open ? createElement(OpenPathContext.Provider, { value: () => undefined }, card) : card)
}

describe('path on a tool card (17b)', () => {
  it('with the context set, a Read card makes its summary a path button', () => {
    const out = html(block('Read', { file_path: '/p/src/a.ts' }), true)
    expect(out).toContain('tool-path')
    expect(out).toContain('/p/src/a.ts')
    expect(out).toContain('role="button"')
  })
  it('without the context nothing is clickable', () => {
    expect(html(block('Read', { file_path: '/p/src/a.ts' }), false)).not.toContain('tool-path')
  })
  it('a Bash card has no path button even with the context', () => {
    expect(html(block('Bash', { command: 'ls /p' }), true)).not.toContain('tool-path')
  })
  it('a NotebookEdit card uses notebook_path', () => {
    expect(html(block('NotebookEdit', { notebook_path: '/p/n.ipynb' }), true)).toContain('tool-path')
  })
})
