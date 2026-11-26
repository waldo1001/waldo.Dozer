import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Profile } from '../src/shared/contracts'
import { makeProfile } from './authFakes'

// The renderer reads window.claunesBridge at import; static markup runs no effects, so a stub api is enough.
vi.mock('../src/renderer/src/lib/api', () => ({ api: new Proxy({}, { get: () => new Proxy({}, { get: () => () => new Promise(() => undefined) }) }) }))

const shell = vi.hoisted(() => ({ profiles: [] as Profile[] }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({
  useShell: () => ({
    state: { accounts: [], profiles: shell.profiles, authByAccount: {} },
    select: () => undefined,
    refresh: async () => undefined,
    openLogin: () => undefined,
    profileById: (id: string) => shell.profiles.find((p) => p.id === id)
  })
}))

import { ProfileForm } from '../src/renderer/src/profiles/ProfileForm'
import { ProfileScreen } from '../src/renderer/src/profiles/ProfileScreen'
import { blankProfileValues } from '../src/renderer/src/profiles/validation'

const HINT =
  'Sessions of this profile start with --chrome and can use the browser tools of the Claude in Chrome extension. Takes effect when a session starts, and only in the app in /Applications.'

function form(profile?: Profile): string {
  return renderToStaticMarkup(createElement(ProfileForm, { profile, onDone: () => undefined, onCancel: () => undefined }))
}
function screen(profile: Profile): string {
  shell.profiles = [profile]
  return renderToStaticMarkup(createElement(ProfileScreen, { profileId: profile.id }))
}

/** The checkbox input right after the label text, from the markup of one form. */
function switchAfter(html: string, labelText: string): string {
  const at = html.indexOf(labelText)
  expect(at).toBeGreaterThan(-1)
  const start = html.lastIndexOf('<input', at)
  return html.slice(start, html.indexOf('>', start) + 1)
}

describe('Claude in Chrome switch (slice 63b, B7)', () => {
  it('starts off in a blank form', () => {
    expect(blankProfileValues('a1').chromeEnabled).toBe(false)
  })

  it('shows a checked switch with the label and the hint after "Export telemetry" for a profile with it on', () => {
    const html = form(makeProfile({ chromeEnabled: true, accountId: 'a1' }))
    expect(html).toContain('Claude in Chrome')
    expect(html).toContain(HINT)
    expect(html.indexOf('Claude in Chrome')).toBeGreaterThan(html.indexOf('Export telemetry'))
    const input = switchAfter(html, 'Claude in Chrome')
    expect(input).toContain('role="switch"')
    expect(input).toContain('checked=""')
  })

  it('shows an unchecked switch for a profile without the field', () => {
    const input = switchAfter(form(makeProfile({ accountId: 'a1' })), 'Claude in Chrome')
    expect(input).toContain('role="switch"')
    expect(input).not.toContain('checked')
  })

  it('shows the profile screen row "On for sessions of this profile" when on, and Off otherwise', () => {
    shell.profiles = []
    expect(screen(makeProfile({ chromeEnabled: true, accountId: 'a1' }))).toMatch(/<dt>Claude in Chrome<\/dt><dd>On for sessions of this profile<\/dd>/)
    const off = screen(makeProfile({ accountId: 'a1' }))
    expect(off).toMatch(/<dt>Claude in Chrome<\/dt><dd>Off<\/dd>/)
    // Slice 112b: the Built-in browser row below says the same words when it is on, so only the Chrome row is checked.
    expect(off).not.toMatch(/<dt>Claude in Chrome<\/dt><dd>On for sessions of this profile<\/dd>/)
  })
})
