import { describe, expect, it } from 'vitest'
import { COPY_LOGIN_PANEL_TEXT } from '../src/renderer/src/accounts/copyLogin'
import { CLAUDE_AI_CONNECTORS_URL, claudeAiHint, connectorHint, isClaudeAiLogin, NEEDS_AUTH_FALLBACK } from '../src/renderer/src/panel/overview/ConnectorsModel'
import type { ConnectorView } from '../src/shared/contracts'

const row = (over: Partial<ConnectorView>): ConnectorView => ({ name: 'srv', state: 'needs-auth', source: null, tools: [], error: null, ...over })

describe('connectorHint (P24)', () => {
  it('a needs-auth row of this account gives the copy-login hint (slice 154b)', () => {
    expect(connectorHint(row({ source: 'this account' }), '/cfg/dir', null, false, false)).toEqual({ kind: 'copy-login', text: COPY_LOGIN_PANEL_TEXT })
  })
  it('a needs-auth row from anywhere else shows the literal text', () => {
    const literal = 'This server asks for a login. Claunes cannot sign in to it yet.'
    expect(connectorHint(row({ source: 'user' }), '/cfg/dir')).toBe(literal)
    expect(connectorHint(row({ source: null }), '/cfg/dir')).toBe(literal)
  })
  it('a failed row, or any other state, has no hint', () => {
    expect(connectorHint(row({ state: 'failed', source: 'this account' }), '/cfg/dir')).toBeNull()
    expect(connectorHint(row({ state: 'connected' }), '/cfg/dir')).toBeNull()
    expect(connectorHint(row({ state: 'pending' }), '/cfg/dir')).toBeNull()
  })
})

describe('claude.ai connector login', () => {
  it('a needs-auth row with source claudeai is a claude.ai login; any other source or state is not', () => {
    expect(isClaudeAiLogin(row({ source: 'claudeai' }))).toBe(true)
    expect(isClaudeAiLogin(row({ source: 'user' }))).toBe(false)
    expect(isClaudeAiLogin(row({ source: 'this account' }))).toBe(false)
    expect(isClaudeAiLogin(row({ source: null }))).toBe(false)
    expect(isClaudeAiLogin(row({ source: 'claudeai', state: 'failed' }))).toBe(false)
    expect(isClaudeAiLogin(row({ source: 'claudeai', state: 'connected' }))).toBe(false)
  })
  it('opens the connector settings on claude.ai over https, with nothing of the row in the URL', () => {
    expect(CLAUDE_AI_CONNECTORS_URL).toBe('https://claude.ai/settings/connectors')
  })
  it('a claudeai row gets the claude.ai hint, naming the account the browser must be signed in as', () => {
    expect(connectorHint(row({ source: 'claudeai' }), '/cfg/dir', 'waldo@example.com')).toBe(claudeAiHint('waldo@example.com'))
    expect(claudeAiHint('waldo@example.com')).toContain('waldo@example.com')
    expect(claudeAiHint(null)).toContain("this profile's account")
    expect(claudeAiHint('x')).not.toContain('~/.claude')
  })
  it('the claude.ai hint does not need a config dir; this account without one gets copy-login too, any other source the fixed text', () => {
    expect(connectorHint(row({ source: 'claudeai' }), null, null)).toBe(claudeAiHint(null))
    expect(connectorHint(row({ source: 'this account' }), null, null, false, false)).toEqual({ kind: 'copy-login', text: COPY_LOGIN_PANEL_TEXT })
    expect(connectorHint(row({ source: 'user' }), null)).toBe(NEEDS_AUTH_FALLBACK)
  })
})
