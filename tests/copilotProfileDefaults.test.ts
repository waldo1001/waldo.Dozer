import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseNewProfile } from '../src/main/ipc/profiles'
import { ProfileStore } from '../src/main/profiles/store'
import { parseCopilotMode } from '../src/main/sessions/validate'

// Slice 74b, B11.4 (P9, P14): a profile on a Copilot account stores its model, effort and mode; the store and the ipc input. Temp folders only.
let home: string
let store: ProfileStore
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-copilot-defaults-')))
  store = new ProfileStore(join(home, 'profiles.json'), { env: { CLAUNES_HOME: home }, sourceDir: join(home, 'fake-dot-claude') })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const base = { color: '#336699', icon: 'C' }

describe('moving a profile (P14)', () => {
  it('a Claude profile moved to Copilot starts again: no model, no effort, mode ask', () => {
    const claude = store.createAccount({ label: 'Test-Claude' })
    const copilot = store.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const saved = store.create({ ...base, name: 'Test-Mover', accountId: claude.id, defaultModel: 'opus', defaultPermissionMode: 'plan' })
    const moved = store.update(saved.id, { accountId: copilot.id })
    expect(moved).toMatchObject({ defaultModel: null, defaultEffort: null, defaultCopilotMode: 'ask', defaultPermissionMode: 'default' })
  })

  it('moving it away deletes the Copilot mode and the effort; the model is the one the update names, else null', () => {
    const claude = store.createAccount({ label: 'Test-Claude' })
    const copilot = store.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const saved = store.create({ ...base, name: 'Test-Back', accountId: copilot.id, defaultModel: 'fake-copilot-small', defaultEffort: 'high', defaultCopilotMode: 'plan' })
    const back = store.update(saved.id, { accountId: claude.id })
    expect(back.defaultCopilotMode).toBeUndefined()
    expect(back.defaultEffort).toBeUndefined()
    expect(back.defaultModel).toBeNull()
    const again = store.update(saved.id, { accountId: copilot.id })
    expect(again).toMatchObject({ defaultModel: null, defaultEffort: null, defaultCopilotMode: 'ask' })
    expect(store.update(again.id, { accountId: claude.id, defaultModel: 'sonnet' }).defaultModel).toBe('sonnet')
  })

  it('a Codex profile moved to Copilot loses its Codex fields and starts with the Copilot ones', () => {
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const copilot = store.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const saved = store.create({ ...base, name: 'Test-Cx', accountId: codex.id, defaultModel: 'gpt-x', defaultCodexMode: 'plan', defaultEffort: 'high' })
    const moved = store.update(saved.id, { accountId: copilot.id })
    expect(moved).toMatchObject({ defaultModel: null, defaultEffort: null, defaultCopilotMode: 'ask' })
    expect(moved.defaultCodexMode).toBeUndefined()
  })
})

describe('a profile that stays on Copilot', () => {
  it('keeps the model, effort and mode it was given; the Claude mode stays default', () => {
    const copilot = store.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const saved = store.create({ ...base, name: 'Test-Copilot-Profile', accountId: copilot.id, defaultModel: 'fake-copilot-small', defaultEffort: 'low', defaultCopilotMode: 'autopilot', defaultPermissionMode: 'plan' })
    expect(saved).toMatchObject({ defaultModel: 'fake-copilot-small', defaultEffort: 'low', defaultCopilotMode: 'autopilot', defaultPermissionMode: 'default' })
    expect(store.get(saved.id)).toMatchObject({ defaultModel: 'fake-copilot-small', defaultEffort: 'low', defaultCopilotMode: 'autopilot' })
  })

  it('without values it starts with no model, no effort and mode ask', () => {
    const copilot = store.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    expect(store.create({ ...base, name: 'Test-Bare', accountId: copilot.id })).toMatchObject({ defaultModel: null, defaultEffort: null, defaultCopilotMode: 'ask' })
  })

  it('an update changes the three values and keeps the rest', () => {
    const copilot = store.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const saved = store.create({ ...base, name: 'Test-Up', accountId: copilot.id, defaultModel: 'a', defaultEffort: 'low', defaultCopilotMode: 'ask' })
    expect(store.update(saved.id, { defaultEffort: null, defaultCopilotMode: 'acceptEdits' })).toMatchObject({ defaultModel: 'a', defaultEffort: null, defaultCopilotMode: 'acceptEdits' })
  })

  it('survives a reload of the file', () => {
    const copilot = store.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const saved = store.create({ ...base, name: 'Test-Disk', accountId: copilot.id, defaultCopilotMode: 'plan' })
    const again = new ProfileStore(join(home, 'profiles.json'), { env: { CLAUNES_HOME: home }, sourceDir: join(home, 'fake-dot-claude') })
    expect(again.get(saved.id)?.defaultCopilotMode).toBe('plan')
  })

  it('a profile on a Claude account has no Copilot mode, even if the input names one', () => {
    const claude = store.createAccount({ label: 'Test-Claude' })
    const saved = store.create({ ...base, name: 'Test-On-Claude', accountId: claude.id, defaultModel: 'opus', defaultCopilotMode: 'plan' })
    expect(saved.defaultModel).toBe('opus')
    expect(saved.defaultCopilotMode).toBeUndefined()
  })

  it('an unknown stored mode is refused', () => {
    const copilot = store.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    expect(() => store.create({ ...base, name: 'Test-Bad', accountId: copilot.id, defaultCopilotMode: 'bogus' as never })).toThrow('Unknown Copilot mode.')
  })
})

describe('the ipc input and the mode check', () => {
  it('parseNewProfile reads defaultCopilotMode with parseCopilotMode', () => {
    expect(parseNewProfile({ defaultCopilotMode: 'plan' }, true)).toEqual({ defaultCopilotMode: 'plan' })
    expect(() => parseNewProfile({ defaultCopilotMode: 'x' }, true)).toThrow('Unknown Copilot mode.')
  })

  it("parseCopilotMode('x') throws `Unknown Copilot mode.`", () => {
    expect(() => parseCopilotMode('x')).toThrow('Unknown Copilot mode.')
    expect(parseCopilotMode('autopilot')).toBe('autopilot')
  })
})
