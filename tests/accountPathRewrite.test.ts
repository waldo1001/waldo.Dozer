import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'

// Decision 2201 (narrows 2137): an account that still stores its folder under the old data folder gets the new path, once, at load.
let root: string
let oldHome: string
let newHome: string
let file: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-path-rewrite-')))
  oldHome = join(root, 'old')
  newHome = join(root, 'new')
  file = join(newHome, 'profiles.json')
  mkdirSync(newHome, { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const account = (id: string, home: string, kind: string, provider?: string) => ({
  id,
  label: `Test-${id}`,
  configDir: join(home, 'accounts', id, kind),
  ...(provider ? { provider } : {}),
  lastAccountEmail: 'test@example.com',
  lastAuthState: 'logged_in',
  lastAuthCheckedAt: '2026-12-18T10:00:00.000Z',
  pendingAccountChange: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  deletedAt: null
})

const write = (accounts: unknown[]) => writeFileSync(file, JSON.stringify({ version: 2, accounts, profiles: [] }))
const stored = () => JSON.parse(readFileSync(file, 'utf8')).accounts as Array<{ id: string; configDir: string; lastAuthState: string }>
const open = (legacy?: { oldHome: string; newHome: string }) => new ProfileStore(file, { env: { DOZER_HOME: newHome }, ...(legacy ? { legacy } : {}) })

describe('account path rewrite (decision 2201)', () => {
  it('rewrites every account under the linked old folder to the new folder, saves it and resets the login state', () => {
    symlinkSync(newHome, oldHome)
    write([account('a1', oldHome, 'claude'), account('x1', oldHome, 'codex', 'codex'), account('k1', oldHome, 'copilot', 'copilot')])
    const s = open({ oldHome, newHome })
    expect(s.listAccounts().map((a) => a.configDir)).toEqual([
      join(newHome, 'accounts', 'a1', 'claude'),
      join(newHome, 'accounts', 'x1', 'codex'),
      join(newHome, 'accounts', 'k1', 'copilot')
    ])
    expect(stored().map((a) => a.configDir)).toEqual(s.listAccounts().map((a) => a.configDir))
    expect(stored().map((a) => a.lastAuthState)).toEqual(['unknown', 'unknown', 'unknown'])
  })

  it('leaves an account already on the new folder alone, state included, and writes nothing when nothing changed', () => {
    symlinkSync(newHome, oldHome)
    const raw = JSON.stringify({ version: 2, accounts: [account('a1', newHome, 'claude')], profiles: [] })
    writeFileSync(file, raw)
    open({ oldHome, newHome })
    expect(readFileSync(file, 'utf8')).toBe(raw)
  })

  it('rewrites nothing while the old folder is a real folder, not the link', () => {
    mkdirSync(oldHome)
    write([account('a1', oldHome, 'claude')])
    open({ oldHome, newHome })
    expect(stored()[0]).toMatchObject({ configDir: join(oldHome, 'accounts', 'a1', 'claude'), lastAuthState: 'logged_in' })
  })

  it('rewrites nothing without the legacy option (a test copy without an old folder)', () => {
    symlinkSync(newHome, oldHome)
    write([account('a1', oldHome, 'claude')])
    open()
    expect(stored()[0]!.configDir).toBe(join(oldHome, 'accounts', 'a1', 'claude'))
  })
})
