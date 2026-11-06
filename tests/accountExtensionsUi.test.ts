import { describe, expect, it } from 'vitest'
import { parseServerInput, AccountServersError } from '../src/main/mcp/accountServers'
import { blankMcpForm, clashNote, needsAuthHint, secretArgWarning, serverRows, shellQuote, toServerInput, validateMcpForm, type McpFormValues } from '../src/renderer/src/accounts/extensions'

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

describe('needsAuthHint (decision 112, for the card and for slice 17c)', () => {
  it('gives the exact two commands with the account dir, and says Claunes does not log in', () => {
    const hint = needsAuthHint('/Users/me/.claunes/accounts/a1/claude', 'github')
    expect(hint.addCommand).toBe(`CLAUDE_CONFIG_DIR=/Users/me/.claunes/accounts/a1/claude claude mcp add-json github '<json>' --scope user`)
    expect(hint.loginCommand).toBe('CLAUDE_CONFIG_DIR=/Users/me/.claunes/accounts/a1/claude claude mcp login github')
    expect(hint.text).toMatch(/Claunes cannot log in to it yet/)
    // add-json takes the whole config as an argument, so anything secret in it shows in the process list: headers, environment variables and a token in the URL.
    expect(hint.jsonNote).toMatch(/no headers or environment variables/)
    expect(hint.jsonNote).toMatch(/no token in the URL/)
  })

  it('quotes a config dir with a space or a quote', () => {
    expect(needsAuthHint('/Users/my name/c', 'x').addCommand).toContain(`CLAUDE_CONFIG_DIR='/Users/my name/c' claude`)
    expect(shellQuote("/a'b")).toBe(`'/a'\\''b'`)
    expect(shellQuote('/plain/path-1_2.x')).toBe('/plain/path-1_2.x')
  })
})
