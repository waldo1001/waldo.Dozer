import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prepareConfigDir } from '../src/main/profiles/configDir'
import { deleteProfile } from '../src/main/profiles/delete'
import { ProfileError, ProfileStore } from '../src/main/profiles/store'

let home: string
let env: NodeJS.ProcessEnv
let store: ProfileStore
let fakeClaude: string
const trashed: string[] = []
const trash = async (p: string) => {
  trashed.push(p)
}

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-delete-')))
  env = { CLAUNES_HOME: home }
  fakeClaude = join(home, 'fake-dot-claude')
  mkdirSync(join(fakeClaude, 'skills'), { recursive: true })
  writeFileSync(join(fakeClaude, 'skills', 'keep.md'), 'keep')
  store = new ProfileStore(join(home, 'profiles.json'), { env })
  trashed.length = 0
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const deps = (busy = false) => ({ store, isBusy: () => busy, trash, env })

describe('deleteProfile (decision 19)', () => {
  it('refuses the default profile', async () => {
    const d = store.ensureDefault(fakeClaude)
    await expect(deleteProfile(d.id, deps())).rejects.toThrow(/default/i)
    expect(trashed).toEqual([])
    expect(store.get(d.id)).toBeDefined()
  })

  it('refuses a busy profile', async () => {
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A' })
    await expect(deleteProfile(p.id, deps(true))).rejects.toThrow(/session/i)
    expect(trashed).toEqual([])
    expect(store.get(p.id)).toBeDefined()
  })

  it('refuses an unknown profile', async () => {
    await expect(deleteProfile('nope', deps())).rejects.toThrow(ProfileError)
  })

  it('refuses a profile other profiles still share from', async () => {
    const src = store.create({ name: 'Test-S', color: '#336699', icon: 'S' })
    store.create({ name: 'Test-T', color: '#336699', icon: 'T', shareFromId: src.id, sharedItems: ['skills'] })
    await expect(deleteProfile(src.id, deps())).rejects.toThrow(/Test-T/)
    expect(trashed).toEqual([])
  })

  it('unlinks shared items first, trashes the profile folder, marks deleted, leaves the source untouched', async () => {
    const d = store.ensureDefault(fakeClaude)
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A', shareFromId: d.id, sharedItems: ['skills'] })
    prepareConfigDir(p, store)
    expect(lstatSync(join(p.configDir, 'skills')).isSymbolicLink()).toBe(true)
    writeFileSync(join(p.configDir, 'own.txt'), 'own')

    let linkedWhenTrashed: boolean | undefined
    await deleteProfile(p.id, {
      ...deps(),
      trash: async (path) => {
        linkedWhenTrashed = existsSync(join(p.configDir, 'skills'))
        trashed.push(path)
      }
    })

    expect(trashed).toEqual([join(home, 'profiles', p.id)])
    expect(linkedWhenTrashed).toBe(false)
    expect(store.get(p.id)).toBeUndefined()
    expect(store.list().map((x) => x.id)).toEqual([d.id])
    expect(readFileSync(join(fakeClaude, 'skills', 'keep.md'), 'utf8')).toBe('keep')
  })

  it('keeps the profile when the trash fails', async () => {
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A' })
    mkdirSync(p.configDir, { recursive: true })
    await expect(
      deleteProfile(p.id, {
        ...deps(),
        trash: async () => {
          throw new Error('no trash')
        }
      })
    ).rejects.toThrow('no trash')
    expect(store.get(p.id)).toBeDefined()
    rmSync(p.configDir, { recursive: true, force: true })
  })

  it('refuses a profile whose config dir lies outside the Claunes home', async () => {
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A' })
    // simulate a hand-edited profiles.json pointing somewhere real
    const tampered = { ...p, configDir: fakeClaude }
    ;(store as unknown as { data: { profiles: unknown[] } }).data.profiles = [tampered]
    await expect(deleteProfile(p.id, deps())).rejects.toThrow(/outside/i)
    expect(trashed).toEqual([])
  })
})
