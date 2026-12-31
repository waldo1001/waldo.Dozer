import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_SETTINGS, loadAppSettings, saveAppSettings } from '../src/main/appSettings/store'
import { parseSettingsChanges } from '../src/main/appSettings/validate'

/** Slice 258a (P15): the switch of the receiving computer, and the setting behind it. */
const settings = vi.hoisted(() => ({ remoteLinks: true }))
vi.mock('../src/main/appSettings/instance', () => ({ appSettings: () => settings }))
import { registerLinkEntries, serveLink } from '../src/main/remote/peersInstance'

registerLinkEntries(() => [{ id: 'h1', name: 'Mini' }])

const folders: string[] = []
beforeEach(() => {
  settings.remoteLinks = true
})
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})
const file = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'dozer-ls-'))
  folders.push(dir)
  return join(dir, 'app-settings.json')
}
const STUB = { text: 'Not available yet.', isError: true }

describe('the switch (B3.7)', () => {
  it('on: every method gets the stub answer until its part lands', async () => {
    for (const method of ['list', 'peek', 'send', 'notices', 'read', 'waitCheck', 'spaces', 'profiles', 'target', 'start', 'countStarted', 'markDone']) {
      await expect(serveLink('entry:h1', method, {})).resolves.toEqual(STUB)
    }
  })

  it('off: links:list answers { off: true }, links:notices goes through', async () => {
    settings.remoteLinks = false
    await expect(serveLink('entry:h1', 'list', {})).resolves.toEqual({ off: true })
    await expect(serveLink('entry:h1', 'send', {})).resolves.toEqual({ off: true })
    await expect(serveLink('entry:h1', 'notices', {})).resolves.toEqual(STUB)
  })
})

describe('the setting', () => {
  it('defaults to true, reads a missing or wrong key as true and keeps false', () => {
    expect(DEFAULT_APP_SETTINGS.remoteLinks).toBe(true)
    const path = file()
    writeFileSync(path, '{}')
    expect(loadAppSettings(path).remoteLinks).toBe(true)
    writeFileSync(path, '{"remoteLinks":"no"}')
    expect(loadAppSettings(path).remoteLinks).toBe(true)
    saveAppSettings(path, { ...DEFAULT_APP_SETTINGS, remoteLinks: false })
    expect(loadAppSettings(path).remoteLinks).toBe(false)
  })

  it('validate takes a boolean only', () => {
    expect(parseSettingsChanges({ remoteLinks: false })).toEqual({ remoteLinks: false })
    expect(() => parseSettingsChanges({ remoteLinks: 'x' })).toThrow('remoteLinks must be true or false')
  })
})
