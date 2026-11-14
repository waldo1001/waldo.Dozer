import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseNewProfile } from '../src/main/ipc/profiles'
import { ProfileStore } from '../src/main/profiles/store'
import { codexHarness, until } from './fakes/codexHarness'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 68b, B13 (P12): a profile on a Codex account stores its model, effort and Codex mode; the store, the ipc input and a session started on it.
let home: string
let store: ProfileStore
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-codex-defaults-')))
  store = new ProfileStore(join(home, 'profiles.json'), { env: { CLAUNES_HOME: home }, sourceDir: join(home, 'fake-dot-claude') })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const base = { color: '#336699', icon: 'C' }

describe('the store', () => {
  it('a profile created on a Codex account keeps defaultModel, defaultEffort and defaultCodexMode; the Claude mode stays default', () => {
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const saved = store.create({ ...base, name: 'Test-Codex-Profile', accountId: codex.id, defaultModel: 'fake-codex-small', defaultEffort: 'high', defaultCodexMode: 'plan', defaultPermissionMode: 'plan' })
    expect(saved).toMatchObject({ defaultModel: 'fake-codex-small', defaultEffort: 'high', defaultCodexMode: 'plan', defaultPermissionMode: 'default' })
    expect(store.get(saved.id)).toMatchObject({ defaultModel: 'fake-codex-small', defaultEffort: 'high', defaultCodexMode: 'plan' })
  })

  it('a Codex profile without values starts with the default mode `workspace` and no effort', () => {
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const saved = store.create({ ...base, name: 'Test-Bare', accountId: codex.id })
    expect(saved).toMatchObject({ defaultModel: null, defaultEffort: null, defaultCodexMode: 'workspace' })
  })

  it('a profile on a Claude account has no Codex defaults, even if the input names them', () => {
    const claude = store.createAccount({ label: 'Test-Claude' })
    const saved = store.create({ ...base, name: 'Test-On-Claude', accountId: claude.id, defaultModel: 'opus', defaultEffort: 'high', defaultCodexMode: 'plan' })
    expect(saved.defaultModel).toBe('opus')
    expect(saved.defaultEffort).toBeUndefined()
    expect(saved.defaultCodexMode).toBeUndefined()
  })

  it('an update on a Codex profile changes the three values and keeps the rest', () => {
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const saved = store.create({ ...base, name: 'Test-Codex-Profile', accountId: codex.id, defaultModel: 'a', defaultEffort: 'low', defaultCodexMode: 'workspace' })
    const changed = store.update(saved.id, { defaultEffort: null, defaultCodexMode: 'readOnly' })
    expect(changed).toMatchObject({ defaultModel: 'a', defaultEffort: null, defaultCodexMode: 'readOnly' })
  })

  it('moving a profile to a Codex account resets model and effort and sets the mode `workspace`', () => {
    const claude = store.createAccount({ label: 'Test-Claude' })
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const saved = store.create({ ...base, name: 'Test-Mover', accountId: claude.id, defaultModel: 'opus', defaultPermissionMode: 'plan' })
    const moved = store.update(saved.id, { accountId: codex.id })
    expect(moved).toMatchObject({ defaultModel: null, defaultEffort: null, defaultCodexMode: 'workspace', defaultPermissionMode: 'default' })
  })

  it('moving it back to a Claude account clears effort and Codex mode; the model is the one the update names, else null', () => {
    const claude = store.createAccount({ label: 'Test-Claude' })
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const saved = store.create({ ...base, name: 'Test-Back', accountId: codex.id, defaultModel: 'fake-codex-small', defaultEffort: 'high', defaultCodexMode: 'plan' })
    const back = store.update(saved.id, { accountId: claude.id })
    expect(back.defaultModel).toBeNull()
    expect(back.defaultEffort).toBeUndefined()
    expect(back.defaultCodexMode).toBeUndefined()
    const again = store.update(saved.id, { accountId: codex.id })
    const named = store.update(again.id, { accountId: claude.id, defaultModel: 'sonnet' })
    expect(named.defaultModel).toBe('sonnet')
  })

  it('refuses an unknown Codex mode', () => {
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    expect(() => store.create({ ...base, name: 'Test-Bad', accountId: codex.id, defaultCodexMode: 'wild' as never })).toThrow('Unknown Codex mode.')
  })

  it('survives a reload from disk', () => {
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const saved = store.create({ ...base, name: 'Test-Disk', accountId: codex.id, defaultModel: 'm', defaultEffort: 'low', defaultCodexMode: 'readOnly' })
    const reread = new ProfileStore(join(home, 'profiles.json'), { env: { CLAUNES_HOME: home }, sourceDir: join(home, 'fake-dot-claude') })
    expect(reread.get(saved.id)).toMatchObject({ defaultModel: 'm', defaultEffort: 'low', defaultCodexMode: 'readOnly' })
  })
})

describe('the ipc input', () => {
  it('parses defaultCodexMode with parseCodexMode and defaultEffort with parseEffort', () => {
    expect(parseNewProfile({ defaultCodexMode: 'plan', defaultEffort: 'high' }, true)).toEqual({ defaultCodexMode: 'plan', defaultEffort: 'high' })
    expect(parseNewProfile({ defaultEffort: null }, true)).toEqual({ defaultEffort: null })
    expect(() => parseNewProfile({ defaultCodexMode: 'wild' }, true)).toThrow('Unknown Codex mode.')
    expect(() => parseNewProfile({ defaultEffort: 'High!' }, true)).toThrow('Unknown effort.')
  })
})

describe('a session started on such a profile', () => {
  it('carries the model, effort and Codex mode of the profile', async () => {
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const saved = store.create({ ...base, name: 'Test-Codex-Profile', accountId: codex.id, defaultModel: 'fake-codex-small', defaultEffort: 'high', defaultCodexMode: 'plan' })
    const h = codexHarness({ profiles: [saved], accounts: [makeAccount({ id: codex.id, label: 'Test-Codex', configDir: codex.configDir, provider: 'codex' })] })
    const s = await h.manager.start({ profileId: saved.id, projectPath: '/tmp/project', firstMessage: 'go' })
    expect(s).toMatchObject({ model: 'fake-codex-small', effort: 'high', codexMode: 'plan' })
    await until(() => h.current(s.id).status === 'idle', 'the turn')
    expect(h.fakes[0]!.threads.threadStarts[0]).toMatchObject({ model: 'fake-codex-small' })
    expect(h.fakes[0]!.threads.turnStarts[0]).toMatchObject({ model: 'fake-codex-small', effort: 'high', collaborationMode: { mode: 'plan' } })
  })
})
