import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Profile } from '../src/shared/contracts'
import {
  CleanupError,
  applyCleanup,
  applyCleanupForProfile,
  cleanupOffers,
  dismissCleanupForProfile,
  offerCleanup,
  readCleanupPeriod
} from '../src/main/archive/cleanupOffer'

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claunes-cleanup-test-'))
})
afterEach(() => {
  chmodSync(root, 0o755)
  rmSync(root, { recursive: true, force: true })
})

function config(name: string, settings?: string): string {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  if (settings !== undefined) writeFileSync(join(dir, 'settings.json'), settings)
  return dir
}

function profile(over: Partial<Profile> & { id: string; configDir: string }): Profile {
  return {
    name: over.id, color: '#336699', icon: 'T', isDefault: false, shareFromId: null, sharedItems: [], defaultModel: null,
    defaultPermissionMode: 'default', telemetryEnabled: true, lastAccountEmail: null, lastAuthState: 'unknown', lastAuthCheckedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null, ...over
  }
}

describe('readCleanupPeriod', () => {
  it('reads absent, small and large values', () => {
    expect(readCleanupPeriod(config('a'))).toEqual({ status: 'ok', days: undefined }) // no settings.json at all
    expect(readCleanupPeriod(config('b', '{}'))).toEqual({ status: 'ok', days: undefined })
    expect(readCleanupPeriod(config('c', '{"cleanupPeriodDays": 30}'))).toEqual({ status: 'ok', days: 30 })
    expect(readCleanupPeriod(config('d', '{"cleanupPeriodDays": 400}'))).toEqual({ status: 'ok', days: 400 })
  })

  it('reports invalid JSON, a non-object and a non-numeric value as invalid', () => {
    expect(readCleanupPeriod(config('e', '{ nope')).status).toBe('invalid')
    expect(readCleanupPeriod(config('f', '[1,2]')).status).toBe('invalid')
    expect(readCleanupPeriod(config('g', '{"cleanupPeriodDays": "30"}')).status).toBe('invalid')
  })

  it('reads through a symlink', () => {
    const real = config('real', '{"cleanupPeriodDays": 45}')
    const other = config('other')
    symlinkSync(join(real, 'settings.json'), join(other, 'settings.json'))
    expect(readCleanupPeriod(other)).toEqual({ status: 'ok', days: 45 })
  })
})

describe('offerCleanup', () => {
  it('offers when the value is absent or below 365, with the current value', () => {
    expect(offerCleanup(profile({ id: 'a', configDir: config('a', '{}') }))).toMatchObject({ profileId: 'a', currentDays: null, proposedDays: 365 })
    expect(offerCleanup(profile({ id: 'b', configDir: config('b', '{"cleanupPeriodDays": 30}') }))).toMatchObject({ currentDays: 30, proposedDays: 365 })
  })

  it('does not offer at 365 or more, for invalid JSON, after an earlier offer, or on a deleted profile', () => {
    expect(offerCleanup(profile({ id: 'a', configDir: config('a', '{"cleanupPeriodDays": 400}') }))).toBeUndefined()
    expect(offerCleanup(profile({ id: 'b', configDir: config('b', '{"cleanupPeriodDays": 365}') }))).toBeUndefined()
    expect(offerCleanup(profile({ id: 'c', configDir: config('c', '{ broken') }))).toBeUndefined()
    expect(offerCleanup(profile({ id: 'd', configDir: config('d', '{}'), cleanupOfferedAt: '2026-03-01T00:00:00.000Z' }))).toBeUndefined()
    expect(offerCleanup(profile({ id: 'e', configDir: config('e', '{}'), deletedAt: '2026-03-01T00:00:00.000Z' }))).toBeUndefined()
  })

  it('offers on the source only: a profile that links settings.json gets none', () => {
    const source = profile({ id: 'src', configDir: config('src', '{}') })
    const linked = profile({ id: 'lnk', configDir: config('lnk'), shareFromId: 'src', sharedItems: ['settings.json', 'skills'] })
    symlinkSync(join(source.configDir, 'settings.json'), join(linked.configDir, 'settings.json'))
    const unlinkedItem = profile({ id: 'own', configDir: config('own', '{}'), shareFromId: 'src', sharedItems: ['skills'] })
    expect(offerCleanup(linked)).toBeUndefined()
    expect(cleanupOffers([source, linked, unlinkedItem]).map((o) => o.profileId)).toEqual(['src', 'own'])
  })

  it('only reads: listing offers never changes a settings file', () => {
    const dir = config('a', '{"cleanupPeriodDays":30}')
    const before = readFileSync(join(dir, 'settings.json'))
    const mtime = statSync(join(dir, 'settings.json')).mtimeMs
    cleanupOffers([profile({ id: 'a', configDir: dir })])
    expect(readFileSync(join(dir, 'settings.json')).equals(before)).toBe(true)
    expect(statSync(join(dir, 'settings.json')).mtimeMs).toBe(mtime)
  })
})

describe('applyCleanup', () => {
  // Claude Code writes settings.json as 2-space JSON; the update keeps that shape (it re-serializes, so hand-made inline formatting is normalized).
  const original =
    JSON.stringify(
      { env: { A: '1', NESTED: { k: [1, 2, { z: null }] } }, permissions: { allow: ['Bash(ls)'] }, name: 'caf\u00e9 \u2603', cleanupPeriodDays: 30, hooks: {} },
      null,
      2
    ) + '\n'

  it('sets 365 and preserves every other key, its order and the formatting', () => {
    const dir = config('a', original)
    expect(applyCleanup(dir)).toMatchObject({ changed: true, previousDays: 30 })
    const text = readFileSync(join(dir, 'settings.json'), 'utf8')
    expect(text).toBe(original.replace('"cleanupPeriodDays": 30', '"cleanupPeriodDays": 365'))
    expect(Object.keys(JSON.parse(text))).toEqual(['env', 'permissions', 'name', 'cleanupPeriodDays', 'hooks'])
  })

  it('adds the key at the end when it was absent, and keeps tab indentation', () => {
    const dir = config('a', '{\n\t"theme": "dark"\n}\n')
    applyCleanup(dir)
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('{\n\t"theme": "dark",\n\t"cleanupPeriodDays": 365\n}\n')
  })

  it('creates the file when there is none', () => {
    const dir = config('a')
    applyCleanup(dir)
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))).toEqual({ cleanupPeriodDays: 365 })
  })

  it('changes nothing at 365 or more (never lowers a longer period)', () => {
    const dir = config('a', '{"cleanupPeriodDays": 400}')
    expect(applyCleanup(dir)).toMatchObject({ changed: false })
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('{"cleanupPeriodDays": 400}')
  })

  it('refuses invalid JSON and leaves the file byte for byte as it was', () => {
    const dir = config('a', '{ "env": { broken ')
    expect(() => applyCleanup(dir)).toThrow(CleanupError)
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('{ "env": { broken ')
    expect(readdirSync(dir)).toEqual(['settings.json'])
  })

  it('refuses a settings file that is not an object or holds a non-numeric value', () => {
    expect(() => applyCleanup(config('a', '[1]'))).toThrow(CleanupError)
    expect(() => applyCleanup(config('b', '{"cleanupPeriodDays": "soon"}'))).toThrow(CleanupError)
  })

  it('writes through a symlink and leaves the link in place', () => {
    const real = config('real', '{"keep": true, "cleanupPeriodDays": 30}\n')
    const linked = config('linked')
    const link = join(linked, 'settings.json')
    symlinkSync(join(real, 'settings.json'), link)
    applyCleanup(linked)
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(JSON.parse(readFileSync(join(real, 'settings.json'), 'utf8'))).toEqual({ keep: true, cleanupPeriodDays: 365 })
    expect(readdirSync(linked)).toEqual(['settings.json'])
    expect(readdirSync(real)).toEqual(['settings.json']) // no stray temp file beside the real file
  })

  it('refuses a dangling symlink instead of replacing it', () => {
    const dir = config('a')
    symlinkSync(join(root, 'nowhere.json'), join(dir, 'settings.json'))
    expect(() => applyCleanup(dir)).toThrow(CleanupError)
    expect(lstatSync(join(dir, 'settings.json')).isSymbolicLink()).toBe(true)
    expect(existsSync(join(root, 'nowhere.json'))).toBe(false)
  })

  it('keeps the file mode', () => {
    const dir = config('a', '{}')
    chmodSync(join(dir, 'settings.json'), 0o600)
    applyCleanup(dir)
    expect(statSync(join(dir, 'settings.json')).mode & 0o777).toBe(0o600)
  })

  it('is atomic: a failed write leaves the original and no temp file', () => {
    const dir = config('a', '{"x":1}')
    chmodSync(dir, 0o555) // the temp file cannot be created beside settings.json
    try {
      expect(() => applyCleanup(dir)).toThrow()
    } finally {
      chmodSync(dir, 0o755)
    }
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('{"x":1}')
    expect(readdirSync(dir)).toEqual(['settings.json'])
  })

  it('aborts when the file changes between reading and renaming', () => {
    const dir = config('a', '{"x":1}')
    const file = join(dir, 'settings.json')
    expect(() =>
      applyCleanup(dir, { beforeRename: () => writeFileSync(file, '{"x":1,"someone":"else","pad":"................"}') })
    ).toThrow(/changed/i)
    expect(readFileSync(file, 'utf8')).toBe('{"x":1,"someone":"else","pad":"................"}')
    expect(readdirSync(dir)).toEqual(['settings.json'])
  })
})

describe('applyCleanupForProfile / dismissCleanupForProfile', () => {
  function fakeStore(profiles: Profile[]) {
    const updates: Array<{ id: string; changes: Record<string, unknown> }> = []
    return {
      updates,
      get: (id: string) => profiles.find((p) => p.id === id && p.deletedAt === null),
      update: (id: string, changes: Record<string, unknown>) => {
        updates.push({ id, changes })
        return profiles.find((p) => p.id === id)!
      }
    }
  }
  const now = () => new Date('2026-03-02T00:00:00.000Z')

  it('applies on the source profile and records the offer', () => {
    const p = profile({ id: 'a', configDir: config('a', '{"cleanupPeriodDays":30}') })
    const store = fakeStore([p])
    applyCleanupForProfile(store, 'a', now)
    expect(JSON.parse(readFileSync(join(p.configDir, 'settings.json'), 'utf8')).cleanupPeriodDays).toBe(365)
    expect(store.updates).toEqual([{ id: 'a', changes: { cleanupOfferedAt: '2026-03-02T00:00:00.000Z' } }])
  })

  it('refuses a profile that links its settings: the offer is for the source', () => {
    const source = profile({ id: 'src', configDir: config('src', '{}') })
    const linked = profile({ id: 'lnk', configDir: config('lnk'), shareFromId: 'src', sharedItems: ['settings.json'] })
    symlinkSync(join(source.configDir, 'settings.json'), join(linked.configDir, 'settings.json'))
    const store = fakeStore([source, linked])
    expect(() => applyCleanupForProfile(store, 'lnk', now)).toThrow(/source/i)
    expect(JSON.parse(readFileSync(join(source.configDir, 'settings.json'), 'utf8'))).toEqual({})
    expect(store.updates).toEqual([])
  })

  it('does not record an offer when the write failed', () => {
    const p = profile({ id: 'a', configDir: config('a', '{ broken') })
    const store = fakeStore([p])
    expect(() => applyCleanupForProfile(store, 'a', now)).toThrow(CleanupError)
    expect(store.updates).toEqual([])
  })

  it('throws for an unknown profile; dismiss records the offer without touching the file', () => {
    const p = profile({ id: 'a', configDir: config('a', '{"cleanupPeriodDays":30}') })
    const store = fakeStore([p])
    expect(() => applyCleanupForProfile(store, 'zzz', now)).toThrow(/no longer exists/i)
    dismissCleanupForProfile(store, 'a', now)
    expect(readFileSync(join(p.configDir, 'settings.json'), 'utf8')).toBe('{"cleanupPeriodDays":30}')
    expect(store.updates).toEqual([{ id: 'a', changes: { cleanupOfferedAt: '2026-03-02T00:00:00.000Z' } }])
  })
})
