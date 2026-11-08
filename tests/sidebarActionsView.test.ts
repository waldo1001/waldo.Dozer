import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ActionIcon } from '../src/renderer/src/sidebarActions/ActionIcon'

const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('ActionIcon', () => {
  it('session: a window rect with the action-icon class, hidden from assistive tech', () => {
    const html = renderToStaticMarkup(createElement(ActionIcon, { kind: 'session' }))
    expect(html).toContain('class="action-icon"')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('<rect')
  })

  it('chat: no rect, two paths', () => {
    const html = renderToStaticMarkup(createElement(ActionIcon, { kind: 'chat' }))
    expect(html).not.toContain('<rect')
    expect(html.match(/<path/g)).toHaveLength(2)
  })
})

describe('sidebar markup (source)', () => {
  const spaces = src('spaces/SpacesSection.tsx')

  it('SpacesSection: no bottom bar, session icon with shortcut tooltip', () => {
    expect(spaces).not.toContain('ov-sidebar-foot')
    expect(spaces).not.toContain('<kbd>')
    expect(spaces).toContain('title="New session (⌘N)"')
  })

  it('ChatsSection carries the chat icon and its tooltip', () => {
    const chats = src('chats/ChatsSection.tsx')
    expect(chats).toContain('title="New chat (⌘⇧N)"')
    expect(chats).toContain('<ActionIcon kind="chat"')
  })

  it('Sidebar renders profileActions after the row button, before </li>', () => {
    const sidebar = src('shell/Sidebar.tsx')
    expect(sidebar).toMatch(/<\/button>\s*\{profileActions\?\.\(profile\)\}\s*<\/li>/)
  })

  it('App wires profileActions and the css drops the footer', () => {
    expect(src('App.tsx')).toContain('profileActions=')
    expect(readFileSync(join(__dirname, '../src/renderer/src/overview/overview.css'), 'utf8')).not.toContain('ov-sidebar-foot')
  })

  it('SpacesSection has the empty note and passes keepPath', () => {
    expect(spaces).toContain('No open sessions.')
    expect(spaces).toMatch(/visibleSpaces\([^)]*keepPath/)
  })
})
