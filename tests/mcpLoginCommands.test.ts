import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LoginCommandsError, loginCommandBlock, toLoginResult } from '../src/main/mcp/loginCommands'

// Slice 154a (B1): the block that registers a server exactly as the session gets it, then logs in.
const DIR = '/h/.claunes/accounts/a1/claude'
const NAME = 'businesscentralifacto'
const BC = {
  type: 'http',
  url: 'https://mcp.businesscentral.dynamics.com/v2.0/prod/mcp',
  headers: { TenantId: 'ff451c7f-142b-409f-9382-67e0f65e6286', EnvironmentName: 'Production', Company: 'CRONUS', ConfigurationName: 'Default' },
  oauth: { clientId: 'c-1', callbackPort: 8888 }
}

describe('loginCommandBlock (slice 154a, B1)', () => {
  it('the BC config on darwin gives the five literal lines with a trailing newline', () => {
    const block = loginCommandBlock(DIR, NAME, BC, 'darwin')
    expect(block.text).toBe(
      [
        `CLAUDE_CONFIG_DIR=${DIR} claude mcp remove ${NAME} --scope user 2>/dev/null`,
        `CLAUDE_CONFIG_DIR=${DIR} claude mcp add-json ${NAME} - --scope user <<'CLAUNES_MCP_JSON'`,
        JSON.stringify(BC),
        'CLAUNES_MCP_JSON',
        `CLAUDE_CONFIG_DIR=${DIR} claude mcp login ${NAME}`,
        ''
      ].join('\n')
    )
    expect(block.text).toContain('"headers":{"TenantId":"ff451c7f-142b-409f-9382-67e0f65e6286"')
  })

  it('linux gives the same block', () => {
    expect(loginCommandBlock(DIR, NAME, BC, 'linux').text).toBe(loginCommandBlock(DIR, NAME, BC, 'darwin').text)
  })

  it('a config dir with a space is quoted on all three command lines, a name with a space the same way', () => {
    const lines = loginCommandBlock('/a b/c', 'my srv', BC, 'darwin').text.split('\n')
    expect(lines[0]).toBe("CLAUDE_CONFIG_DIR='/a b/c' claude mcp remove 'my srv' --scope user 2>/dev/null")
    expect(lines[1]).toBe("CLAUDE_CONFIG_DIR='/a b/c' claude mcp add-json 'my srv' - --scope user <<'CLAUNES_MCP_JSON'")
    expect(lines[4]).toBe("CLAUDE_CONFIG_DIR='/a b/c' claude mcp login 'my srv'")
  })

  it('a header value with a dollar and a quote, and the key order B before A, are kept exactly as JSON.stringify gives them', () => {
    const config = { type: 'http', url: 'https://x/mcp', headers: { B: 'b', A: "a$HOME'b" } }
    expect(loginCommandBlock(DIR, NAME, config, 'darwin').text.split('\n')[2]).toBe(JSON.stringify(config))
  })

  it('a config is copied whole, anything it has included', () => {
    const config = { type: 'sse', url: 'https://x/sse', extra: { deep: [1, 2] }, oauth: { clientId: 'c' } }
    expect(loginCommandBlock(DIR, NAME, config, 'darwin').text.split('\n')[2]).toBe(JSON.stringify(config))
  })

  it('secrets: an X-Api-Key header gives true, the BC config false', () => {
    expect(loginCommandBlock(DIR, NAME, { type: 'http', url: 'https://x/mcp', headers: { 'X-Api-Key': 'k' } }, 'darwin').secrets).toBe(true)
    expect(loginCommandBlock(DIR, NAME, BC, 'darwin').secrets).toBe(false)
  })

  it('refuses a stdio server, a non-object and an unknown type', () => {
    for (const config of [{ type: 'stdio', command: 'x' }, null, 'x', [], { url: 'https://x' }]) {
      expect(() => loginCommandBlock(DIR, NAME, config, 'darwin')).toThrow(LoginCommandsError)
      expect(() => loginCommandBlock(DIR, NAME, config, 'darwin')).toThrow('Only an http or sse server has a login.')
    }
  })

  it('refuses win32 until part 154c', () => {
    expect(() => loginCommandBlock(DIR, NAME, BC, 'win32')).toThrow('Copy login commands is not available on Windows yet.')
  })

  it('toLoginResult: a LoginCommandsError keeps its message, any other error is generic and never quotes itself', () => {
    expect(toLoginResult(new LoginCommandsError('Only an http or sse server has a login.'))).toEqual({ ok: false, error: 'Only an http or sse server has a login.' })
    expect(toLoginResult(new Error('has a SECRET value'))).toEqual({ ok: false, error: 'Claunes could not build the login commands.' })
    expect(toLoginResult('boom')).toEqual({ ok: false, error: 'Claunes could not build the login commands.' })
  })

  // A POSIX shell and a script on PATH: not on Windows (the Mac block is for darwin and linux).
  it.skipIf(process.platform === 'win32')('run by /bin/zsh against a fake claude: add-json reads exactly the JSON from stdin, no argv holds a header value', () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-login-block-'))
    try {
      const fake = join(dir, 'claude')
      writeFileSync(
        fake,
        `#!/bin/sh\necho "cfg=$CLAUDE_CONFIG_DIR $*" >> '${join(dir, 'argv.log')}'\nif [ "$2" = "add-json" ]; then cat > '${join(dir, 'stdin.txt')}'; fi\nexit 0\n`
      )
      chmodSync(fake, 0o755)
      const config = { type: 'http', url: 'https://x/mcp', headers: { TenantId: 'TENANT-SECRET-1', Note: "a$HOME'b" }, oauth: { clientId: 'c', callbackPort: 8888 } }
      const block = loginCommandBlock('/a b/c', 'my srv', config, 'darwin')
      const ran = spawnSync('/bin/zsh', ['-f'], { input: block.text, env: { PATH: `${dir}:/usr/bin:/bin`, HOME: dir }, encoding: 'utf8' })
      expect(ran.status).toBe(0)
      expect(readFileSync(join(dir, 'stdin.txt'), 'utf8')).toBe(`${JSON.stringify(config)}\n`)
      const argv = readFileSync(join(dir, 'argv.log'), 'utf8')
      expect(argv.split('\n').filter(Boolean)).toEqual([
        'cfg=/a b/c mcp remove my srv --scope user',
        'cfg=/a b/c mcp add-json my srv - --scope user',
        'cfg=/a b/c mcp login my srv'
      ])
      expect(argv).not.toContain('TENANT-SECRET-1')
      expect(argv).not.toContain('a$HOME')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
