import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'claunes-acctchg-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('ProfileStore pendingAccountChange', () => {
  it('stores, survives a reload, and is cleared with null; undefined leaves it alone', () => {
    const file = join(home, 'profiles.json')
    const options = { env: { CLAUNES_HOME: home } }
    const a = new ProfileStore(file, options)
    const p = a.create({ name: 'Test-A', color: '#336699', icon: 'A' })
    expect(p.pendingAccountChange ?? null).toBeNull()
    a.update(p.id, { pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: '2026-11-05T10:00:00.000Z' } })
    a.update(p.id, { lastAuthState: 'logged_in' })
    expect(new ProfileStore(file, options).get(p.id)?.pendingAccountChange).toEqual({ from: 'old@example.com', to: 'new@example.com', since: '2026-11-05T10:00:00.000Z' })
    a.update(p.id, { pendingAccountChange: null })
    expect(new ProfileStore(file, options).get(p.id)?.pendingAccountChange).toBeNull()
  })
})
