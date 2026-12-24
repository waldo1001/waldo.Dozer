import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { validateProfile } from '../src/main/operators/validate'
import { makeProviderWorld, type ProviderWorld } from './operatorProviderWorld'

// Slice 214a (B1, B2.3, P1, P10): an operator may run on any profile that exists; the old refusal is gone.

let pw: ProviderWorld
afterEach(() => pw?.w.close())

describe('the profile of an operator (B1.1, B1.3)', () => {
  it('create with a Codex and with a Copilot profile succeeds', async () => {
    pw = await makeProviderWorld()
    const { w } = pw
    const codex = await w.service.create({ name: 'Cody', profileId: 'px', existingFolder: w.alpha })
    expect(codex).toMatchObject({ ok: true, operator: { name: 'Cody', profileId: 'px' } })
    const copilot = await w.service.create({ name: 'Cope', profileId: 'pk', existingFolder: w.beta })
    expect(copilot).toMatchObject({ ok: true, operator: { name: 'Cope', profileId: 'pk' } })
  })

  it('create with an unknown or a deleted profile answers Profile not found.', async () => {
    pw = await makeProviderWorld()
    const { w } = pw
    expect(await w.service.create({ name: 'Nope', profileId: 'gone', existingFolder: w.alpha })).toEqual({ ok: false, error: 'Profile not found.' })
    const px = w.profiles.find((p) => p.id === 'px')!
    px.deletedAt = '2026-12-01T00:00:00.000Z'
    expect(await w.service.create({ name: 'Nope', profileId: 'px', existingFolder: w.alpha })).toEqual({ ok: false, error: 'Profile not found.' })
  })

  it('an operator may change to another provider; the rule still refuses a deleted profile', async () => {
    pw = await makeProviderWorld()
    const { w } = pw
    expect(await w.service.update('op1', { profileId: 'pk' })).toMatchObject({ ok: true, operator: { profileId: 'pk' } })
    expect(await w.service.update('op1', { profileId: 'px' })).toMatchObject({ ok: true, operator: { profileId: 'px' } })
    expect(await w.service.update('op1', { profileId: 'gone' })).toEqual({ ok: false, error: 'Profile not found.' })
  })

  it('validateProfile looks at the profile only', () => {
    const lookup = { getProfile: (id: string) => (id === 'x' ? { deletedAt: null, accountId: 'ax' } : undefined) }
    expect(validateProfile('x', lookup)).toEqual({ ok: true, value: 'x' })
    expect(validateProfile('y', lookup)).toEqual({ ok: false, error: 'Profile not found.' })
  })
})

describe('the old text', () => {
  /** Every .ts and .tsx file under the folders of the main process and the shared files. */
  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? sources(path) : /\.(ts|tsx)$/.test(name) ? [path] : []
    })
  }
  it('appears nowhere in src/main, src/shared and src/renderer', () => {
    const root = join(__dirname, '..', 'src')
    for (const file of [...sources(join(root, 'main')), ...sources(join(root, 'shared')), ...sources(join(root, 'renderer'))]) {
      expect(readFileSync(file, 'utf8'), file).not.toContain('Operators run on a Claude or Local model profile.')
    }
  })
})

