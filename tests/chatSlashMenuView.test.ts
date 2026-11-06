import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Composer } from '../src/renderer/src/chat/Composer'
import { draftStore } from '../src/renderer/src/chat/drafts'
import { SlashMenu } from '../src/renderer/src/chat/SlashMenu'
import type { AttachmentsApi } from '../src/renderer/src/chat/useAttachments'
import type { CommandList, CommandRow } from '../src/shared/contracts'
import type { CommandGroup } from '../src/shared/slashCommands'

const noop = (): void => undefined
const row = (name: string, description = '', argumentHint = '', builtin = false): CommandRow => ({ name, description, argumentHint, builtin, aliases: [] })

function render(list: CommandList, groups: CommandGroup[], highlight = 0): string {
  return renderToStaticMarkup(createElement(SlashMenu, { list, groups, highlight, onHighlight: noop, onPick: noop }))
}

describe('SlashMenu (slice 42, B16 and B17)', () => {
  it('T41 loading with no rows says so', () => {
    const out = render({ state: 'loading', commands: [] }, [])
    expect(out).toContain('Loading commands…')
    expect(out).toContain('role="listbox"')
    expect(out).toContain('aria-label="Commands"')
  })

  it('T42 failed with no rows says so', () => {
    expect(render({ state: 'failed', commands: [] }, [])).toContain('Commands could not be loaded.')
  })

  it('T43 rows but no group says there is no match', () => {
    const out = render({ state: 'ready', commands: [row('a')] }, [])
    expect(out).toContain('No matching commands')
    expect(out).not.toContain('Loading commands')
  })

  it('T44 titled groups show both headings, the bold name, the hint, the description and the full description as title', () => {
    const own = row('fake-plugin:review', 'Reviews code', '<file>')
    const built = row('compact', 'Compact the conversation', '', true)
    const out = render({ state: 'ready', commands: [own, built] }, [
      { title: 'Skills and commands', rows: [own] },
      { title: 'Built-in', rows: [built] }
    ])
    expect(out).toContain('Skills and commands')
    expect(out).toContain('Built-in')
    expect(out).toContain('<b class="slash-name">/fake-plugin:review</b>')
    expect(out).toContain('&lt;file&gt;')
    expect(out).toContain('>Reviews code<')
    expect(out).toContain('title="Reviews code"')
    expect(out).toContain('title="Compact the conversation"')
    expect(out.match(/role="option"/g)).toHaveLength(2)
  })

  it('T45 only the row at highlight is selected, and an untitled group prints no heading', () => {
    const rows = [row('one'), row('two'), row('three')]
    const out = render({ state: 'ready', commands: rows }, [{ title: null, rows }], 1)
    expect(out.match(/aria-selected="true"/g)).toHaveLength(1)
    expect(out.match(/aria-selected="false"/g)).toHaveLength(2)
    expect(out).toMatch(/aria-selected="true"[^>]*>(?:(?!role="option").)*\/two/)
    expect(out).not.toContain('slash-group-title')
  })
})

describe('Composer (slice 42, B10)', () => {
  it('T46 a restored draft that starts with / opens no menu, and the field stays', () => {
    const key = 'slash-composer-test'
    draftStore.setText(key, '/co')
    const attachments: AttachmentsApi = { items: [], delivery: [], notes: [], error: null, addFiles: async () => undefined, pick: async () => undefined, remove: noop, clear: noop }
    const out = renderToStaticMarkup(createElement(Composer, { draftKey: key, status: 'idle', waitingKind: null, attachments, onSend: noop, onStop: noop }))
    expect(out).not.toContain('slash-menu')
    expect(out).toContain('aria-label="Message"')
    expect(out).toContain('>/co</textarea>')
  })
})
