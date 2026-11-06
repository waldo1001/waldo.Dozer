import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Composer } from '../src/renderer/src/chat/Composer'
import { draftStore } from '../src/renderer/src/chat/drafts'
import type { AttachmentsApi } from '../src/renderer/src/chat/useAttachments'
import type { WaitingKind } from '../src/shared/contracts'

let counter = 0
const uniqueKey = (): string => `composer-test-${++counter}`
const noop = (): void => undefined

function render(key: string, waitingKind: WaitingKind | null = null): string {
  const attachments: AttachmentsApi = {
    items: draftStore.get(key).attachments,
    delivery: [],
    notes: [],
    error: null,
    addFiles: async () => undefined,
    pick: async () => undefined,
    remove: noop,
    clear: noop
  }
  return renderToStaticMarkup(createElement(Composer, { draftKey: key, status: 'idle', waitingKind, attachments, onSend: noop, onStop: noop }))
}

describe('Composer shows the draft of its key (slice 32)', () => {
  it('T20 a stored draft is the textarea content', () => {
    const key = uniqueKey()
    draftStore.setText(key, 'draft a')
    expect(render(key)).toContain('>draft a</textarea>')
  })

  it('T21 another key shows an empty composer', () => {
    const a = uniqueKey()
    const b = uniqueKey()
    draftStore.setText(a, 'draft a')
    const out = render(b)
    expect(out).not.toContain('draft a')
    expect(out).toContain('aria-label="Message"')
  })

  it('T22 a failed send shows Not sent in the composer error line', () => {
    const key = uniqueKey()
    draftStore.setText(key, 'x')
    const sent = draftStore.take(key)
    draftStore.restoreFailed(key, sent, 'nope')
    expect(render(key)).toMatch(/class="composer-error"[^>]*>Not sent: nope</)
  })

  it('T23 a permission card blocks the composer but keeps the draft visible', () => {
    const key = uniqueKey()
    draftStore.setText(key, 'kept')
    const out = render(key, 'permission')
    expect(out).toContain('disabled=""')
    expect(out).toContain('>kept</textarea>')
    expect(out).toContain('Answer the permission card first')
  })
})
