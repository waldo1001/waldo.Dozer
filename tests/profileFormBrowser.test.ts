import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Account, Profile } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './authFakes'

// Slice 155, B6 (was 112b T44): the choice "Built-in browser" (No, Standard, Dark Mode) of the profile form and its row on the profile screen.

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
import { BROWSER_HINT, blankProfileValues } from '../src/renderer/src/profiles/validation'

const OPTIONS = ['No', 'Standard', 'Dark Mode']

function form(profile?: Profile): string {
  return renderToStaticMarkup(createElement(ProfileForm, { profile, onDone: () => undefined, onCancel: () => undefined }))
}
function screen(profile: Profile): string {
  shell.profiles = [profile]
  return renderToStaticMarkup(createElement(ProfileScreen, { profileId: profile.id }))
}
/** The `<select id="profile-browser">` element, from its tag to its end. */
function selectOf(html: string): string {
  const start = html.indexOf('<select id="profile-browser"')
  expect(start).toBeGreaterThan(-1)
  return html.slice(start, html.indexOf('</select>', start) + '</select>'.length)
}
const selectedLabel = (select: string): string => {
  const match = /<option[^>]*selected=""[^>]*>([^<]*)<\/option>/.exec(select)
  return match ? match[1]! : ''
}

describe('the Built-in browser choice (T15, T16)', () => {
  it('T15: a Claude profile without the field shows three options, Standard selected, the hint, after Claude in Chrome', () => {
    shell.accounts = [makeAccount({ id: 'a1' })]
    const html = form(makeProfile({ accountId: 'a1' }))
    expect(html).toContain('Built-in browser')
    const select = selectOf(html)
    expect([...select.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1])).toEqual(OPTIONS)
    expect(selectedLabel(select)).toBe('Standard')
    expect(html).toContain(BROWSER_HINT.replace("'", '&#x27;'))
    expect(html.indexOf('Built-in browser')).toBeGreaterThan(html.indexOf('Claude in Chrome'))
    expect(html.slice(html.indexOf('Built-in browser') - 200, html.indexOf('Built-in browser') + 400)).not.toContain('role="switch"')
  })

  it('T16: dark and no are the selected option of such a profile', () => {
    shell.accounts = [makeAccount({ id: 'a1' })]
    expect(selectedLabel(selectOf(form(makeProfile({ accountId: 'a1', browserMode: 'dark' }))))).toBe('Dark Mode')
    expect(selectedLabel(selectOf(form(makeProfile({ accountId: 'a1', browserMode: 'no' }))))).toBe('No')
  })
})

describe('the values, the hidden fields and the screen row (T17, T18, T19)', () => {
  it('T17: a new profile starts on standard; the save body carries the mode and no browserEnabled', () => {
    const values = blankProfileValues('a1')
    expect(values.browserMode).toBe('standard')
    expect(profileSaveBody({ ...values, browserMode: 'dark' }).browserMode).toBe('dark')
    expect('browserEnabled' in profileSaveBody(values)).toBe(false)
  })

  it('T18: a Codex profile and a Copilot profile have no such choice', () => {
    shell.accounts = [makeAccount({ id: 'a2', provider: 'codex' }), makeAccount({ id: 'a3', provider: 'copilot' })]
    expect(form(makeProfile({ accountId: 'a2' }))).not.toContain('Built-in browser')
    expect(form(makeProfile({ accountId: 'a3' }))).not.toContain('Built-in browser')
    for (const provider of ['codex', 'copilot'] as const) {
      expect(hiddenProfileFields(provider)).toContain('browserMode')
      expect(hiddenProfileFields(provider)).not.toContain('browserEnabled')
    }
    expect(hiddenProfileFields('claude')).toEqual([])
  })

  it('T19: the profile screen row says Off, On for sessions of this profile, or Dark Mode for sessions of this profile', () => {
    shell.accounts = [makeAccount({ id: 'a1' })]
    const row = (text: string) => new RegExp(`<dt>Built-in browser</dt><dd>${text}</dd>`)
    expect(screen(makeProfile({ accountId: 'a1', browserMode: 'no' }))).toMatch(row('Off'))
    expect(screen(makeProfile({ accountId: 'a1', browserMode: 'standard' }))).toMatch(row('On for sessions of this profile'))
    expect(screen(makeProfile({ accountId: 'a1', browserMode: 'dark' }))).toMatch(row('Dark Mode for sessions of this profile'))
    expect(screen(makeProfile({ accountId: 'a1' }))).toMatch(row('On for sessions of this profile'))
  })

  it('the profile screen of a Codex or Copilot profile has no such row', () => {
    shell.accounts = [makeAccount({ id: 'a2', provider: 'codex' }), makeAccount({ id: 'a3', provider: 'copilot' })]
    expect(screen(makeProfile({ accountId: 'a2' }))).not.toContain('Built-in browser')
    expect(screen(makeProfile({ accountId: 'a3' }))).not.toContain('Built-in browser')
  })
})
