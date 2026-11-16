import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { openCopilotClient } from '../src/main/copilot/connection'
import { buildCopilotEnv, COPILOT_GH_STUB, ensureCopilotGhStub } from '../src/main/copilot/env'
import { makeAccount } from './fakes/sessionsHarness'

// Decision 753 (slice 70 follow-up, waldo's M1): the runtime runs `gh auth token --user <login>` after a login; Claunes' refusing
// stand-in comes first on the PATH of every Copilot process, so the real gh (and the user's own token) is never reached.
const temp = () => mkdtempSync(join(tmpdir(), 'claunes-nogh-'))

function realGhIn(dir: string): void {
  // A pretend "real" gh later on the PATH: it would print a token.
  writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho REAL-TOKEN\n', { mode: 0o755 })
}

describe('the gh stand-in (decision 753)', () => {
  it('ensureCopilotGhStub writes an executable gh with exactly the stub text, idempotently', () => {
    const bin = join(temp(), 'copilot-bin')
    const file = ensureCopilotGhStub(bin)
    expect(file).toBe(join(bin, 'gh'))
    expect(readFileSync(file, 'utf8')).toBe(COPILOT_GH_STUB)
    expect(statSync(file).mode & 0o777).toBe(0o755)
    expect(statSync(bin).mode & 0o777).toBe(0o700)
    writeFileSync(file, '#!/bin/sh\necho changed\n')
    ensureCopilotGhStub(bin)
    expect(readFileSync(file, 'utf8')).toBe(COPILOT_GH_STUB)
  })

  it('buildCopilotEnv puts binDir first on PATH, before the login-shell PATH', () => {
    const root = temp()
    const home = join(root, 'accounts', 'a', 'copilot')
    mkdirSync(home, { recursive: true })
    const env = buildCopilotEnv({ base: { HOME: root }, copilotHome: home, cacheHome: join(root, 'cache'), loginShellPath: '/opt/x/bin:/usr/bin', binDir: join(root, 'copilot-bin'), homes: [join(root, 'h')] })
    expect(env['PATH']).toBe(`${join(root, 'copilot-bin')}:/opt/x/bin:/usr/bin`)
  })

  it('gh auth token --user resolves to the stand-in, fails with 127 and never reaches a real gh later on the PATH', () => {
    const root = temp()
    const bin = join(root, 'copilot-bin')
    const real = join(root, 'real-bin')
    mkdirSync(real)
    realGhIn(real)
    ensureCopilotGhStub(bin)
    const home = join(root, 'accounts', 'a', 'copilot')
    mkdirSync(home, { recursive: true })
    const env = buildCopilotEnv({ base: { HOME: root }, copilotHome: home, cacheHome: join(root, 'cache'), loginShellPath: `${real}:/usr/bin:/bin`, binDir: bin, homes: [join(root, 'h')] })
    const run = spawnSync('/bin/sh', ['-c', 'gh auth token --user waldo --hostname github.com'], { env, encoding: 'utf8' })
    expect(run.status).toBe(127)
    expect(run.stdout).not.toContain('REAL-TOKEN')
    expect(run.stderr).toContain('gh is not available in Claunes Copilot processes')
  })

  it('openCopilotClient makes the stand-in and passes a PATH that starts with <claunesHome>/copilot-bin', () => {
    const root = temp()
    const account = makeAccount({ id: 'a', label: 'Test-Copilot', configDir: join(root, 'accounts', 'a', 'copilot'), provider: 'copilot' })
    mkdirSync(account.configDir, { recursive: true })
    const seen: { env?: Record<string, string> } = {}
    const Client = vi.fn(function (this: unknown, options: { connection: { env: Record<string, string> } }) {
      seen.env = options.connection.env
    }) as unknown as NonNullable<Parameters<typeof openCopilotClient>[0]['Client']>
    openCopilotClient({ account, runtimePath: '/x/copilot-runtime', baseEnv: { HOME: root, PATH: '/usr/bin' }, version: '0.0.0', env: { CLAUNES_HOME: root }, Client })
    expect(readFileSync(join(root, 'copilot-bin', 'gh'), 'utf8')).toBe(COPILOT_GH_STUB)
    expect(seen.env?.['PATH']?.split(':')[0]).toBe(join(root, 'copilot-bin'))
  })
})
