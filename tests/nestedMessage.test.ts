import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MessageList } from '../src/renderer/src/chat/MessageList'
import { reduceEvents } from '../src/renderer/src/chat/model'
import { NestedMessage, NestedMessageView } from '../src/renderer/src/nested/NestedMessage'
import { OpenSessionLinkContext } from '../src/renderer/src/sessionLinks/openSessionLink'
import { nestedHeader, type NestedFrom } from '../src/shared/nestedSessions'
import type { ChatEvent } from '../src/shared/contracts'

const at = '2026-11-11T10:00:00.000Z'
const ID = '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708'
const child: NestedFrom = { direction: 'child', sessionId: ID, title: 'Fix tests' }
const parentFrom: NestedFrom = { direction: 'parent', sessionId: ID, title: 'Big job' }
const text = (from: NestedFrom, body: string): string => `${nestedHeader(from)}\n${body}`

function anchors(node: ReactNode, out: ReactElement<{ onClick?: (e: { preventDefault(): void }) => void }>[] = []): ReactElement<{ onClick?: (e: { preventDefault(): void }) => void }>[] {
  if (Array.isArray(node)) node.forEach((n) => anchors(n, out))
  else if (isValidElement(node)) {
    const el = node as ReactElement<{ onClick?: (e: { preventDefault(): void }) => void; children?: ReactNode }>
    if (el.type === 'a') out.push(el)
    anchors(el.props.children, out)
  }
  return out
}

describe('NestedMessage (slice 62b, B26)', () => {
  it('M1 a message from a nested session says so and links the title', () => {
    const html = renderToStaticMarkup(
      createElement(OpenSessionLinkContext.Provider, { value: () => undefined }, createElement(NestedMessage, { from: child, text: text(child, 'The task you gave it finished.') }))
    )
    expect(html).toContain('nested-message')
    expect(html).toContain('From nested session')
    expect(html).toContain('Fix tests')
    expect(html).toContain(`href="claunes://session/${ID}"`)
    expect(html).toContain('The task you gave it finished.')
  })

  it('M2 a click on the title calls the context with the child id', () => {
    const open = vi.fn()
    const tree = NestedMessageView({ from: child, text: text(child, 'body'), open })
    const [link] = anchors(tree)
    const preventDefault = vi.fn()
    link!.props.onClick!({ preventDefault })
    expect(open).toHaveBeenCalledWith(ID)
    expect(preventDefault).toHaveBeenCalled()
  })

  it('M3 without a context the title is inert', () => {
    const tree = NestedMessageView({ from: child, text: text(child, 'body'), open: null })
    expect(anchors(tree)).toHaveLength(0)
    const html = renderToStaticMarkup(createElement(NestedMessage, { from: child, text: text(child, 'body') }))
    expect(html).toContain('Fix tests')
    expect(html).not.toContain('<a ')
  })

  it('M4 the header line is not shown in the body', () => {
    const html = renderToStaticMarkup(createElement(NestedMessage, { from: child, text: text(child, 'only the body') }))
    expect(html).toContain('only the body')
    expect(html).not.toContain('[Claunes]')
    expect(html).not.toContain('claunes://session/' + ID + ' ')
  })

  it('M5 the parent direction reads From parent session; a text without a header is shown whole', () => {
    const html = renderToStaticMarkup(createElement(NestedMessage, { from: parentFrom, text: 'no header here' }))
    expect(html).toContain('From parent session')
    expect(html).toContain('no header here')
  })

  it('M6 MessageList: an item with from renders the block, one without renders as before', () => {
    const events: ChatEvent[] = [
      { type: 'user_message', id: 'u1', text: text(child, 'done notice'), attachments: [], at, from: child },
      { type: 'user_message', id: 'u2', text: 'plain mine', attachments: [], at }
    ]
    const view = reduceEvents(events)
    const user = view.items.filter((i) => i.kind === 'user')
    expect(user[0]).toMatchObject({ from: child })
    expect('from' in user[1]!).toBe(false)
    const html = renderToStaticMarkup(createElement(MessageList, { view, readOnly: true, onAnswer: () => undefined }))
    expect(html.match(/nested-message/g)).toHaveLength(1)
    expect(html).toContain('From nested session')
    expect(html).toContain('plain mine')
    expect(html.match(/class="user-message"/g)).toHaveLength(1)
  })
})
