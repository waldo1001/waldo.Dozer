import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOCAL_ENV_NAMES } from '../src/main/local/env'
import { SCRUBBED_ENV_NAMES } from '../src/main/profiles/env'
import { PROMPT_MARKER } from '../src/main/terminal/output'
import { realSpawnPty } from '../src/main/terminal/ptyHost'
import { buildShellEnv } from '../src/main/terminal/shellEnv'
import { shellInitFiles } from '../src/main/terminal/shellInit'
import { createTerminalService, type TerminalService } from '../src/main/terminal/service'
import type { LocalEndpoint } from '../src/shared/contracts'
import { makeAccount, makeSummary } from './fakes/fakePty'

// Slice 186b, B7.6 (P16): the Terminal tab of a local session carries the local env as CLAUNES_LOCAL_* and the init puts it back.
// Fixtures and a scratch HOME only; no claude runs and no real account dir is involved.
const LOCAL: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'tok-term-1', contextWindow: 65536 }
const INIT = '/fixture/home/terminal/init'
const BASE = { HOME: '/h', USER: 'u', SHELL: '/bin/zsh', PATH: '/usr/bin' }

describe('buildShellEnv for a local account', () => {
  const env = buildShellEnv({ base: BASE, configDir: '/fixture/acc/claude', initDir: INIT, shellName: 'zsh', provider: 'local', local: LOCAL })

  it('carries every local name as CLAUNES_LOCAL_<NAME> with its value and holds none of the names themselves', () => {
    expect(env['CLAUNES_LOCAL_ANTHROPIC_BASE_URL']).toBe(LOCAL.baseUrl)
    expect(env['ANTHROPIC_BASE_URL']).toBeUndefined()
    expect(env['CLAUNES_LOCAL_ANTHROPIC_AUTH_TOKEN']).toBe(LOCAL.token)
    expect(env['CLAUNES_LOCAL_ANTHROPIC_MODEL']).toBe(LOCAL.model)
    for (const name of LOCAL_ENV_NAMES) {
      expect(env[name], name).toBeUndefined()
      expect(env[`CLAUNES_LOCAL_${name}`], name).toBeTypeOf('string')
    }
    expect(Object.keys(env).filter((k) => k.startsWith('CLAUNES_LOCAL_'))).toHaveLength(LOCAL_ENV_NAMES.length)
  })

  it('is still the Claude shape otherwise: the account dir, the terminal names, no API key', () => {
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/fixture/acc/claude')
    expect(env['CLAUNES_CONFIG_DIR']).toBe('/fixture/acc/claude')
    expect(env['CLAUNES_TERMINAL']).toBe('1')
    expect(env['ANTHROPIC_API_KEY']).toBeUndefined()
    expect(env['CLAUNES_LOCAL_ANTHROPIC_API_KEY']).toBeUndefined()
  })

  it('a Claude terminal has no CLAUNES_LOCAL_ name at all', () => {
    const claude = buildShellEnv({ base: BASE, configDir: '/fixture/acc/claude', initDir: INIT, shellName: 'zsh', provider: 'claude' })
    expect(Object.keys(claude).filter((k) => k.startsWith('CLAUNES_LOCAL_'))).toEqual([])
  })

  it('a local provider without an endpoint adds nothing', () => {
    const bare = buildShellEnv({ base: BASE, configDir: '/fixture/acc/claude', initDir: INIT, shellName: 'zsh', provider: 'local' })
    expect(Object.keys(bare).filter((k) => k.startsWith('CLAUNES_LOCAL_'))).toEqual([])
  })
})

describe('the shell init for a local terminal', () => {
  const files = shellInitFiles()

  it('zsh and bash export every local name back from CLAUNES_LOCAL_ after the unset lines', () => {
    for (const [file, unsetPattern] of [['zsh/.zshrc', /\n {2}unset .*ANTHROPIC_API_KEY/], ['bash/bashrc', /\n {2}unset .*ANTHROPIC_API_KEY/]] as const) {
      const text = files[file]!
      const unsetAt = text.search(unsetPattern)
      expect(unsetAt, file).toBeGreaterThan(-1)
      for (const name of LOCAL_ENV_NAMES) {
        const line = `[[ -n "$CLAUNES_LOCAL_${name}" ]] && export ${name}="$CLAUNES_LOCAL_${name}"`
        expect(text, `${file} ${name}`).toContain(line)
        expect(text.indexOf(line), `${file} ${name} after the unset`).toBeGreaterThan(unsetAt)
      }
    }
  })

  it('the init files hold no value of the endpoint, only names', () => {
    for (const content of Object.values(files)) {
      expect(content).not.toContain('127.0.0.1')
      expect(content).not.toContain(LOCAL.token)
    }
  })

  it('the scrubbed list is untouched: a local name is still unset before it is put back', () => {
    for (const name of SCRUBBED_ENV_NAMES) expect(files['zsh/.zshrc']).toContain(name)
    expect(files['zsh/.zshenv']).toContain('typeset -rx CLAUNES_LOCAL_ANTHROPIC_BASE_URL')
    expect(files['bash/bashrc']).toContain('readonly CLAUNES_LOCAL_ANTHROPIC_BASE_URL')
  })
})

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const prompts = (buffer: string): number => buffer.split(PROMPT_MARKER).length - 1

function start(shell: '/bin/zsh' | '/bin/bash', rc: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-real-local-'))
  const home = join(dir, 'home')
  const project = join(dir, 'proj')
  const configDir = join(dir, 'accounts', 'l1', 'claude')
  for (const d of [home, project, configDir]) mkdirSync(d, { recursive: true })
  for (const [name, content] of Object.entries(rc)) writeFileSync(join(home, name), content)
  return createTerminalService({
    platform: 'darwin',
    spawnPty: realSpawnPty,
    sessions: () => [makeSummary({ id: 's1', projectPath: project })],
    profileAccountId: () => undefined,
    getAccount: () => makeAccount(configDir, { provider: 'local', local: LOCAL }),
    loginShellPath: async () => undefined,
    base: { HOME: home, USER: 'tester', SHELL: shell, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' },
    initDir: join(dir, 'terminal', 'init'),
    emit: () => undefined
  })
}

async function runCommand(service: TerminalService, text: string): Promise<string> {
  const startBuffer = (await service.attach('s1')).buffer
  const count = prompts(startBuffer)
  let result = await service.run('s1', text)
  for (const end = Date.now() + 25_000; !result.ok && Date.now() < end; ) {
    await sleep(100)
    result = await service.run('s1', text)
  }
  expect(result).toEqual({ ok: true })
  let buffer = startBuffer
  for (const end = Date.now() + 25_000; Date.now() < end; ) {
    buffer = (await service.attach('s1')).buffer
    if (prompts(buffer) > count) break
    await sleep(40)
  }
  return buffer.slice(startBuffer.length)
}

// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('a real shell of a local session', () => {
  for (const shell of ['/bin/zsh', '/bin/bash'] as const) {
    it(`${shell}: claude there sees the local address, token and model, whatever an rc file exports`, async () => {
      const rc: Record<string, string> = shell === '/bin/zsh' ? { '.zshrc': 'export ANTHROPIC_BASE_URL=http://leak.invalid\nexport ANTHROPIC_API_KEY=leak-key\n' } : { '.bash_profile': 'export ANTHROPIC_BASE_URL=http://leak.invalid\nexport ANTHROPIC_API_KEY=leak-key\n' }
      const service = start(shell, rc)
      try {
        for (const end = Date.now() + 25_000; Date.now() < end && prompts((await service.attach('s1')).buffer) < 1; ) await sleep(40)
        const out = await runCommand(service, 'echo "url=$ANTHROPIC_BASE_URL model=$ANTHROPIC_MODEL key=[$ANTHROPIC_API_KEY] small=$ANTHROPIC_SMALL_FAST_MODEL"')
        expect(out).toContain(`url=${LOCAL.baseUrl} model=${LOCAL.model} key=[] small=${LOCAL.model}`)
        expect(out).not.toContain('leak')
      } finally {
        service.endAll()
      }
    }, 90_000)
  }
})
