import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { settings: { get: vi.fn(), update: vi.fn() }, on: () => () => undefined, diagnostics: { get: vi.fn() } } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ select: vi.fn() }) }))

import { Composer } from '../src/renderer/src/chat/Composer'
import { ComposerGhost } from '../src/renderer/src/chat/ComposerGhost'
import { draftStore } from '../src/renderer/src/chat/drafts'
import { suggestionDismissals } from '../src/renderer/src/chat/suggestion'
import { MessageSuggestionsCard } from '../src/renderer/src/shell/SettingsScreen'
import type { WaitingKind } from '../src/shared/contracts'
import type { AttachmentsApi } from '../src/renderer/src/chat/useAttachments'

const noop = (): void => undefined
const attachments: AttachmentsApi = { items: [], delivery: [], notes: [], error: null, addFiles: async () => undefined, pick: async () => undefined, remove: noop, clear: noop }
const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8')
const code = (path: string): string => src(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const SUGGESTION = { id: 'u1', text: 'Run the tests' }
let n = 0
function render(over: { suggestion?: { id: string; text: string } | null; waitingKind?: WaitingKind | null; text?: string; key?: string } = {}): { out: string; key: string } {
  const key = over.key ?? `suggestion-view-${++n}`
  if (over.text) draftStore.setText(key, over.text)
  const out = renderToStaticMarkup(
    createElement(Composer, { draftKey: key, status: 'idle', waitingKind: over.waitingKind ?? null, attachments, onSend: noop, onStop: noop, ...(over.suggestion !== undefined ? { suggestion: over.suggestion } : {}) })
  )
  return { out, key }
}

describe('ComposerGhost and Composer (slice 150b)', () => {
  it('V1 the ghost markup', () => {
    const out = renderToStaticMarkup(createElement(ComposerGhost, { text: 'Run the tests' }))
    expect(out).toContain('class="composer-ghost"')
    expect(out).toContain('aria-hidden="true"')
    expect(out).toContain('<span class="cg-text">Run the tests</span>')
    expect(out).toContain('<kbd class="cg-key">Tab</kbd>')
  })
  it('V2 an empty box with a suggestion shows the ghost and describes it', () => {
    const { out } = render({ suggestion: SUGGESTION })
    expect(out).toContain('composer-ghost')
    expect(out).toContain('placeholder=""')
    expect(out).toContain('aria-description="Suggestion: Run the tests. Press Tab to use it."')
    expect(out).toContain('aria-label="Message"')
  })
  it('V3 without a suggestion the placeholder stays', () => {
    const { out } = render()
    expect(out).not.toContain('composer-ghost')
    expect(out).toContain('placeholder="Reply to Claude, or drop files here"')
    expect(out).not.toContain('aria-description')
  })
  it('V4 a draft text hides it', () => {
    const { out } = render({ suggestion: SUGGESTION, text: 'hello' })
    expect(out).not.toContain('composer-ghost')
    expect(out).not.toContain('aria-description')
  })
  it('V5 a dropped suggestion is hidden', () => {
    const key = 'suggestion-view-dropped'
    suggestionDismissals.drop(key, 'u1')
    const { out } = render({ suggestion: SUGGESTION, key })
    expect(out).not.toContain('composer-ghost')
    expect(out).toContain('placeholder="Reply to Claude, or drop files here"')
  })
  it('V6 a waiting question hides it', () => {
    const { out } = render({ suggestion: SUGGESTION, waitingKind: 'question' })
    expect(out).not.toContain('composer-ghost')
    expect(out).toContain('placeholder="Answer above, or write to skip the question"')
  })
})

describe('wiring (slice 150b)', () => {
  it('V7 Composer handles Tab and Esc between the slash menu and the Enter rule', () => {
    const c = code('chat/Composer.tsx')
    for (const text of ["event.key === 'Tab' && !event.shiftKey", 'draftStore.setText(draftKey, ghost.text)', 'suggestionDismissals.drop(draftKey, ghost.id)', 'fieldHeight(']) expect(c).toContain(text)
    const at = c.indexOf('draftStore.setText(draftKey, ghost.text)')
    expect(at).toBeGreaterThan(c.indexOf('pickRow(menuRows['))
    expect(at).toBeLessThan(c.indexOf('enterAction('))
  })
  it('V8 ChatPane passes the suggestion through the switch', () => {
    const c = code('chat/ChatPane.tsx')
    expect(c).toContain('useSuggestionsOn()')
    expect(c).toContain('suggestion={suggestionsOn ? view.suggestion : null}')
  })
  it('V9 the Settings card', () => {
    const out = renderToStaticMarkup(createElement(MessageSuggestionsCard))
    expect(out).toContain('aria-label="Message suggestions"')
    expect(out).toContain('<h3>Message suggestions</h3>')
    expect(out).toContain('After Claude answers, shows a likely next message in grey in the message box. Tab puts it in the box. Claude sessions only; uses a little of your plan.')
    expect(out).toContain('Suggest my next message')
    expect(out).toMatch(/<input[^>]*type="checkbox"[^>]*disabled/)
    const settings = code('shell/SettingsScreen.tsx')
    const k = settings.indexOf('<KeepAwakeCard />')
    expect(k).toBeGreaterThan(-1)
    expect(settings.slice(k + '<KeepAwakeCard />'.length).trimStart().startsWith('<MessageSuggestionsCard />')).toBe(true)
  })
  it('V10 the CSS', () => {
    const css = src('chat/chat.css')
    expect(css).toContain('.chat .composer-ghost')
    expect(css).toContain('.chat .cg-key')
  })
})
