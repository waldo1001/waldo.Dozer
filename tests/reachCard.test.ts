import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
// The card is a function component with hooks: its hooks are stubbed so the test can call it as a plain function and press its buttons.
vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>()
  return { ...real, useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, () => undefined], useContext: () => null }
})

import { PermissionCard } from '../src/renderer/src/chat/PermissionCard'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'

// Slice 212b (B4.1): the start card of an operator offers "Always allow for this space"; an auto-allowed start reads "Allowed for this space".
const request = (over: Partial<PermissionRequest> = {}): PermissionRequest => ({
  id: 'r1',
  sessionId: 's1',
  toolName: 'mcp__dozer-operator__start_in_space',
  input: { title: 'Check', space: '/work/Test-Space', profile: 'Test-P', prompt: 'Say hi' },
  hasSuggestions: false,
  blockedPath: null,
  decisionReason: 'Starts the session "Check" for Tank.',
  createdAt: '2026-12-23T10:00:00.000Z',
  ...over
})
const render = (r: PermissionRequest, answer: PermissionAnswer | null = null): string =>
  renderToStaticMarkup(createElement(PermissionCard, { request: r, answer, active: true, readOnly: false, onAnswer: () => undefined }))

describe('PermissionCard (slice 212b)', () => {
  it('a request with alwaysSpace shows Always allow for this space, between Allow once and Deny', () => {
    const html = render(request({ alwaysSpace: 'Test-Space' }))
    const at = ['Allow once', 'Always allow for this space', 'Deny'].map((t) => html.indexOf(t))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })

  it('without alwaysSpace the button is absent', () => {
    expect(render(request())).not.toContain('Always allow for this space')
    expect(render(request({ alwaysSpace: '' }))).not.toContain('Always allow for this space')
  })

  it('the button answers allow_space', () => {
    const onAnswer = vi.fn()
    type Props = { onClick?: () => void; children?: ReactNode }
    const find = (node: ReactNode, out: ReactElement<Props>[] = []): ReactElement<Props>[] => {
      if (Array.isArray(node)) node.forEach((n) => find(n, out))
      else if (isValidElement(node)) {
        const el = node as ReactElement<Props>
        if (el.type === 'button' && el.props.children === 'Always allow for this space') out.push(el)
        find(el.props.children, out)
      }
      return out
    }
    const tree = PermissionCard({ request: request({ alwaysSpace: 'Test-Space' }), answer: null, active: true, readOnly: false, onAnswer })
    find(tree)[0]?.props.onClick?.()
    expect(onAnswer).toHaveBeenCalledWith('r1', { kind: 'allow_space' })
  })

  it('autoAllowed space reads Allowed for this space, not Allowed once', () => {
    const html = render(request({ autoAllowed: 'space' }), { kind: 'allow_once' })
    expect(html).toContain('Allowed for this space')
    expect(html).not.toContain('Allowed once')
  })

  it('an answered allow_space card reads Allowed for this space; allow_once still reads Allowed once', () => {
    expect(render(request({ alwaysSpace: 'Test-Space' }), { kind: 'allow_space' })).toContain('Allowed for this space')
    expect(render(request({ alwaysSpace: 'Test-Space' }), { kind: 'allow_once' })).toContain('Allowed once')
  })
})
