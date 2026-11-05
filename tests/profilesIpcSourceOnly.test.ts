import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { Profile } from '../src/shared/contracts'

const home = mkdtempSync(join(tmpdir(), 'claunes-ipc-so-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))

const handlers: Record<string, (...args: never[]) => unknown> = {}
vi.mock('../src/main/ipc/registry', () => ({ registerGroup: (_name: string, group: Record<string, (...args: never[]) => unknown>) => Object.assign(handlers, group) }))
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))
vi.mock('../src/main/sessions/busy', () => ({ isProfileBusy: () => false }))

const { ProfileStore } = await import('../src/main/profiles/store')
const store = new ProfileStore(join(home, 'profiles.json'), { env: { CLAUNES_HOME: home } })
vi.mock('../src/main/profiles/instance', () => ({ getProfileStore: () => store }))
const { registerProfiles, parseNewProfile } = await import('../src/main/ipc/profiles')

describe('profiles IPC and sessionsAllowed (decision 60)', () => {
  it('the input parser drops sessionsAllowed', () => {
    expect(parseNewProfile({ name: 'x', sessionsAllowed: true }, true)).toEqual({ name: 'x' })
  })

  it('profiles.update from the renderer cannot turn sessions on for the default profile', async () => {
    registerProfiles()
    const terminal = store.ensureDefault(join(home, 'fake-dot-claude'))
    const update = handlers['update'] as unknown as (id: string, changes: unknown) => Promise<Profile>
    const updated = await update(terminal.id, { name: 'Still the source', sessionsAllowed: true })
    expect(updated.name).toBe('Still the source')
    expect(updated.sessionsAllowed).toBe(false)
    expect(store.get(terminal.id)?.sessionsAllowed).toBe(false)
  })

  it('profiles.create cannot create a source-only profile or an allowed default', async () => {
    const create = handlers['create'] as unknown as (input: unknown) => Promise<Profile>
    const made = await create({ name: 'Test-X', color: '#336699', icon: 'X', sessionsAllowed: false, isDefault: true })
    expect(made.sessionsAllowed).toBe(true)
    expect(made.isDefault).toBe(false)
  })
})
