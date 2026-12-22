import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AUTO_WITHOUT_ASKING_HINT, AUTO_WITHOUT_ASKING_LABEL, BLANK_CODEX_DEFAULTS, BLANK_COPILOT_DEFAULTS, profileSaveBody, resetForProviderChange, showsAutoWithoutAsking } from '../src/renderer/src/accounts/provider'
import { PermissionCard } from '../src/renderer/src/chat/PermissionCard'
import { blankProfileValues } from '../src/renderer/src/profiles/validation'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'

// Slice 201: the permission card's "Allow everything for this session" and the profile form's switch, as static markup and pure functions.
const request = (over: Partial<PermissionRequest> = {}): PermissionRequest => ({
  id: 'r1',
  sessionId: 's1',
  toolName: 'Bash',
  input: { command: 'sh proof.sh' },
  hasSuggestions: false,
  blockedPath: null,
  decisionReason: "Auto mode can't check actions in this session, so this one needs your approval",
  createdAt: '2026-12-21T10:00:00.000Z',
  ...over
})
const render = (r: PermissionRequest, answer: PermissionAnswer | null = null): string =>
  renderToStaticMarkup(createElement(PermissionCard, { request: r, answer, active: true, readOnly: false, onAnswer: () => undefined }))

describe('PermissionCard (slice 201)', () => {
  it('C1: the button shows with offersEverything and not without', () => {
    expect(render(request({ offersEverything: true }))).toContain('Allow everything for this session')
    expect(render(request())).not.toContain('Allow everything for this session')
  })

  it('C2: the four buttons come in order', () => {
    const html = render(request({ offersEverything: true, offersSession: true, alwaysOn: 'Dynex', toolName: 'mcp__a__b' }))
    const at = ['Allow once', 'Allow for this session', 'Always allow on Dynex', 'Allow everything for this session'].map((t) => html.indexOf(t))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(html.indexOf('Deny')).toBeGreaterThan(at[3]!)
  })

  it('C3: an answered card says what was allowed', () => {
    const html = render(request({ offersEverything: true }), { kind: 'allow_everything' })
    expect(html).toContain('Allowed everything for this session')
    expect(html).toContain('allowed')
    expect(html).not.toContain('denied')
  })
})

describe('the switch of the profile form (slice 201)', () => {
  it('C4: only a Local model account shows it, and only it sends the field', () => {
    expect(showsAutoWithoutAsking('local')).toBe(true)
    for (const p of ['claude', 'codex', 'copilot'] as const) expect(showsAutoWithoutAsking(p)).toBe(false)
    expect(AUTO_WITHOUT_ASKING_LABEL).toBe('Run without asking in Auto')
    expect(AUTO_WITHOUT_ASKING_HINT).toContain('Auto has no safety check on a local server')
    const values = { ...blankProfileValues('l1', 'local'), name: 'P', autoWithoutAsking: true }
    expect(profileSaveBody(values, undefined, 'local').autoWithoutAsking).toBe(true)
    expect(profileSaveBody({ ...values, autoWithoutAsking: undefined }, undefined, 'local').autoWithoutAsking).toBe(false)
    for (const p of ['claude', 'codex', 'copilot'] as const) expect('autoWithoutAsking' in profileSaveBody(values, undefined, p)).toBe(false)
  })

  it('C5: a change of provider and a blank local form give false', () => {
    const on = { ...blankProfileValues('l1', 'local'), autoWithoutAsking: true }
    expect(resetForProviderChange('local', 'claude', on, BLANK_CODEX_DEFAULTS, BLANK_COPILOT_DEFAULTS, false).values.autoWithoutAsking).toBe(false)
    expect(resetForProviderChange('claude', 'local', { ...blankProfileValues('a1'), autoWithoutAsking: true }, BLANK_CODEX_DEFAULTS, BLANK_COPILOT_DEFAULTS, true).values.autoWithoutAsking).toBe(false)
    expect(blankProfileValues('l1', 'local').autoWithoutAsking).toBe(false)
  })
})
