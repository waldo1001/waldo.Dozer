import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Account, Profile } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './authFakes'

// Slice 112b, B7.9 (T44): the switch "Built-in browser" of the profile form and its row on the profile screen.

vi.mock('../src/renderer/src/lib/api', () => ({ api: new Proxy({}, { get: () => new Proxy({}, { get: () => () => new Promise(() => undefined) }) }) }))

const shell = vi.hoisted(() => ({ profiles: [] as Profile[], accounts: [] as Account[] }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({
  useShell: () => ({
    state: { accounts: shell.accounts, profiles: shell.profiles, authByAccount: {} },
    select: () => undefined,
    refresh: async () => undefined,
    openLogin: () => undefined,
    profileById: (id: string) => shell.profiles.find((p) => p.id === id)
  })
}))

import { hiddenProfileFields, profileSaveBody } from '../src/renderer/src/accounts/provider'
import { ProfileForm } from '../src/renderer/src/profiles/ProfileForm'
import { ProfileScreen } from '../src/renderer/src/profiles/ProfileScreen'
import { blankProfileValues } from '../src/renderer/src/profiles/validation'

const HINT = "Sessions of this profile get a browser of their own inside Claunes, with this profile's website logins. Takes effect when a session starts."

function form(profile?: Profile): string {
  return renderToStaticMarkup(createElement(ProfileForm, { profile, onDone: () => undefined, onCancel: () => undefined }))
}
function screen(profile: Profile): string {
  shell.profiles = [profile]
  return renderToStaticMarkup(createElement(ProfileScreen, { profileId: profile.id }))
}
function switchAfter(html: string, labelText: string): string {
  const at = html.indexOf(labelText)
  expect(at).toBeGreaterThan(-1)
  const start = html.lastIndexOf('<input', at)
  return html.slice(start, html.indexOf('>', start) + 1)
}

describe('the Built-in browser switch (T44, B7.9)', () => {
  it('a Claude profile without the field shows the switch checked, with the hint, after the Claude in Chrome switch', () => {
    shell.accounts = [makeAccount({ id: 'a1' })]
    const html = form(makeProfile({ accountId: 'a1' }))
    expect(html).toContain('Built-in browser')
    expect(html).toContain(HINT.replace("'", '&#x27;'))
    expect(html.indexOf('Built-in browser')).toBeGreaterThan(html.indexOf('Claude in Chrome'))
    const input = switchAfter(html, 'Built-in browser')
    expect(input).toContain('role="switch"')
    expect(input).toContain('checked=""')
  })

  it('a profile with the field off shows it unchecked', () => {
    shell.accounts = [makeAccount({ id: 'a1' })]
    const input = switchAfter(form(makeProfile({ accountId: 'a1', browserEnabled: false })), 'Built-in browser')
    expect(input).not.toContain('checked')
  })

  it('a new profile starts with the switch on', () => {
    expect(blankProfileValues('a1').browserEnabled).toBe(true)
  })

  it('a Codex profile and a Copilot profile have no such switch', () => {
    shell.accounts = [makeAccount({ id: 'a2', provider: 'codex' }), makeAccount({ id: 'a3', provider: 'copilot' })]
    expect(form(makeProfile({ accountId: 'a2' }))).not.toContain('Built-in browser')
    expect(form(makeProfile({ accountId: 'a3' }))).not.toContain('Built-in browser')
    expect(hiddenProfileFields('codex')).toContain('browserEnabled')
    expect(hiddenProfileFields('copilot')).toContain('browserEnabled')
    expect(hiddenProfileFields('claude')).toEqual([])
  })

  it('submitting after a click sends browserEnabled false; untouched it sends true', () => {
    const values = blankProfileValues('a1')
    expect(profileSaveBody(values).browserEnabled).toBe(true)
    expect(profileSaveBody({ ...values, browserEnabled: false }).browserEnabled).toBe(false)
  })

  it('the profile screen has the row, "On for sessions of this profile" unless the switch is off', () => {
    shell.accounts = [makeAccount({ id: 'a1' })]
    expect(screen(makeProfile({ accountId: 'a1' }))).toMatch(/<dt>Built-in browser<\/dt><dd>On for sessions of this profile<\/dd>/)
    expect(screen(makeProfile({ accountId: 'a1', browserEnabled: true }))).toMatch(/<dt>Built-in browser<\/dt><dd>On for sessions of this profile<\/dd>/)
    expect(screen(makeProfile({ accountId: 'a1', browserEnabled: false }))).toMatch(/<dt>Built-in browser<\/dt><dd>Off<\/dd>/)
  })

  it('the profile screen of a Codex or Copilot profile has no such row', () => {
    shell.accounts = [makeAccount({ id: 'a2', provider: 'codex' }), makeAccount({ id: 'a3', provider: 'copilot' })]
    expect(screen(makeProfile({ accountId: 'a2' }))).not.toContain('Built-in browser')
    expect(screen(makeProfile({ accountId: 'a3' }))).not.toContain('Built-in browser')
  })
})
