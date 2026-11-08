import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MessageList } from '../src/renderer/src/chat/MessageList'
import { reduceEvents } from '../src/renderer/src/chat/model'
import { PinnedPrompt } from '../src/renderer/src/chat/PinnedPrompt'
import type { ChatEvent } from '../src/shared/contracts'

const at = '2026-11-08T10:00:00.000Z'
const userEvent = (id: string, text: string): ChatEvent => ({ type: 'user_message', id, text, attachments: [], at })
const reply = (messageId: string): ChatEvent => ({
  type: 'assistant_message',
  messageId,
  blocks: [{ type: 'text', text: 'reply ' + messageId }],
  model: 'm',
  at
})

function html(events: ChatEvent[]): string {
  const view = reduceEvents(events)
  return renderToStaticMarkup(createElement(MessageList, { view, readOnly: true, onAnswer: () => undefined }))
}

const sections = (markup: string): string[] => markup.split('<section class="turn-group">').slice(1)

describe('MessageList turn groups', () => {
  it('T10 two turns give two sections, the pin before the bubble', () => {
    const markup = html([userEvent('u1', 'first'), reply('a1'), userEvent('u2', 'second'), reply('a2')])
    const parts = sections(markup)
    expect(parts).toHaveLength(2)
    for (const part of parts) {
      expect(part.indexOf('class="pinned-prompt"')).toBeGreaterThanOrEqual(0)
      expect(part.indexOf('class="pinned-prompt"')).toBeLessThan(part.indexOf('class="user-message"'))
    }
  })

  it('T11 the pin is hidden from assistive tech, unfocusable, flattened', () => {
    const markup = html([userEvent('u1', 'first line\nsecond'), reply('a1')])
    const pin = /<div class="pinned-prompt"[^>]*>.*?<\/div><\/div><\/div>/s.exec(markup)?.[0] ?? ''
    expect(pin).toContain('aria-hidden="true"')
    expect(pin).toContain('data-shown="false"')
    expect(pin).not.toContain('tabindex')
    expect(pin).not.toContain('title=')
    expect(pin).toContain('>first line second</div>')
  })

  it('T12 a user message with no text and no attachments has no pin', () => {
    const markup = html([userEvent('u1', ''), reply('a1')])
    expect(sections(markup)).toHaveLength(1)
    expect(markup).not.toContain('pinned-prompt')
  })

  it('T13 a leading notice is outside every section', () => {
    const markup = html([{ type: 'notice', level: 'info', text: 'lead notice', at }, userEvent('u1', 'hi'), reply('a1')])
    const section = markup.indexOf('<section class="turn-group">')
    expect(section).toBeGreaterThan(0)
    expect(markup.indexOf('lead notice')).toBeLessThan(section)
    expect(markup.slice(0, section)).not.toContain('</section>')
  })

  it('T14 PinnedPrompt with filesOnly and shown', () => {
    const markup = renderToStaticMarkup(createElement(PinnedPrompt, { text: 'a.pdf', filesOnly: true, shown: true, onClick: () => undefined }))
    expect(markup).toContain('class="pinned-prompt-bubble files"')
    expect(markup).toContain('data-shown="true"')
  })
})

const css = readFileSync(join(__dirname, '../src/renderer/src/chat/chat.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

function rules(): Array<{ selector: string; body: string }> {
  const out: Array<{ selector: string; body: string }> = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  for (const m of css.matchAll(re)) out.push({ selector: (m[1] ?? '').trim(), body: m[2] ?? '' })
  return out
}
function body(selector: string): string {
  const found = rules().find((r) => r.selector === selector)
  if (!found) throw new Error(`no rule for ${selector}`)
  return found.body
}

describe('chat.css pinned prompt', () => {
  it('T15 the pin, bubble, scroller and column rules', () => {
    const pin = body('.chat .pinned-prompt')
    expect(pin).toMatch(/position:\s*sticky/)
    expect(pin).toMatch(/top:\s*0\b/)
    expect(pin).toMatch(/height:\s*0\b/)
    expect(pin).toMatch(/margin-bottom:\s*-18px/)
    const bubble = body('.chat .pinned-prompt-bubble')
    expect(bubble).toMatch(/-webkit-line-clamp:\s*2/)
    expect(bubble).toMatch(/user-select:\s*none/)
    expect(body('.chat .chat-scroll')).toMatch(/scroll-padding-top:\s*80px/)
    expect(body('.chat .chat-scroll .chat-column')).toMatch(/isolation:\s*isolate/)
    const bad = rules().filter((r) => r.selector.includes('.chat-scroll') && /z-index/.test(r.body))
    expect(bad).toEqual([])
  })
})
