import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'
import { profileSaveBody } from '../src/renderer/src/accounts/provider'
import { blankProfileValues } from '../src/renderer/src/profiles/validation'

// Slice 66b, B13: the form sends its values as today; main (B2) resets the mode of a Codex profile (slice 68b: the model is kept, 68c sends a Codex one).
let home: string
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-profile-form-')))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('the body ProfileForm sends for a profile on a Codex account', () => {
  it('is stored with the model it names (slice 68b, B13), Claude mode default, and chromeEnabled as it was', () => {
    const store = new ProfileStore(join(home, 'profiles.json'), { env: { CLAUNES_HOME: home }, sourceDir: join(home, 'fake-dot-claude') })
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const values = { ...blankProfileValues(codex.id), name: 'Test-Codex-Profile', icon: 'C', chromeEnabled: true, defaultModel: 'opus', defaultPermissionMode: 'plan' as const }
    const body = profileSaveBody(values)
    expect(body).toMatchObject({ name: 'Test-Codex-Profile', accountId: codex.id, chromeEnabled: true, defaultModel: 'opus', defaultPermissionMode: 'plan' })
    const saved = store.create(body)
    expect(saved.defaultModel).toBe('opus')
    expect(saved.defaultPermissionMode).toBe('default')
    expect(saved.chromeEnabled).toBe(true)
  })
})
