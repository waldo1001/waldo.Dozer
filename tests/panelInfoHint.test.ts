import { describe, expect, it } from 'vitest'
import { needsAuthHint } from '../src/renderer/src/accounts/extensions'
import { connectorHint } from '../src/renderer/src/panel/overview/ConnectorsModel'
import type { ConnectorView } from '../src/shared/contracts'

const row = (over: Partial<ConnectorView>): ConnectorView => ({ name: 'srv', state: 'needs-auth', source: null, tools: [], error: null, ...over })

describe('connectorHint (P24)', () => {
  it('a needs-auth row of this account shows every field of needsAuthHint, not a copy of the text', () => {
    expect(connectorHint(row({ source: 'this account' }), '/cfg/dir')).toEqual(needsAuthHint('/cfg/dir', 'srv'))
  })
  it('a needs-auth row from anywhere else shows the literal text', () => {
    const literal = 'This server asks for a login. Claunes cannot log in to it yet. A server from ~/.claude or a profile has no working login command.'
    expect(connectorHint(row({ source: 'user' }), '/cfg/dir')).toBe(literal)
    expect(connectorHint(row({ source: null }), '/cfg/dir')).toBe(literal)
  })
  it('a failed row, or any other state, has no hint', () => {
    expect(connectorHint(row({ state: 'failed', source: 'this account' }), '/cfg/dir')).toBeNull()
    expect(connectorHint(row({ state: 'connected' }), '/cfg/dir')).toBeNull()
    expect(connectorHint(row({ state: 'pending' }), '/cfg/dir')).toBeNull()
  })
})
