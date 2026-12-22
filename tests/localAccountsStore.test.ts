import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'
import type { LocalEndpoint } from '../src/shared/contracts'
import { log } from '../src/main/platform/log'
import { isLocalAccount, providerOf, runsClaudeCode, LOCAL_TAG } from '../src/shared/provider'

// Slice 186a, B1 and B2: a local account in the store. Temp DOZER_HOME only.
vi.mock('../src/main/platform/log', () => ({ log: vi.fn() }))
let home: string
let env: NodeJS.ProcessEnv
let file: string
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-local-store-')))
  env = { DOZER_HOME: home }
  file = join(home, 'profiles.json')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = () => new ProfileStore(file, { env, sourceDir: join(home, 'fake-dot-claude') })
const local: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'ollama', contextWindow: 65536 }

describe('createAccount with provider local', () => {
  it('stores the endpoint with a Claude config dir, made empty', () => {
    const a = store().createAccount({ label: 'Test-Local', provider: 'local', local })
    expect(a.provider).toBe('local')
    expect(a.local).toEqual(local)
    expect(a.configDir).toBe(join(home, 'accounts', a.id, 'claude'))
    expect(existsSync(a.configDir)).toBe(true)
    expect(readdirSync(a.configDir)).toEqual([])
    expect(providerOf(a)).toBe('local')
    expect(isLocalAccount(a)).toBe(true)
    expect(runsClaudeCode(a)).toBe(true)
    expect(LOCAL_TAG).toBe('Local')
  })

  it('normalizes the address on the way in', () => {
    const a = store().createAccount({ label: 'Test-Local', provider: 'local', local: { ...local, baseUrl: ' http://127.0.0.1:11500/ ' } })
    expect(a.local?.baseUrl).toBe('http://127.0.0.1:11500')
  })

  it('without an endpoint it throws the B1.2 text', () => {
    expect(() => store().createAccount({ label: 'Test-Local', provider: 'local' })).toThrow('A local model account needs an address and a model.')
  })

  it('a non-local account refuses an endpoint', () => {
    expect(() => store().createAccount({ label: 'Test-C', local })).toThrow()
  })

  it('refuses a bad endpoint with the B2 texts', () => {
    expect(() => store().createAccount({ label: 'Test-L1', provider: 'local', local: { ...local, baseUrl: 'http://h/x' } })).toThrow('The address must look like http://host:port.')
    expect(() => store().createAccount({ label: 'Test-L2', provider: 'local', local: { ...local, contextWindow: 10 } })).toThrow('The context window must be between 4096 and 2000000 tokens.')
  })

  it('the token is in profiles.json in plain text and a lastLocalCheck survives a reload', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Local', provider: 'local', local: { ...local, token: 'tok-plain-123' } })
    s.updateAccount(a.id, { lastLocalCheck: 'reachable' })
    expect(readFileSync(file, 'utf8')).toContain('tok-plain-123')
    expect(store().getAccount(a.id)?.lastLocalCheck).toBe('reachable')
  })
})

describe('the file that holds the token', () => {
  // POSIX file modes: Windows has none (decision 1302), so the check is skipped there.
  it.skipIf(process.platform === 'win32')('profiles.json is readable by the owner only (0600)', () => {
    const s = store()
    s.createAccount({ label: 'Test-Local', provider: 'local', local })
    expect(statSync(file).mode & 0o777).toBe(0o600)
    s.updateAccount(s.listAccounts()[0]!.id, { lastLocalCheck: 'reachable' }) // a second save keeps it
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })
})

describe('a stale temp file', () => {
  it.skipIf(process.platform === 'win32')('a 0644 profiles.json.tmp left by an earlier crash does not keep its mode: the saved file is 0600', () => {
    const temp = `${file}.tmp`
    writeFileSync(temp, 'stale')
    chmodSync(temp, 0o644)
    const s = store()
    s.createAccount({ label: 'Test-Local', provider: 'local', local })
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })
})

describe('updateAccount on a local account', () => {
  it('changes the address (normalized), the token and the context window', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const b = s.updateAccount(a.id, { local: { baseUrl: 'http://waldomacmini2:11434/', token: 'new', contextWindow: 100000 } })
    expect(b.local).toEqual({ baseUrl: 'http://waldomacmini2:11434', model: 'test-tools:1b', token: 'new', contextWindow: 100000 })
  })

  it('a change that names the model throws the B2.1 text, also with the same value', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    expect(() => s.updateAccount(a.id, { local: { model: 'other' } })).toThrow('The model of a local account cannot change; add a new account.')
    expect(() => s.updateAccount(a.id, { local: { model: 'test-tools:1b' } })).toThrow('The model of a local account cannot change; add a new account.')
    expect(s.getAccount(a.id)?.local?.model).toBe('test-tools:1b')
  })

  it('refuses a local change on a Claude account', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-C' })
    expect(() => s.updateAccount(a.id, { local: { token: 'x' } })).toThrow()
  })
})

describe('the log never holds the token', () => {
  it('no log call of the store carries it, and no file under DOZER_HOME but profiles.json does', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Local', provider: 'local', local: { ...local, token: 'tok-never-logged-999' } })
    s.updateAccount(a.id, { local: { token: 'tok-never-logged-888' }, lastLocalCheck: 'unreachable' })
    expect(JSON.stringify(vi.mocked(log).mock.calls)).not.toMatch(/tok-never-logged/)
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
    const holders = walk(home).filter((f) => readFileSync(f, 'utf8').includes('tok-never-logged'))
    expect(holders.map((f) => f.slice(home.length).replaceAll('\\', '/'))).toEqual(['/profiles.json'])
  })
})
