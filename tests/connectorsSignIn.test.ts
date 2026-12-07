import { describe, expect, it } from 'vitest'
import { COPY_LOGIN_PANEL_TEXT } from '../src/renderer/src/accounts/copyLogin'
import {
  canSignIn,
  connectorHint,
  NEEDS_AUTH_CODEX,
  NEEDS_AUTH_FALLBACK,
  NEEDS_AUTH_PLUGIN,
  signInHint
} from '../src/renderer/src/panel/overview/ConnectorsModel'
import type { ConnectorView } from '../src/shared/contracts'

const row = (over: Partial<ConnectorView>): ConnectorView => ({ name: 'srv', state: 'needs-auth', source: null, tools: [], error: null, ...over })

const SIGN_IN_BC =
  'This server asks for a login. Click Sign in: the Terminal tab starts claude on this account in this folder. Type /mcp, choose businesscentral, then Authenticate and finish in the browser. Type /exit, then click Reconnect.'

describe('connectorHint per source (slice 96b, B5)', () => {
  it('a needs-auth project or local row gets the Sign in hint, with or without a config dir', () => {
    for (const source of ['project', 'local']) {
      expect(connectorHint(row({ source, name: 'businesscentral' }), '/cfg')).toBe(SIGN_IN_BC)
      expect(connectorHint(row({ source, name: 'businesscentral' }), null)).toBe(SIGN_IN_BC)
    }
    expect(signInHint('businesscentral')).toBe(SIGN_IN_BC)
  })
  it('a profile row (dynamic) gets the copy-login hint, with or without a config dir (slice 154b)', () => {
    const copy = { kind: 'copy-login', text: COPY_LOGIN_PANEL_TEXT }
    expect(connectorHint(row({ source: 'dynamic' }), '/cfg', null, false, false)).toEqual(copy)
    expect(connectorHint(row({ source: 'dynamic' }), null, null, false, false)).toEqual(copy)
    expect(connectorHint(row({ source: 'dynamic' }), null, null, false, true)).toBe(NEEDS_AUTH_FALLBACK)
  })
  it('a plugin row gets the plugin text; a Codex row always the Codex text', () => {
    expect(connectorHint(row({ source: 'plugin' }), '/cfg')).toBe('This server comes from a plugin. Claunes cannot sign in to it yet.')
    expect(NEEDS_AUTH_PLUGIN).toBe('This server comes from a plugin. Claunes cannot sign in to it yet.')
    expect(connectorHint(row({ source: 'project' }), '/cfg', null, true)).toBe(NEEDS_AUTH_CODEX)
  })
})

describe('canSignIn (slice 96b, B5.4)', () => {
  it('is true for a needs-auth project or local row', () => {
    expect(canSignIn(row({ source: 'project' }))).toBe(true)
    expect(canSignIn(row({ source: 'local' }))).toBe(true)
  })
  it('is false for every other source, a failed row and a Codex session', () => {
    for (const source of ['dynamic', 'this account', 'plugin', 'claudeai', 'user', null]) {
      expect(canSignIn(row({ source }))).toBe(false)
    }
    expect(canSignIn(row({ source: 'project', state: 'failed' }))).toBe(false)
    expect(canSignIn(row({ source: 'project' }), true)).toBe(false)
  })
})
