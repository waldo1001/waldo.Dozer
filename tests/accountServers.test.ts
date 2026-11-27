import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Slice 19b (decisions 62, 63, 80, 113): MCP servers added to an account live in Claunes' own file, never in a config dir.
const logged: unknown[][] = []
vi.mock('../src/main/platform/log', () => ({ log: (...args: unknown[]) => void logged.push(args) }))
const fsControl = { failRename: false }
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      if (fsControl.failRename) throw new Error('disk full')
      return actual.renameSync(from, to)
    }
  }
})

const { AccountServersCorruptError, AccountServersError, addAccountServer, listAccountServers, parseServerInput, readAccountServerConfigs, removeAccountServer } = await import('../src/main/mcp/accountServers')

const SECRET = 'FAKE-SECRET-VALUE-19b'
let root: string
let file: string
const mode = (path: string): number => statSync(path).mode & 0o777

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claunes-acc-servers-'))
  file = join(root, 'accounts', 'a1', 'mcp-servers.json')
  logged.length = 0
  fsControl.failRename = false
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const stdio = (over: Record<string, unknown> = {}) => ({ name: 'local-tool', transport: 'stdio', command: 'npx', args: ['mcp-thing'], env: { PLAIN: 'x' }, ...over })
const http = (over: Record<string, unknown> = {}) => ({ name: 'remote', transport: 'http', url: 'https://example.invalid/mcp', ...over })

describe('add: where and how it is written', () => {
  it('writes the file 0600 in a folder 0700, even with a loose umask', () => {
    const previous = process.umask(0)
    try {
      addAccountServer(file, stdio({ env: { API_TOKEN: SECRET } }))
    } finally {
      process.umask(previous)
    }
    if (process.platform !== 'win32') expect(mode(file)).toBe(0o600) // Unix file modes do not exist on Windows
    if (process.platform !== 'win32') expect(mode(join(root, 'accounts', 'a1'))).toBe(0o700) // Unix file modes do not exist on Windows
  })

  it('re-tightens a folder and a file that were looser before', () => {
    mkdirSync(join(root, 'accounts', 'a1'), { recursive: true, mode: 0o755 })
    writeFileSync(file, '{}', { mode: 0o644 })
    addAccountServer(file, stdio())
    if (process.platform !== 'win32') expect(mode(file)).toBe(0o600) // Unix file modes do not exist on Windows
    if (process.platform !== 'win32') expect(mode(join(root, 'accounts', 'a1'))).toBe(0o700) // Unix file modes do not exist on Windows
  })

  it('stores an object of name to config and nothing else', () => {
    addAccountServer(file, stdio({ args: ['a', 'b'], env: { K: 'v' } }))
    addAccountServer(file, http({ headers: { 'X-Api-Key': SECRET } }))
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      'local-tool': { type: 'stdio', command: 'npx', args: ['a', 'b'], env: { K: 'v' } },
      remote: { type: 'http', url: 'https://example.invalid/mcp', headers: { 'X-Api-Key': SECRET } }
    })
  })

  it('writes atomically: no temp file stays, and a failed rename leaves the old file untouched', () => {
    addAccountServer(file, stdio())
    expect(readdirSync(join(root, 'accounts', 'a1'))).toEqual(['mcp-servers.json'])
    const before = readFileSync(file, 'utf8')
    fsControl.failRename = true
    expect(() => addAccountServer(file, http())).toThrow()
    fsControl.failRename = false
    expect(readFileSync(file, 'utf8')).toBe(before)
    expect(readdirSync(join(root, 'accounts', 'a1'))).toEqual(['mcp-servers.json'])
  })
})

describe('add: input validation', () => {
  const bad: [string, unknown][] = [
    ['not an object', 'x'],
    ['null', null],
    ['an array', []],
    ['an empty name', stdio({ name: '' })],
    ['a name of 65 characters', stdio({ name: 'a'.repeat(65) })],
    ['a name with a space', stdio({ name: 'my tool' })],
    ['a name with a dot', stdio({ name: 'my.tool' })],
    ['a name with a slash', stdio({ name: '../x' })],
    ['the reserved name __proto__', stdio({ name: '__proto__' })],
    ['a name that is not text', stdio({ name: 5 })],
    ['an unknown transport', stdio({ transport: 'websocket' })],
    ['"other" as a transport', stdio({ transport: 'other' })],
    ['stdio without a command', stdio({ command: undefined })],
    ['stdio with an empty command', stdio({ command: '  ' })],
    ['stdio with a command that is not text', stdio({ command: ['npx'] })],
    ['stdio with args that are not a list of text', stdio({ args: [1] })],
    ['stdio with an arg of 5000 characters', stdio({ args: ['x'.repeat(5000)] })],
    ['stdio with 101 args', stdio({ args: new Array(101).fill('a') })],
    ['stdio with an env name that is not a name', stdio({ env: { 'A B': 'x' } })],
    ['stdio with an env value that is not text', stdio({ env: { A: 1 } })],
    ['stdio with a url', stdio({ url: 'https://x.invalid' })],
    ['stdio with headers', stdio({ headers: { A: 'b' } })],
    ['http without a url', http({ url: undefined })],
    ['http with a url that does not parse', http({ url: 'not a url' })],
    ['http with a file: url', http({ url: 'file:///etc/passwd' })],
    ['http with a javascript: url', http({ url: 'javascript:alert(1)' })],
    ['http with userinfo in the url', http({ url: 'https://token@example.invalid/mcp' })],
    ['http with a password in the url', http({ url: 'https://user:pw@example.invalid/mcp' })],
    ['sse with a command', http({ transport: 'sse', command: 'x' })],
    ['http with env', http({ env: { A: 'b' } })],
    ['http with args', http({ args: ['a'] })],
    ['a header name with a space', http({ headers: { 'X Key': 'v' } })],
    ['a header value with a line break', http({ headers: { 'X-Key': 'a\r\nInjected: 1' } })],
    ['a header value that is not text', http({ headers: { 'X-Key': 5 } })]
  ]
  it.each(bad)('refuses %s and writes nothing', (_label, input) => {
    expect(() => addAccountServer(file, input)).toThrow(AccountServersError)
    expect(() => readFileSync(file)).toThrow() // no file was created
  })

  it('accepts the three transports and drops fields it does not know', () => {
    expect(parseServerInput(stdio({ isAdmin: true }))).toEqual({ name: 'local-tool', transport: 'stdio', command: 'npx', args: ['mcp-thing'], env: { PLAIN: 'x' } })
    expect(parseServerInput(http())).toEqual({ name: 'remote', transport: 'http', url: 'https://example.invalid/mcp' })
    expect(parseServerInput(http({ transport: 'sse', url: 'http://localhost:8080/sse?room=1' }))).toMatchObject({ transport: 'sse' })
    expect(parseServerInput({ name: 'A_b-9', transport: 'stdio', command: ' node ' })).toEqual({ name: 'A_b-9', transport: 'stdio', command: 'node' })
  })

  it('refuses a name that already exists on the account, whatever its transport', () => {
    addAccountServer(file, stdio())
    const before = readFileSync(file, 'utf8')
    expect(() => addAccountServer(file, http({ name: 'local-tool' }))).toThrow(/already (has|exists)|remove it first/i)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})

describe('list: facts only', () => {
  it('returns name, source, transport and hasSecrets, sorted, and no value', () => {
    addAccountServer(file, stdio({ name: 'zeta', env: { API_TOKEN: SECRET } }))
    addAccountServer(file, http({ name: 'alpha' }))
    addAccountServer(file, http({ name: 'beta', url: 'https://example.invalid/mcp?key=abc' }))
    const list = listAccountServers(file)
    expect(list).toEqual([
      { name: 'alpha', source: 'this account', transport: 'http', hasSecrets: false },
      { name: 'beta', source: 'this account', transport: 'http', hasSecrets: true }, // a query string may carry a token
      { name: 'zeta', source: 'this account', transport: 'stdio', hasSecrets: true }
    ])
    expect(JSON.stringify(list)).not.toContain(SECRET)
  })

  it('is empty when there is no file', () => {
    expect(listAccountServers(file)).toEqual([])
  })

  it('flags a secret-looking arg as holding secrets (warn, allow)', () => {
    const list = addAccountServer(file, stdio({ args: ['--token', 'sk-FAKE'] }))
    expect(list[0]?.hasSecrets).toBe(true)
  })
})

describe('remove', () => {
  it('edits the file in place: only that name goes, no copy and no backup stay', () => {
    addAccountServer(file, stdio({ env: { API_TOKEN: SECRET } }))
    addAccountServer(file, http())
    const list = removeAccountServer(file, 'local-tool')
    expect(list.map((s) => s.name)).toEqual(['remote'])
    expect(readFileSync(file, 'utf8')).not.toContain(SECRET)
    expect(readdirSync(join(root, 'accounts', 'a1'))).toEqual(['mcp-servers.json'])
    if (process.platform !== 'win32') expect(mode(file)).toBe(0o600) // Unix file modes do not exist on Windows
  })

  it('refuses a name the account does not have', () => {
    addAccountServer(file, stdio())
    expect(() => removeAccountServer(file, 'nope')).toThrow(AccountServersError)
    expect(() => removeAccountServer(file, 5)).toThrow(AccountServersError)
  })

  it('leaves an empty object behind when the last server goes', () => {
    addAccountServer(file, stdio())
    expect(removeAccountServer(file, 'local-tool')).toEqual([])
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({})
  })
})

describe('a corrupt file', () => {
  const corrupt = (content: string): void => {
    mkdirSync(join(root, 'accounts', 'a1'), { recursive: true })
    writeFileSync(file, content, { mode: 0o600 })
  }
  it.each([
    ['invalid JSON', `{"x": "${SECRET}`],
    ['an array', `["${SECRET}"]`],
    ['a server that is not an object', `{"x": "${SECRET}"}`]
  ])('(%s) is refused by add, remove and list, by file name, never quoted, and is left untouched', (_label, content) => {
    corrupt(content)
    for (const run of [() => addAccountServer(file, stdio()), () => removeAccountServer(file, 'x'), () => listAccountServers(file), () => readAccountServerConfigs(file)]) {
      let error: unknown
      try {
        run()
      } catch (e) {
        error = e
      }
      expect(error).toBeInstanceOf(AccountServersCorruptError)
      expect((error as Error).message).toContain('mcp-servers.json')
      expect((error as Error).message).not.toContain(SECRET)
    }
    expect(readFileSync(file, 'utf8')).toBe(content)
  })
})

describe('what leaves the module', () => {
  it('readAccountServerConfigs returns the configs for a session (values included: they go to the run file)', () => {
    addAccountServer(file, stdio({ env: { API_TOKEN: SECRET } }))
    expect(readAccountServerConfigs(file)).toEqual({ 'local-tool': { type: 'stdio', command: 'npx', args: ['mcp-thing'], env: { API_TOKEN: SECRET } } })
    expect(readAccountServerConfigs(join(root, 'missing.json'))).toEqual({})
  })

  it('logs no secret value, whether the call works or fails', () => {
    addAccountServer(file, stdio({ env: { API_TOKEN: SECRET }, args: [SECRET] }))
    addAccountServer(file, http({ headers: { Authorization: `Bearer ${SECRET}` } }))
    expect(() => addAccountServer(file, http({ url: `https://${SECRET}@example.invalid` }))).toThrow()
    expect(() => addAccountServer(file, http({ headers: { Authorization: `Bearer ${SECRET}\n` } }))).toThrow()
    removeAccountServer(file, 'remote')
    expect(JSON.stringify(logged)).not.toContain(SECRET)
  })

  it('an error message never quotes an input value', () => {
    for (const input of [stdio({ name: `${SECRET}!` }), http({ url: `https://${SECRET}@example.invalid` }), stdio({ env: { [`${SECRET}!`]: 'x' } }), http({ headers: { [`${SECRET} x`]: 'v' } })]) {
      try {
        addAccountServer(file, input)
        expect.unreachable()
      } catch (error) {
        expect((error as Error).message).not.toContain(SECRET)
      }
    }
  })
})
