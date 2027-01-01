import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { NestedSessionsCardView, OTHER_ACCOUNTS_HINT, applyAllowFrom, otherAccounts } from '../src/renderer/src/accounts/NestedSessionsCard'
import { makeAccount } from './authFakes'

// Slice 262c (B6): the list "From other accounts" in the Nested sessions card.
const own = makeAccount({ id: 'a1', label: 'Test-Paying', allowedFromAccounts: ['l1'] })
const zed = makeAccount({ id: 'z1', label: 'test-zed' })
const local = makeAccount({ id: 'l1', label: 'Test-Local', provider: 'local' })

type InputProps = { type?: string; checked?: boolean; disabled?: boolean; onChange?: (e: { target: { checked: boolean } }) => void; children?: ReactNode }
function inputs(node: ReactNode, out: ReactElement<InputProps>[] = []): ReactElement<InputProps>[] {
  if (Array.isArray(node)) node.forEach((n) => inputs(n, out))
  else if (isValidElement(node)) {
    const el = node as ReactElement<InputProps>
    if (el.type === 'input') out.push(el)
    inputs(el.props.children, out)
  }
  return out
}

type Props = Parameters<typeof NestedSessionsCardView>[0]
const props = (over: Partial<Props> = {}): Props => ({ account: own, others: [zed, local], busy: false, error: null, onToggle: () => undefined, onAllowFrom: () => undefined, ...over })

describe('From other accounts (B6.2, B6.3)', () => {
  it('T22 renders the heading, the hint, the accounts by label with the Local tag, the allowed one checked', () => {
    const html = renderToStaticMarkup(createElement(NestedSessionsCardView, props()))
    expect(html).toContain('<h4>From other accounts</h4>')
    expect(OTHER_ACCOUNTS_HINT).toBe('Sessions of an account ticked here can start sessions on this account and message its sessions without a card. They run on this subscription. Unticked, a card asks first.')
    expect(html).toContain(`<p class="muted small">${OTHER_ACCOUNTS_HINT}</p>`)
    expect(html.indexOf('Test-Local')).toBeGreaterThan(html.indexOf('From other accounts'))
    expect(html.indexOf('Test-Local')).toBeLessThan(html.indexOf('test-zed'))
    expect(html).toContain('>Local</span>')
    const [, first, second] = inputs(NestedSessionsCardView(props()))
    expect(first?.props.checked).toBe(true)
    expect(second?.props.checked).toBe(false)
  })

  it('T22 without another account it says so', () => {
    const html = renderToStaticMarkup(createElement(NestedSessionsCardView, props({ others: [] })))
    expect(html).toContain('<p class="muted small">There is no other account.</p>')
    expect(html.match(/type="checkbox"/g)).toHaveLength(1)
  })

  it('B6.3 leaves out this account and deleted ones, ties by id', () => {
    const list = [makeAccount({ id: 'b', label: 'Same' }), own, makeAccount({ id: 'gone', label: 'Gone', deletedAt: '2026-11-05T00:00:00.000Z' }), makeAccount({ id: 'a', label: 'same' })]
    expect(otherAccounts(list, own.id).map((a) => a.id)).toEqual(['a', 'b'])
  })

  it('B6.4 every box is disabled while busy', () => {
    for (const box of inputs(NestedSessionsCardView(props({ busy: true })))) expect(box.props.disabled).toBe(true)
  })

  it('T23 a click calls onAllowFrom(id, true) once', () => {
    const onAllowFrom = vi.fn()
    const [, , box] = inputs(NestedSessionsCardView(props({ onAllowFrom })))
    box?.props.onChange?.({ target: { checked: true } })
    expect(onAllowFrom).toHaveBeenCalledTimes(1)
    expect(onAllowFrom).toHaveBeenCalledWith('z1', true)
  })

  it('T23 applyAllowFrom calls set then refresh, and returns the friendly error when set rejects', async () => {
    const log: string[] = []
    const set = vi.fn(async () => void log.push('set'))
    const refresh = vi.fn(async () => void log.push('refresh'))
    await expect(applyAllowFrom('a1', 'z1', true, set, refresh)).resolves.toBeNull()
    expect(set).toHaveBeenCalledWith('a1', 'z1', true)
    expect(log).toEqual(['set', 'refresh'])
    const failing = vi.fn(async () => {
      throw new Error('An account cannot allow itself.')
    })
    const after = vi.fn(async () => undefined)
    await expect(applyAllowFrom('a1', 'z1', false, failing, after)).resolves.toContain('An account cannot allow itself.')
    expect(after).not.toHaveBeenCalled()
  })
})
