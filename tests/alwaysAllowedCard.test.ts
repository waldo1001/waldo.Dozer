import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AlwaysAllowedCardView, applyRemoveAlwaysAllowed } from '../src/renderer/src/accounts/AlwaysAllowedCard'
import { accountCards } from '../src/renderer/src/accounts/provider'
import { PermissionCard } from '../src/renderer/src/chat/PermissionCard'
import type { PermissionRequest } from '../src/shared/contracts'
import { makeAccount } from './authFakes'

// Slice 111 (B5, B6, B12): the "Always allowed tools" card of the account screen, and the permission card's third button.
const claude = makeAccount({ id: 'a1', label: 'Dynex' })

type ButtonProps = { onClick?: () => void; disabled?: boolean; children?: ReactNode }
function buttons(node: ReactNode, out: ReactElement<ButtonProps>[] = []): ReactElement<ButtonProps>[] {
  if (Array.isArray(node)) node.forEach((n) => buttons(n, out))
  else if (isValidElement(node)) {
    const el = node as ReactElement<ButtonProps>
    if (el.type === 'button') out.push(el)
    buttons(el.props.children, out)
  }
  return out
}

const props = (over: Partial<Parameters<typeof AlwaysAllowedCardView>[0]> = {}): Parameters<typeof AlwaysAllowedCardView>[0] => ({
  account: claude,
  busyTool: null,
  error: null,
  onRemove: () => undefined,
  ...over
})

describe('AlwaysAllowedCardView (B12)', () => {
  it('T21: an empty list says so with the account label', () => {
    const html = renderToStaticMarkup(createElement(AlwaysAllowedCardView, props()))
    expect(html).toContain('aria-label="Always allowed tools"')
    expect(html).toContain('<h3>Always allowed tools</h3>')
    expect(html).toContain('Connector tools that sessions and chats on this account use without asking. Remove one and it asks again on its next use.')
    expect(html).toContain('None yet. Use &quot;Always allow on Dynex&quot; on a permission card to add one.')
  })

  it('T22: rows sorted by raw name, with the friendly name, the raw name and a Remove button', () => {
    const account = { ...claude, alwaysAllowedTools: ['mcp__claude_ai_waldo_wtf__search', 'mcp__a__b'] }
    const html = renderToStaticMarkup(createElement(AlwaysAllowedCardView, props({ account })))
    expect(html.indexOf('a · b')).toBeGreaterThan(-1)
    expect(html.indexOf('a · b')).toBeLessThan(html.indexOf('waldo_wtf · search'))
    expect(html).toContain('mcp__a__b')
    expect(html).toContain('mcp__claude_ai_waldo_wtf__search')
    expect(html.match(/>Remove</g)).toHaveLength(2)
    expect(html).not.toContain('None yet')
  })

  it('Remove hands the raw name to onRemove; the busy row is disabled; an error shows', () => {
    const onRemove = vi.fn()
    const account = { ...claude, alwaysAllowedTools: ['mcp__a__b', 'mcp__a__c'] }
    const [first, second] = buttons(AlwaysAllowedCardView(props({ account, onRemove, busyTool: 'mcp__a__c' })))
    first?.props.onClick?.()
    expect(onRemove).toHaveBeenCalledWith('mcp__a__b')
    expect(first?.props.disabled).toBeFalsy()
    expect(second?.props.disabled).toBe(true)
    expect(renderToStaticMarkup(createElement(AlwaysAllowedCardView, props({ error: 'It broke' })))).toContain('It broke')
  })
})

describe('applyRemoveAlwaysAllowed (B12, P11)', () => {
  it('removes then refreshes and returns no error', async () => {
    const remove = vi.fn(async () => claude)
    const refresh = vi.fn(async () => undefined)
    await expect(applyRemoveAlwaysAllowed('a1', 'mcp__a__b', remove, refresh)).resolves.toBeNull()
    expect(remove).toHaveBeenCalledWith('a1', 'mcp__a__b')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('a failed call returns the friendly error and does not refresh', async () => {
    const remove = vi.fn(async () => {
      throw new Error('It broke')
    })
    const refresh = vi.fn(async () => undefined)
    await expect(applyRemoveAlwaysAllowed('a1', 'mcp__a__b', remove, refresh)).resolves.toContain('It broke')
    expect(refresh).not.toHaveBeenCalled()
  })
})

describe('accountCards (B12)', () => {
  it('T23: always follows nesting on a Claude account only', () => {
    expect(accountCards({})).toEqual(['login', 'usage', 'nesting', 'always', 'folder', 'extensions', 'profiles', 'delete'])
    expect(accountCards({ provider: 'codex' })).not.toContain('always')
    expect(accountCards({ provider: 'copilot' })).not.toContain('always')
  })
})

describe('PermissionCard buttons (B5, B6)', () => {
  const request = (over: Partial<PermissionRequest> = {}): PermissionRequest => ({
    id: 'r1',
    sessionId: 's1',
    toolName: 'mcp__claude_ai_waldo_wtf__search',
    input: { q: 'x' },
    hasSuggestions: false,
    blockedPath: null,
    decisionReason: null,
    createdAt: '2026-11-25T10:00:00.000Z',
    ...over
  })
  const render = (r: PermissionRequest, answer: Parameters<typeof PermissionCard>[0]['answer'] = null): string =>
    renderToStaticMarkup(createElement(PermissionCard, { request: r, answer, active: true, readOnly: false, onAnswer: () => undefined }))

  it('T24: three allow buttons when offersSession and alwaysOn are set', () => {
    const html = render(request({ offersSession: true, alwaysOn: 'Dynex' }))
    expect(html).toContain('Allow once')
    expect(html).toContain('Allow for this session')
    expect(html).toContain('Always allow on Dynex')
    expect(html.indexOf('Allow once')).toBeLessThan(html.indexOf('Allow for this session'))
    expect(html.indexOf('Allow for this session')).toBeLessThan(html.indexOf('Always allow on Dynex'))
    expect(html.indexOf('Always allow on Dynex')).toBeLessThan(html.indexOf('Deny'))
  })

  it('T24: hasSuggestions alone no longer shows "Allow for this session"', () => {
    const html = render(request({ hasSuggestions: true, toolName: 'Bash' }))
    expect(html).toContain('Allow once')
    expect(html).not.toContain('Allow for this session')
    expect(html).not.toContain('Always allow')
  })

  it('T24: an empty alwaysOn shows no always button', () => {
    expect(render(request({ offersSession: true, alwaysOn: '' }))).not.toContain('Always allow')
  })

  it('T24: an answered allow_always says where', () => {
    expect(render(request({ offersSession: true, alwaysOn: 'Dynex' }), { kind: 'allow_always' })).toContain('Always allowed on Dynex')
    expect(render(request(), { kind: 'allow_always' })).toContain('Always allowed on this account')
  })
})
