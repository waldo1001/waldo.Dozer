import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NestedMessage } from '../src/renderer/src/nested/NestedMessage'
import { nestedHeader, type NestedFrom } from '../src/shared/nestedSessions'

// Slice 121c (B13.1): a message from a session that is neither parent nor child reads "From session".
const ID = '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708'
const peer: NestedFrom = { direction: 'peer', sessionId: ID, title: 'Test-A' }

describe('NestedMessageView, direction peer (T30)', () => {
  it('T30: renders From session and the class peer, with the title and the body', () => {
    const html = renderToStaticMarkup(createElement(NestedMessage, { from: peer, text: `${nestedHeader(peer)}\nplease say hello` }))
    expect(html).toContain('From session')
    expect(html).not.toContain('From parent session')
    expect(html).not.toContain('From nested session')
    expect(html).toMatch(/class="user-message nested-message peer"/)
    expect(html).toContain('Test-A')
    expect(html).toContain('please say hello')
  })
})
