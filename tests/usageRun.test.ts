import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assertScrubbed } from '../src/main/profiles/env'
import type { SdkClient } from '../src/main/sessions/sdkClient'
import { argvExposure, secretsInArgv } from '../src/main/setups/argv'
import { createRunFiles } from '../src/main/setups/runFiles'
import { askUsageOnce, USAGE_ONLY_TIMEOUT_MS } from '../src/main/usage/usageRun'
import { createFakeSdk, usageResponse, type FakeRun } from './fakes/fakeSdk'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 49a, B1: the runless usage ask. Temp CLAUNES_HOME, the fake SDK and a fixture account only.
const ACCOUNT = makeAccount({ id: 'a1', configDir: '/fixture/home/accounts/a1/claude' })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

let home: string
let root: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'claunes-usagerun-'))
  root = join(home, 'run')
})
afterEach(() => vi.unstubAllEnvs())

/** The fake SDK with a hook that configures each run right after it starts (the ask calls `usage()` at once). */
function sdkWith(setup: (run: FakeRun) => void = () => undefined) {
  const { client, runs } = createFakeSdk()
  const wrapped: SdkClient = {
    start(params) {
      const run = client.start(params) as FakeRun
      setup(run)
      return run
    }
  }
  return { sdk: wrapped, runs }
}

const deps = (sdk: SdkClient, over: Partial<Parameters<typeof askUsageOnce>[0]> = {}) => ({
  sdk,
  claudePath: '/opt/claude',
  getAccount: (id: string) => (id === ACCOUNT.id ? ACCOUNT : undefined),
  loginShellPath: async () => '/usr/bin',
  runFiles: createRunFiles({ root }),
  cwd: () => '/fixture/chat-cwd',
  ...over
})

const answering = (run: FakeRun): void => {
  run.usageResponse = usageResponse({ five_hour: { utilization: 24, resets_at: '2026-11-07T12:00:00.000Z' } })
}

describe('askUsageOnce', () => {
  it('T1. asks the usage method once on a process that was never given a prompt', async () => {
    const { sdk, runs } = sdkWith(answering)
    const outcome = await askUsageOnce(deps(sdk), 'a1')
    expect(outcome.kind).toBe('value')
    expect(runs).toHaveLength(1)
    expect(runs[0]!.usageQueries).toBe(1)
    expect(runs[0]!.sentPrompts).toHaveLength(0)
    expect(runs[0]!.closed).toBe(true)
  })

  it('T2. starts the bare title-shaped process: no setting sources, servers or plugins; nothing persisted; no tools; own cwd', async () => {
    const { sdk, runs } = sdkWith(answering)
    await askUsageOnce(deps(sdk), 'a1')
    const o = runs[0]!.options
    expect(o.settingSources).toEqual([])
    expect('mcpServers' in o).toBe(false)
    expect('plugins' in o).toBe(false)
    expect(o.persistSession).toBe(false)
    expect(o.tools).toEqual([])
    expect(o.permissionMode).toBe('dontAsk')
    expect(o.cwd).toBe('/fixture/chat-cwd')
    expect(o.pathToClaudeCodeExecutable).toBe('/opt/claude')
    expect(o.abortController).toBeInstanceOf(AbortController)
    // The CLI refuses a session id that is not a UUID (docs/SDK-FACTS.md, slice 49a); the run folder keeps the `usage-` prefix.
    expect(o.sessionId).toMatch(UUID)
    expect(basename(dirname(String(o.settings)))).toBe(`usage-${o.sessionId}`)
  })

  it('T3. the env is scrubbed and points at the account config dir', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'FAKE-SECRET-KEY')
    const { sdk, runs } = sdkWith(answering)
    await askUsageOnce(deps(sdk), 'a1')
    const env = runs[0]!.options.env as Record<string, string>
    expect(() => assertScrubbed(env)).not.toThrow()
    expect(env['CLAUDE_CONFIG_DIR']).toBe(ACCOUNT.configDir)
    expect(JSON.stringify(env)).not.toContain('FAKE-SECRET-KEY')
  })

  it('T4. a rejected usage call gives failed, closes the run and removes the run folder', async () => {
    const { sdk, runs } = sdkWith((run) => {
      run.usageError = new Error('boom')
    })
    const outcome = await askUsageOnce(deps(sdk), 'a1')
    expect(outcome).toEqual({ kind: 'failed' })
    expect(runs[0]!.closed).toBe(true)
    const settings = String(runs[0]!.options.settings)
    expect(existsSync(dirname(settings))).toBe(false)
    expect(existsSync(root) ? readdirSync(root) : []).toEqual([])
  })

  it('T4b. a run that answers also leaves no run folder', async () => {
    const { sdk, runs } = sdkWith(answering)
    await askUsageOnce(deps(sdk), 'a1')
    expect(existsSync(dirname(String(runs[0]!.options.settings)))).toBe(false)
  })

  it('T5. an answer that never comes ends as timeout within the limit; run closed, folder gone', async () => {
    const { sdk, runs } = sdkWith((run) => {
      run.usageGate = new Promise(() => {})
    })
    const started = Date.now()
    const outcome = await askUsageOnce(deps(sdk, { timeoutMs: 50 }), 'a1')
    expect(outcome).toEqual({ kind: 'timeout' })
    expect(Date.now() - started).toBeLessThan(200)
    expect(runs[0]!.closed).toBe(true)
    expect(existsSync(dirname(String(runs[0]!.options.settings)))).toBe(false)
  })

  it('T6. a start that throws gives failed and leaves no run folder', async () => {
    const sdk: SdkClient = {
      start() {
        throw new Error('spawn failed')
      }
    }
    const outcome = await askUsageOnce(deps(sdk), 'a1')
    expect(outcome).toEqual({ kind: 'failed' })
    expect(existsSync(root) ? readdirSync(root) : []).toEqual([])
  })

  it('T6b. a handle without a usage method gives failed (and is closed)', async () => {
    const { client, runs } = createFakeSdk()
    const sdk: SdkClient = {
      start(params) {
        const run = client.start(params) as FakeRun
        ;(run as unknown as { usage?: unknown }).usage = undefined
        return run
      }
    }
    expect(await askUsageOnce(deps(sdk), 'a1')).toEqual({ kind: 'failed' })
    expect(runs[0]!.closed).toBe(true)
  })

  it('T7. an unknown account id gives failed and starts nothing', async () => {
    const { sdk, runs } = sdkWith(answering)
    expect(await askUsageOnce(deps(sdk), 'nope')).toEqual({ kind: 'failed' })
    expect(runs).toHaveLength(0)
  })

  it('T8. none of the options carries a secret into the command line', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'FAKE-SECRET-KEY')
    vi.stubEnv('GITHUB_TOKEN', 'FAKE-SECRET-TOKEN')
    const { sdk, runs } = sdkWith(answering)
    await askUsageOnce(deps(sdk), 'a1')
    const options = runs[0]!.options
    expect(() => argvExposure(options)).not.toThrow() // every option is classified
    expect(secretsInArgv(options, ['FAKE-SECRET-KEY', 'FAKE-SECRET-TOKEN'])).toEqual([])
    expect(argvExposure(options).some((a) => a.includes('--mcp-config'))).toBe(false)
  })

  it('the default limit is 20 s', () => {
    expect(USAGE_ONLY_TIMEOUT_MS).toBe(20_000)
  })
})
