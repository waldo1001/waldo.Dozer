import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import { CHROME_SERVER, CHROME_SKIPPED_TEXT, chromeLaunch, chromeNotConnected, chromeNotConnectedText } from '../src/main/sessions/chrome'

// Slice 63a, B2, B4, B5: which launches get --chrome, when the bridge counts as not connected, and the two notice texts.
const status = (name: string, value: string): McpServerStatus => ({ name, status: value }) as unknown as McpServerStatus

describe('chromeLaunch (B2, B4)', () => {
  it('a chat is off whatever else is set', () => {
    for (const chromeEnabled of [true, false]) for (const allowed of [true, false]) expect(chromeLaunch({ chat: true, chromeEnabled, allowed })).toBe('off')
  })
  it('the switch off is off, allowed or not', () => {
    expect(chromeLaunch({ chat: false, chromeEnabled: false, allowed: true })).toBe('off')
    expect(chromeLaunch({ chat: false, chromeEnabled: false, allowed: false })).toBe('off')
  })
  it('switch on and allowed is on; switch on and not allowed is skipped', () => {
    expect(chromeLaunch({ chat: false, chromeEnabled: true, allowed: true })).toBe('on')
    expect(chromeLaunch({ chat: false, chromeEnabled: true, allowed: false })).toBe('skipped')
  })
})

describe('chromeNotConnected (B5, P9)', () => {
  it('the server is named claude-in-chrome', () => {
    expect(CHROME_SERVER).toBe('claude-in-chrome')
  })
  it('no statuses at all is not connected', () => {
    expect(chromeNotConnected([])).toBe(true)
  })
  it('connected is connected', () => {
    expect(chromeNotConnected([status('claude-in-chrome', 'connected')])).toBe(false)
  })
  it('failed, needs-auth, pending and disabled are not connected', () => {
    for (const value of ['failed', 'needs-auth', 'pending', 'disabled']) expect(chromeNotConnected([status('claude-in-chrome', value)])).toBe(true)
  })
  it('only another server connected is not connected', () => {
    expect(chromeNotConnected([status('fx', 'connected')])).toBe(true)
  })
})

describe('the texts (P10)', () => {
  it('not connected, with an email and without', () => {
    expect(chromeNotConnectedText('a@b.c')).toBe(
      'Claude in Chrome is on for this profile, but Chrome is not connected to this session. Open Chrome with the Claude extension signed in to a@b.c. Connectors in the right panel shows its state.'
    )
    expect(chromeNotConnectedText(null)).toBe(
      'Claude in Chrome is on for this profile, but Chrome is not connected to this session. Open Chrome with the Claude extension signed in to this account. Connectors in the right panel shows its state.'
    )
  })
  it('skipped', () => {
    expect(CHROME_SKIPPED_TEXT).toBe('Claude in Chrome is on for this profile, but only the app in /Applications starts sessions with it. This copy left it off.')
  })
})
