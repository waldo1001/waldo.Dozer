import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// Slice 186c (B10.2): the Endpoint card of a local model account; the API is mocked, the view takes its state as props.
vi.mock('../src/renderer/src/lib/api', () => ({ api: { accounts: {}, on: () => () => undefined } }))

import { LocalEndpointCardView, localStatusLine, tokenInputType, type LocalEndpointCardViewProps } from '../src/renderer/src/accounts/LocalEndpointCard'
import { TokenField } from '../src/renderer/src/accounts/TokenField'

const noop = (): void => undefined
const props = (over: Partial<LocalEndpointCardViewProps> = {}): LocalEndpointCardViewProps => ({
  model: 'test-tools:1b',
  address: 'http://127.0.0.1:11500',
  token: 'ollama',
  contextWindow: '65536',
  showContext: true,
  contextError: null,
  check: 'reachable',
  checkedAt: null,
  checking: false,
  saving: false,
  dirty: false,
  error: null,
  onAddress: noop,
  onToken: noop,
  onContext: noop,
  onCheck: noop,
  onSave: noop,
  ...over
})
const html = (over: Partial<LocalEndpointCardViewProps> = {}): string => renderToStaticMarkup(createElement(LocalEndpointCardView, props(over)))

describe('the status line (B10.2)', () => {
  const at = new Date(2026, 11, 17, 9, 5).toISOString()
  it('says Reachable with the local time, or the two failures', () => {
    expect(localStatusLine('reachable', at)).toBe('Reachable · checked 09:05')
    expect(localStatusLine('unreachable', at)).toBe('No answer from the server · checked 09:05')
    expect(localStatusLine('model_missing', at)).toBe('The server no longer has this model.')
    expect(localStatusLine(null, null)).toBe('Not checked yet.')
  })
})

describe('the card (B10.2)', () => {
  it('model_missing shows the literal text', () => {
    expect(html({ check: 'model_missing' })).toContain('The server no longer has this model.')
  })

  it('shows the model read only, the address, Check now and Save', () => {
    const out = html()
    expect(out).toContain('test-tools:1b')
    expect(out).toContain('value="http://127.0.0.1:11500"')
    expect(out).toContain('Check now')
    expect(out).toContain('Save')
    expect(out).not.toMatch(/<input[^>]*value="test-tools:1b"/)
  })

  it('hides the context window when the compact variable is unknown, and Save is disabled until something changed', () => {
    expect(html({ showContext: false })).not.toContain('Context window')
    expect(html({ dirty: false })).toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/)
    expect(html({ dirty: true })).not.toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/)
  })

  it('the token input is a password field until Show', () => {
    expect(html()).toContain('type="password"')
    expect(html()).toContain('Show')
    expect(tokenInputType(false)).toBe('password')
    expect(tokenInputType(true)).toBe('text')
  })
})

describe('TokenField (P24)', () => {
  it('renders a password input with a Show button and the token only as a value, never as text', () => {
    const out = renderToStaticMarkup(createElement(TokenField, { value: 'sekrit', onChange: noop }))
    expect(out).toContain('type="password"')
    expect(out).toContain('value="sekrit"')
    expect(out).toContain('>Show<')
    expect(out).not.toContain('>sekrit<')
  })
})
