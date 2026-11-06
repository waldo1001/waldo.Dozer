import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { MessageList } from '../src/renderer/src/chat/MessageList'
import { reduceEvents } from '../src/renderer/src/chat/model'
import { translate } from '../src/main/sessions/translate'
import type { ChatEvent } from '../src/shared/contracts'

const boundary = (meta: Record<string, unknown>): SDKMessage =>
  ({ type: 'system', subtype: 'compact_boundary', uuid: 'u', session_id: 's', compact_metadata: { trigger: 'auto', ...meta } }) as unknown as SDKMessage

describe('compact_boundary', () => {
  it('translate: pre_tokens 9 and post_tokens 3 give one compacted event with those numbers', () => {
    const events = translate(boundary({ pre_tokens: 9, post_tokens: 3 }), undefined, () => new Date('2026-11-06T10:00:00.000Z'))
    expect(events).toEqual([{ type: 'compacted', preTokens: 9, postTokens: 3, at: '2026-11-06T10:00:00.000Z' }])
  })
  it('translate: no post_tokens is null', () => {
    const events = translate(boundary({ pre_tokens: 9 }))
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'compacted', preTokens: 9, postTokens: null })
  })
  it('reduce: one item of kind compacted', () => {
    const event: ChatEvent = { type: 'compacted', preTokens: 9, postTokens: 3, at: '2026-11-06T10:00:00.000Z' }
    const view = reduceEvents([event])
    expect(view.items).toEqual([{ kind: 'compacted', at: '2026-11-06T10:00:00.000Z' }])
  })
  it('divider: MessageList shows "Context compacted"', () => {
    const view = reduceEvents([{ type: 'compacted', preTokens: 9, postTokens: null, at: '2026-11-06T10:00:00.000Z' }])
    const html = renderToStaticMarkup(createElement(MessageList, { view, readOnly: true, onAnswer: () => undefined }))
    expect(html).toContain('compacted-divider')
    expect(html).toContain('Context compacted')
  })
})
