import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ToolCard } from '../src/renderer/src/chat/ToolCard'
import type { ViewBlock } from '../src/renderer/src/chat/model'

type ToolBlock = Extract<ViewBlock, { type: 'tool' }>

const css = readFileSync(join(__dirname, '../src/renderer/src/chat/chat.css'), 'utf8')

/** The declaration block of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const start = css.search(new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`, 'm'))
  if (start < 0) throw new Error(`no rule for ${selector}`)
  return css.slice(css.indexOf('{', start), css.indexOf('}', start))
}

function render(name: string, input: Record<string, unknown>): string {
  const block: ToolBlock = { type: 'tool', id: 't1', name, input, result: { content: 'ok', isError: false }, children: [] }
  return renderToStaticMarkup(createElement(ToolCard, { block, live: false }))
}

describe('ToolCard emphasis', () => {
  it('Skill card has tool-skill and the skill name', () => {
    const html = render('Skill', { skill: 'date-helpers', args: 'parse' })
    expect(html).toContain('tool-skill')
    expect(html).toContain('<span class="tool-name">Skill date-helpers</span>')
  })

  it('MCP card has tool-mcp and server and tool name', () => {
    const html = render('mcp__plugin_docs-kit_docs__search', { query: 'q' })
    expect(html).toContain('tool-mcp')
    expect(html).toContain('<span class="tool-name">docs · search</span>')
  })

  it('Bash card has neither', () => {
    const html = render('Bash', { command: 'ls' })
    expect(html).not.toContain('tool-skill')
    expect(html).not.toContain('tool-mcp')
    expect(html).toContain('<span class="tool-name">Bash</span>')
  })
})

describe('chat.css emphasis', () => {
  it('.chat defines the three variables', () => {
    const chat = rule('.chat')
    expect(chat).toContain('--c-user-bubble: color-mix(in srgb, var(--c-accent) 18%, var(--c-bg));')
    expect(chat).toContain('--c-tool-skill: color-mix(in srgb, var(--tool-skill) 16%, var(--c-bg));')
    expect(chat).toContain('--c-tool-mcp: color-mix(in srgb, var(--tool-mcp) 16%, var(--c-bg));')
  })

  it('the user bubble uses its own tint and stays left-aligned', () => {
    const bubble = rule('.chat .user-message')
    expect(bubble).toContain('background: var(--c-user-bubble)')
    expect(bubble).toContain('align-self: flex-start')
    expect(bubble).not.toContain('--c-surface')
  })

  it('Skill and MCP cards have their tint, other cards keep the surface', () => {
    expect(rule('.chat .tool-card.tool-skill')).toContain('var(--c-tool-skill)')
    expect(rule('.chat .tool-card.tool-mcp')).toContain('var(--c-tool-mcp)')
    expect(rule('.chat .tool-card')).toContain('var(--c-surface)')
  })
})
