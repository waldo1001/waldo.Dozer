import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { NestedSessionsCardView, applyNestSwitch } from '../src/renderer/src/accounts/NestedSessionsCard'
import { accountCards } from '../src/renderer/src/accounts/provider'
import { makeAccount } from './authFakes'

// Slice 100b (B8): the Nested sessions card after Usage, on every provider, with its switch.
const claude = makeAccount({ id: 'a1', label: 'Test-Claude' })
const codex = makeAccount({ id: 'c1', label: 'Test-Codex', provider: 'codex' })
const copilot = makeAccount({ id: 'p1', label: 'Test-Copilot', provider: 'copilot' })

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

describe('accountCards (B8)', () => {
  it('nesting follows usage on a Claude, a Codex and a Copilot account', () => {
    expect(accountCards(claude)).toEqual(['login', 'usage', 'nesting', 'always', 'folder', 'extensions', 'profiles', 'delete'])
    expect(accountCards(codex)).toEqual(['login', 'usage', 'nesting', 'folder', 'profiles', 'delete'])
    expect(accountCards(copilot)).toEqual(['login', 'usage', 'nesting', 'folder', 'profiles', 'delete'])
  })
})

describe('NestedSessionsCardView (B8)', () => {
  const props = (over: Partial<Parameters<typeof NestedSessionsCardView>[0]> = {}): Parameters<typeof NestedSessionsCardView>[0] => ({ account: claude, others: [], busy: false, error: null, onToggle: () => undefined, onAllowFrom: () => undefined, ...over })

  it('renders the heading, the label, the hint with 5, unchecked without the field', () => {
    const html = renderToStaticMarkup(createElement(NestedSessionsCardView, props()))
    expect(html).toContain('aria-label="Nested sessions"')
    expect(html).toContain('class="card"')
    expect(html).toContain('<h3>Nested sessions</h3>')
    expect(html).toContain('Start and message sessions without asking')
    expect(html).not.toContain('Start nested sessions without asking')
    // Slice 121c (B13.5, T34): the hint names the messages too.
    expect(html).toContain('Sessions on this account can start up to 5 nested sessions each, and send messages to other sessions on this account, without a card. Off, a card asks first, which stops a prompt injection from starting or steering sessions on this subscription. A start on or a message to another account on this computer asks, unless that account ticked this one under From other accounts. With this on, messages and starts on a connected computer go without a card, on any account there.')
    expect(html).toMatch(/<input type="checkbox"/)
    expect(html).not.toContain('checked')
  })

  it('is checked when the account switch is on, disabled while busy, shows an error', () => {
    expect(renderToStaticMarkup(createElement(NestedSessionsCardView, props({ account: { ...claude, nestWithoutAsking: true } })))).toContain('checked')
    expect(renderToStaticMarkup(createElement(NestedSessionsCardView, props({ account: { ...claude, nestWithoutAsking: false } })))).not.toContain('checked')
    expect(renderToStaticMarkup(createElement(NestedSessionsCardView, props({ busy: true })))).toContain('disabled')
    expect(renderToStaticMarkup(createElement(NestedSessionsCardView, props()))).not.toContain('disabled')
    expect(renderToStaticMarkup(createElement(NestedSessionsCardView, props({ error: 'It broke' })))).toContain('It broke')
  })

  it('clicking the checkbox hands the new state to onToggle once', () => {
    const onToggle = vi.fn()
    const [box] = inputs(NestedSessionsCardView(props({ onToggle })))
    expect(box?.props.type).toBe('checkbox')
    box?.props.onChange?.({ target: { checked: true } })
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(onToggle).toHaveBeenCalledWith(true)
  })
})

describe('applyNestSwitch (B8)', () => {
  it('calls setNestWithoutAsking(id, true) once, then refreshes, and returns no error', async () => {
    const set = vi.fn(async () => claude)
    const refresh = vi.fn(async () => undefined)
    await expect(applyNestSwitch(claude.id, true, set, refresh)).resolves.toBeNull()
    expect(set).toHaveBeenCalledTimes(1)
    expect(set).toHaveBeenCalledWith('a1', true)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('a failed call returns the friendly error and does not refresh', async () => {
    const set = vi.fn(async () => {
      throw new Error('Invalid value')
    })
    const refresh = vi.fn(async () => undefined)
    await expect(applyNestSwitch(claude.id, false, set, refresh)).resolves.toContain('Invalid value')
    expect(refresh).not.toHaveBeenCalled()
  })
})
