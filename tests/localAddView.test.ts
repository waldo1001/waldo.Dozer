import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { LocalModelsResult } from '../src/shared/contracts'

// Slice 186c (B9): the Local model part of the Add account sheet, rendered (the API is mocked; the view takes its state as props).
vi.mock('../src/renderer/src/lib/api', () => ({ api: { accounts: {}, on: () => () => undefined } }))

import { enterBlocked } from '../src/renderer/src/accounts/localAdd'
import { LocalAddFormView, type LocalAddViewProps } from '../src/renderer/src/accounts/LocalAddForm'

const noop = (): void => undefined
const props = (over: Partial<LocalAddViewProps> = {}): LocalAddViewProps => ({
  address: 'http://127.0.0.1:11500',
  token: 'ollama',
  contextWindow: '65536',
  showContext: true,
  contextError: null,
  asking: false,
  result: null,
  checked: [],
  busy: false,
  failure: null,
  onAddress: noop,
  onToken: noop,
  onContext: noop,
  onGetModels: noop,
  onToggle: noop,
  onSubmit: noop,
  onCancel: noop,
  ...over
})
const html = (over: Partial<LocalAddViewProps> = {}): string => renderToStaticMarkup(createElement(LocalAddFormView, props(over)))

const forbidden: LocalModelsResult = {
  ok: false,
  reason: 'forbidden_host',
  message: 'The server refused this address (HTTP 403). Use the short name or the IP address, for example http://waldomacmini2:11434.'
}

describe('the Local model fields (B9.2)', () => {
  it('shows Address, Token (a password field), Context window and Get models, and no Label field', () => {
    const out = html({ address: '' })
    expect(out).toContain('Address')
    expect(out).toContain('placeholder="http://waldomacmini2:11434"')
    expect(out).toContain('type="password"')
    expect(out).toContain('Context window (tokens)')
    expect(out).toContain('Get models')
    expect(out).not.toContain('>Label<')
  })

  it('hides the context window when the compact variable is unknown', () => {
    expect(html({ showContext: false })).not.toContain('Context window')
  })

  it('says what the context window does, without the old 100000 floor text', () => {
    const out = html()
    expect(out).toContain('about 85 percent')
    expect(out).toContain('20000')
    expect(out).not.toContain('counts as 100000')
  })
})

describe('asking the server (B9.3)', () => {
  it('shows Asking the server while waiting', () => {
    expect(html({ asking: true })).toContain('Asking the server…')
  })

  it('forbidden_host shows its message under the Address field', () => {
    const out = html({ result: forbidden })
    expect(out).toContain('The server refused this address (HTTP 403). Use the short name or the IP address, for example http://waldomacmini2:11434.')
    expect(out.indexOf('placeholder="http://waldomacmini2:11434"')).toBeLessThan(out.indexOf('The server refused this address'))
    expect(out.indexOf('The server refused this address')).toBeLessThan(out.indexOf('Get models'))
  })

  it('a good answer lists every model in server order, a model without tools greyed with the literal text, and the one-account-per-model line', () => {
    const out = html({
      result: { ok: true, host: '127.0.0.1', models: [{ name: 'test-tools:1b', tools: true }, { name: 'test-plain:1b', tools: false }] },
      checked: ['test-tools:1b']
    })
    expect(out.indexOf('test-tools:1b')).toBeLessThan(out.indexOf('test-plain:1b'))
    expect(out).toContain('No tool support: Claude Code cannot use it.')
    expect(out).toContain('One account per checked model.')
    expect(out).toContain('Add 1 account')
  })

  it('the Add button is disabled with none checked', () => {
    const out = html({ result: { ok: true, host: 'h', models: [{ name: 'm', tools: true }] } })
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Add accounts<\/button>/)
  })
})

// FIX 1, item 2: the fields sit inside the profile form, so Enter in the Token or the Context window must not submit it.
describe('Enter inside the profile form', () => {
  it('enterBlocked cancels Enter in a field and leaves a button and every other key alone', () => {
    expect(enterBlocked('Enter', 'INPUT')).toBe(true)
    expect(enterBlocked('Enter', 'BUTTON')).toBe(false)
    expect(enterBlocked('a', 'INPUT')).toBe(false)
  })

  it('the root of the form cancels the Enter of a field that is not the address', () => {
    const root = LocalAddFormView(props()) as unknown as { props: { onKeyDown(event: unknown): void; className: string } }
    expect(root.props.className).toBe('local-add')
    let prevented = false
    root.props.onKeyDown({ key: 'Enter', target: { tagName: 'INPUT' }, preventDefault: () => (prevented = true) })
    expect(prevented).toBe(true)
    prevented = false
    root.props.onKeyDown({ key: 'Enter', target: { tagName: 'BUTTON' }, preventDefault: () => (prevented = true) })
    expect(prevented).toBe(false)
  })
})
