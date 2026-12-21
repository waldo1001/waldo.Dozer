import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'
import type { LocalEndpoint } from '../src/shared/contracts'

// Slice 201: the profile switch "Run without asking in Auto" in the store and its parser. Temp DOZER_HOME only.
vi.mock('../src/main/platform/log', () => ({ log: vi.fn() }))
vi.mock('../src/main/ipc/registry', () => ({ registerGroup: () => undefined }))
const { parseNewProfile } = await import('../src/main/ipc/profiles')
let home: string
let env: NodeJS.ProcessEnv
let file: string
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-auto-without-asking-profiles-')))
  env = { DOZER_HOME: home }
  file = join(home, 'profiles.json')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = () => new ProfileStore(file, { env, sourceDir: join(home, 'fake-dot-claude') })
const local: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'ollama', contextWindow: 65536 }
const base = { name: 'Test-Profile', color: '#d97757', icon: 'T' }
const stored = () => (JSON.parse(readFileSync(file, 'utf8')) as { profiles: Record<string, unknown>[] }).profiles[0]!

describe('autoWithoutAsking in the profile store (slice 201)', () => {
  it('S1: absent on a new local profile; true when created or updated with it, also after a reload', () => {
    const s = store()
    const account = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const plain = s.create({ ...base, accountId: account.id })
    expect('autoWithoutAsking' in plain).toBe(false)
    expect('autoWithoutAsking' in stored()).toBe(false)
    expect(s.update(plain.id, { autoWithoutAsking: true }).autoWithoutAsking).toBe(true)
    expect(store().get(plain.id)?.autoWithoutAsking).toBe(true)
    const created = s.create({ ...base, name: 'Test-Two', accountId: account.id, autoWithoutAsking: true })
    expect(created.autoWithoutAsking).toBe(true)
    expect(store().get(created.id)?.autoWithoutAsking).toBe(true)
  })

  it('S2: updated to false, the field is gone from profiles.json', () => {
    const s = store()
    const account = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const p = s.create({ ...base, accountId: account.id, autoWithoutAsking: true })
    expect(stored()['autoWithoutAsking']).toBe(true)
    s.update(p.id, { autoWithoutAsking: false })
    expect('autoWithoutAsking' in stored()).toBe(false)
  })

  it('S3: on a Claude account nothing is stored (a guard)', () => {
    const s = store()
    const account = s.createAccount({ label: 'Test-Claude' })
    const p = s.create({ ...base, accountId: account.id, autoWithoutAsking: true })
    expect('autoWithoutAsking' in p).toBe(false)
    s.update(p.id, { autoWithoutAsking: true })
    expect('autoWithoutAsking' in stored()).toBe(false)
  })

  it('S4: moving the profile from the local account to the Claude one and back leaves it off', () => {
    const s = store()
    const l = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const c = s.createAccount({ label: 'Test-Claude' })
    const p = s.create({ ...base, accountId: l.id, autoWithoutAsking: true })
    s.update(p.id, { accountId: c.id })
    expect('autoWithoutAsking' in stored()).toBe(false)
    s.update(p.id, { accountId: l.id })
    expect(store().get(p.id)?.autoWithoutAsking).toBeUndefined()
  })

  it('S5: a value that is not a boolean is refused', () => {
    expect(() => parseNewProfile({ autoWithoutAsking: 'yes' }, true)).toThrow('"autoWithoutAsking" must be true or false.')
  })
})
