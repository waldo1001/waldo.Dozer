import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { parseServerInput, AccountServersError } from '../src/main/mcp/accountServers'
import { blankMcpForm, clashNote, secretArgWarning, serverRows, shellQuote, toServerInput, validateMcpForm, type McpFormValues } from '../src/renderer/src/accounts/extensions'
import { availableRows, configureHint, groupAvailable, pluginRows, PLUGIN_WARNING, sourceProblem, uninstallNote } from '../src/renderer/src/accounts/extensions'
import { parseMarketplaceSource } from '../src/main/plugins/accountPlugins'
import { COPY_LOGIN_ACCOUNT_TEXT, COPY_LOGIN_SECRETS } from '../src/renderer/src/accounts/copyLogin'
import { NeedsLoginHelp } from '../src/renderer/src/accounts/ExtensionsCard'
import type { ExtensionRow } from '../src/renderer/src/accounts/extensions'
import { NEEDS_AUTH_FALLBACK } from '../src/renderer/src/panel/overview/ConnectorsModel'
import { makeAccount } from './authFakes'

// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({ api: { extensions: { copyLoginCommands: vi.fn() } } }))

// Slice 19b: the pure logic of the account's "Plugins and MCP servers" card. There are no component tests.
const form = (over: Partial<McpFormValues> = {}): McpFormValues => ({ ...blankMcpForm(), name: 'my-tool', transport: 'stdio', command: 'npx', ...over })
const httpForm = (over: Partial<McpFormValues> = {}): McpFormValues => form({ transport: 'http', command: '', url: 'https://example.invalid/mcp', ...over })

describe('validateMcpForm', () => {
  it('a blank form is not ready, a filled one is', () => {
    expect(Object.keys(validateMcpForm(blankMcpForm(), []))).not.toHaveLength(0)
    expect(validateMcpForm(form(), [])).toEqual({})
    expect(validateMcpForm(httpForm(), [])).toEqual({})
  })

  it('checks the name: 1 to 64 of A-Z a-z 0-9 _ -, and not one the account has', () => {
    for (const name of ['', ' ', 'a b', 'a.b', 'a/b', 'x'.repeat(65), '__proto__']) expect(validateMcpForm(form({ name }), []).name, JSON.stringify(name)).toBeTruthy()
    for (const name of ['a', 'A_b-9', 'x'.repeat(64)]) expect(validateMcpForm(form({ name }), []).name, name).toBeUndefined()
    expect(validateMcpForm(form({ name: 'taken' }), ['taken']).name).toMatch(/already|remove/i)
    expect(validateMcpForm(form({ name: ' taken ' }), ['taken']).name).toBeTruthy() // a space is not part of a name
  })

  it('stdio needs a command; http and sse need an http or https URL without userinfo', () => {
    expect(validateMcpForm(form({ command: '  ' }), []).command).toBeTruthy()
    for (const url of ['', 'nope', 'file:///x', 'ftp://h.invalid', 'https://token@h.invalid/', 'https://u:p@h.invalid/']) expect(validateMcpForm(httpForm({ url }), []).url, url).toBeTruthy()
    for (const url of ['http://localhost:8080/sse', 'https://h.invalid/mcp?x=1']) expect(validateMcpForm(httpForm({ transport: 'sse', url }), []).url, url).toBeUndefined()
  })

  it('checks the env and header pairs: a key needs a value or goes, names are valid, keys are unique', () => {
    expect(validateMcpForm(form({ pairs: [{ key: '', value: '' }] }), [])).toEqual({}) // a blank row is ignored
    expect(validateMcpForm(form({ pairs: [{ key: 'A B', value: 'x' }] }), []).pairs).toBeTruthy()
    expect(validateMcpForm(form({ pairs: [{ key: 'A', value: '1' }, { key: 'A', value: '2' }] }), []).pairs).toBeTruthy()
    expect(validateMcpForm(httpForm({ pairs: [{ key: 'X Key', value: 'v' }] }), []).pairs).toBeTruthy()
    expect(validateMcpForm(httpForm({ pairs: [{ key: 'X-Key', value: 'a\nb' }] }), []).pairs).toBeTruthy()
    expect(validateMcpForm(httpForm({ pairs: [{ key: 'X-Key', value: 'v' }] }), [])).toEqual({})
  })

  it('agrees with the main-process validator on every case (the two must not drift; a duplicate key is a form-only rule, since the object built from the rows cannot hold one)', () => {
    const cases: McpFormValues[] = [
      blankMcpForm(), form(), form({ name: 'a b' }), form({ name: '__proto__' }), form({ command: '' }), form({ argsText: 'a\nb\n\n' }),
      form({ pairs: [{ key: 'A', value: 'v' }] }), form({ pairs: [{ key: 'A B', value: 'v' }] }),
      httpForm(), httpForm({ url: 'nope' }), httpForm({ url: 'file:///x' }), httpForm({ url: 'https://t@h.invalid/' }), httpForm({ transport: 'sse', url: 'http://localhost/sse?x=1' }),
      httpForm({ pairs: [{ key: 'X Key', value: 'v' }] }), httpForm({ pairs: [{ key: 'X-Key', value: 'a\r\nb' }] }), httpForm({ pairs: [{ key: 'X-Key', value: 'v' }] }),
      form({ argsText: Array.from({ length: 101 }, () => 'a').join('\n') }), form({ argsText: 'x'.repeat(5000) })
    ]
    for (const c of cases) {
      const ui = Object.keys(validateMcpForm(c, [])).length === 0
      let main = true
      try {
        parseServerInput(toServerInput(c))
      } catch (error) {
        if (!(error instanceof AccountServersError)) throw error
        main = false
      }
      expect(ui, JSON.stringify(c)).toBe(main)
    }
  })
})

describe('toServerInput', () => {
  it('builds a stdio server: trimmed command, one arg per non-empty line, env from the filled rows', () => {
    expect(toServerInput(form({ command: ' npx ', argsText: ' -y\n@scope/server \n\n', pairs: [{ key: 'API_TOKEN', value: 'v' }, { key: '', value: '' }] }))).toEqual({
      name: 'my-tool', transport: 'stdio', command: 'npx', args: ['-y', '@scope/server'], env: { API_TOKEN: 'v' }
    })
  })

  it('leaves out what is empty, and what belongs to another transport', () => {
    expect(toServerInput(form())).toEqual({ name: 'my-tool', transport: 'stdio', command: 'npx' })
    expect(toServerInput(httpForm({ command: 'ignored', argsText: 'ignored', pairs: [{ key: 'Authorization', value: 'Bearer x' }] }))).toEqual({
      name: 'my-tool', transport: 'http', url: 'https://example.invalid/mcp', headers: { Authorization: 'Bearer x' }
    })
    expect(toServerInput(httpForm())).toEqual({ name: 'my-tool', transport: 'http', url: 'https://example.invalid/mcp' })
  })
})

describe('the notes and warnings', () => {
  it('clashNote: a name that is also in ~/.claude is allowed with a note that the account wins', () => {
    expect(clashNote('github', ['github', 'slack'])).toMatch(/account.*wins|wins.*~\/\.claude/i)
    expect(clashNote('other', ['github'])).toBeNull()
    expect(clashNote('', ['github'])).toBeNull()
  })

  it('secretArgWarning: warns, never blocks, for an arg that looks like a secret', () => {
    expect(secretArgWarning(['--token', 'sk-abc'])).toMatch(/secret/i)
    expect(secretArgWarning(['Bearer abc'])).toBeTruthy()
    expect(secretArgWarning(['-y', '@scope/server'])).toBeNull()
  })
})

describe('serverRows', () => {
  it('sorts by name, carries the facts, and notes a clash with ~/.claude', () => {
    const rows = serverRows(
      [
        { name: 'zeta', source: 'this account', transport: 'stdio', hasSecrets: true },
        { name: 'github', source: 'this account', transport: 'http', hasSecrets: false }
      ],
      [{ name: 'github', source: '~/.claude.json', transport: 'stdio', hasSecrets: false }]
    )
    expect(rows.map((r) => r.name)).toEqual(['github', 'zeta'])
    expect(rows[0]).toMatchObject({ transport: 'http', hasSecrets: false, loginHint: true })
    expect(rows[0]?.note).toMatch(/wins/)
    expect(rows[1]).toMatchObject({ transport: 'stdio', hasSecrets: true, loginHint: false, note: null })
  })
})

describe('NeedsLoginHelp (slice 154b, B6.6)', () => {
  const account = makeAccount({ id: 'a1' })
  const help = (over: { hasSecrets?: boolean; windows?: boolean } = {}): string => {
    const [r] = serverRows([{ name: 'github', source: 'this account', transport: 'http', hasSecrets: over.hasSecrets ?? false }], [])
    return renderToStaticMarkup(createElement(NeedsLoginHelp, { account, row: r as ExtensionRow, windows: over.windows ?? false }))
  }

  it('an expanded row holds COPY_LOGIN_ACCOUNT_TEXT and the button, and no secrets line without hasSecrets', () => {
    const html = help()
    expect(html).toContain(COPY_LOGIN_ACCOUNT_TEXT)
    expect(html).toContain('Copy login commands</button>')
    expect(html).not.toContain(COPY_LOGIN_SECRETS.replace(/'/g, '&#x27;'))
    expect(html).not.toContain('add-json')
  })

  it('with hasSecrets it also holds COPY_LOGIN_SECRETS', () => {
    expect(help({ hasSecrets: true })).toContain(COPY_LOGIN_SECRETS.replace(/'/g, '&#x27;'))
  })

  it('on Windows it shows NEEDS_AUTH_FALLBACK instead, with no button', () => {
    const html = help({ windows: true })
    expect(html).toContain(NEEDS_AUTH_FALLBACK)
    expect(html).not.toContain('<button')
  })

  it('shellQuote still quotes a path with a space or a quote', () => {
    expect(shellQuote('/Users/my name/c')).toBe(`'/Users/my name/c'`)
    expect(shellQuote("/a'b")).toBe(`'/a'\\''b'`)
    expect(shellQuote('/plain/path-1_2.x')).toBe('/plain/path-1_2.x')
  })
})

// Slice 19c: the plugin half of the card. Same rule as above: the main-process validator is the one that counts, and both run over the same cases.
describe('sourceProblem', () => {
  it('agrees with the main-process validator on every case', () => {
    const cases = ['', '  ', '/Users/x/market', 'owner/repo', 'git@github.com:o/r.git', 'https://github.com/o/r.git', 'https://t@h.invalid/r', 'https://u:p@h.invalid/r', 'ssh://git:s@h.invalid/r', 'https://h.invalid/m.json?token=1', 'a\nb', '--help', '-x', 'x'.repeat(2001), 'x'.repeat(2000)]
    for (const c of cases) {
      let main = true
      try {
        parseMarketplaceSource(c)
      } catch {
        main = false
      }
      expect(sourceProblem(c) === null, JSON.stringify(c)).toBe(main)
    }
  })

  it('says why: a secret in the address belongs elsewhere', () => {
    expect(sourceProblem('https://token@h.invalid/r')).toMatch(/user name|password|token/i)
  })
})

describe('pluginRows', () => {
  const plugin = (id: string, over = {}) => ({ id, name: id.split('@')[0]!, marketplace: id.split('@')[1]!, version: '1.0.0', enabled: true, ...over })

  it('sorts by name, carries marketplace and version, marks a disabled one', () => {
    const rows = pluginRows([plugin('b@m'), plugin('a@m', { enabled: false, version: null })])
    expect(rows.map((r) => [r.name, r.marketplace, r.version, r.enabled])).toEqual([['a', 'm', null, false], ['b', 'm', '1.0.0', true]])
  })

  it('flags two installed plugins of one name from different marketplaces (decision 115), and nothing else', () => {
    const rows = pluginRows([plugin('dup@m1'), plugin('dup@m2'), plugin('own@m')])
    expect(rows.find((r) => r.id === 'dup@m1')!.note).toMatch(/dup@m2/)
    expect(rows.find((r) => r.id === 'dup@m2')!.note).toMatch(/dup@m1/)
    expect(rows.find((r) => r.id === 'own@m')!.note).toBeNull()
  })
})

describe('availableRows', () => {
  const av = (id: string, installed = false) => ({ id, name: id.split('@')[0]!, marketplace: id.split('@')[1]!, description: null, installed })
  const inst = (id: string) => ({ id, name: id.split('@')[0]!, marketplace: id.split('@')[1]!, version: null, enabled: true })

  it('disables Install for an installed one and for a name taken by another marketplace, with the reason', () => {
    const rows = availableRows([av('a@m', true), av('tool@m2'), av('fresh@m')], [inst('a@m'), inst('tool@m1')])
    const by = (id: string) => rows.find((r) => r.id === id)!
    expect(by('a@m')).toMatchObject({ canInstall: false, reason: expect.stringMatching(/installed/i) })
    expect(by('tool@m2')).toMatchObject({ canInstall: false, reason: expect.stringMatching(/tool@m1/) })
    expect(by('fresh@m')).toMatchObject({ canInstall: true, reason: null })
  })

  it('groups by marketplace, each group sorted by name', () => {
    const groups = groupAvailable(availableRows([av('z@m2'), av('b@m1'), av('a@m1')], []))
    expect(groups.map((g) => [g.marketplace, g.rows.map((r) => r.name)])).toEqual([['m1', ['a', 'b']], ['m2', ['z']]])
  })
})

describe('texts', () => {
  it('the fixed warning is the spec text', () => {
    expect(PLUGIN_WARNING).toBe('A plugin runs code on this machine with your rights. Install only what you trust.')
  })

  it('configureHint gives the terminal command for a sensitive option, with the account dir quoted', () => {
    expect(configureHint('/Users/x/claude dir', 'p@m')).toBe("CLAUDE_CONFIG_DIR='/Users/x/claude dir' claude plugin configure p@m")
  })

  it('uninstallNote says what stays: option values saved in the keychain', () => {
    expect(uninstallNote()).toMatch(/new sessions/i)
  })
})
