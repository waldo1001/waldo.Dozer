import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prepareAllConfigDirs, prepareConfigDir } from '../src/main/profiles/configDir'
import { ProfileStore } from '../src/main/profiles/store'

let home: string
let env: NodeJS.ProcessEnv
let store: ProfileStore
let fakeClaude: string

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-cfg-')))
  env = { CLAUNES_HOME: home }
  fakeClaude = join(home, 'fake-dot-claude')
  mkdirSync(join(fakeClaude, 'skills'), { recursive: true })
  writeFileSync(join(fakeClaude, 'CLAUDE.md'), 'rules')
  store = new ProfileStore(join(home, 'profiles.json'), { env })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('prepareConfigDir', () => {
  it('creates the dir and links the chosen items to the share-from profile', () => {
    const d = store.ensureDefault(fakeClaude)
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A', shareFromId: d.id, sharedItems: ['skills', 'CLAUDE.md'] })
    const results = prepareConfigDir(p, store)
    expect(results.every((r) => r.outcome === 'linked')).toBe(true)
    expect(readlinkSync(join(p.configDir, 'skills'))).toBe(join(fakeClaude, 'skills'))
    expect(readFileSync(join(p.configDir, 'CLAUDE.md'), 'utf8')).toBe('rules')
    expect(existsSync(join(p.configDir, 'agents'))).toBe(false)
  })

  it('never links login data, even next to linked items', () => {
    const d = store.ensureDefault(fakeClaude)
    writeFileSync(join(fakeClaude, '.credentials.json'), 'secret')
    writeFileSync(join(fakeClaude, '.claude.json'), '{}')
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A', shareFromId: d.id })
    prepareConfigDir(p, store)
    expect(existsSync(join(p.configDir, '.credentials.json'))).toBe(false)
    expect(existsSync(join(p.configDir, '.claude.json'))).toBe(false)
  })

  it('removes links when sharing is turned off, after an update', () => {
    const d = store.ensureDefault(fakeClaude)
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A', shareFromId: d.id, sharedItems: ['skills'] })
    prepareConfigDir(p, store)
    const off = store.update(p.id, { shareFromId: null })
    prepareConfigDir(off, store)
    expect(existsSync(join(p.configDir, 'skills'))).toBe(false)
    expect(lstatSync(join(fakeClaude, 'skills')).isDirectory()).toBe(true)
  })

  it('never touches the default profile dir, not even to unlink', () => {
    const d = store.ensureDefault(fakeClaude)
    prepareConfigDir(d, store)
    expect(readdirSync(fakeClaude).sort()).toEqual(['CLAUDE.md', 'skills'])
  })

  it('self-heals every live profile at startup and skips the default', () => {
    const d = store.ensureDefault(fakeClaude)
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A', shareFromId: d.id, sharedItems: ['skills'] })
    prepareConfigDir(p, store)
    rmSync(join(p.configDir, 'skills'))
    prepareAllConfigDirs(store)
    expect(lstatSync(join(p.configDir, 'skills')).isSymbolicLink()).toBe(true)
  })
})
