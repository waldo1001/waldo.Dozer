import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Profile } from '../src/shared/contracts'
import { CleanupError, applyCleanupForProfile, cleanupOffers, offerCleanup } from '../src/main/archive/cleanupOffer'

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claunes-cleanup-so-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function profile(id: string, over: Partial<Profile> = {}): Profile {
  const configDir = join(root, id)
  mkdirSync(configDir, { recursive: true })
  writeFileSync(join(configDir, 'settings.json'), '{"cleanupPeriodDays": 30}')
  return {
    id, name: id, color: '#336699', icon: 'T', configDir, isDefault: false, shareFromId: null, sharedItems: [], defaultModel: null,
    defaultPermissionMode: 'default', telemetryEnabled: true, lastAccountEmail: null, lastAuthState: 'unknown', lastAuthCheckedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null, ...over
  }
}

describe('cleanupPeriodDays offer and a source-only profile (decision 60)', () => {
  it('is not offered, while an ordinary profile with the same file is', () => {
    const terminal = profile('source', { isDefault: true, sessionsAllowed: false })
    const other = profile('other')
    expect(offerCleanup(terminal)).toBeUndefined()
    expect(offerCleanup(other)).toBeDefined()
    expect(cleanupOffers([terminal, other]).map((o) => o.profileId)).toEqual(['other'])
  })

  it('applyCleanupForProfile refuses it and leaves settings.json and the profile untouched', () => {
    const terminal = profile('source', { isDefault: true, sessionsAllowed: false })
    const updates: unknown[] = []
    const store = { get: () => terminal, update: (...args: unknown[]) => updates.push(args) }
    expect(() => applyCleanupForProfile(store, 'terminal')).toThrow(CleanupError)
    expect(() => applyCleanupForProfile(store, 'terminal')).toThrow(/source-only/)
    expect(readFileSync(join(terminal.configDir, 'settings.json'), 'utf8')).toBe('{"cleanupPeriodDays": 30}')
    expect(updates).toHaveLength(0)
  })
})
