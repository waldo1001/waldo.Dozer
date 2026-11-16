import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildCopilotEnv } from '../src/main/copilot/env'
import { COPILOT_STOP_GRACE_MS, createCopilotClient, stopCopilotClient, type CopilotClient } from '../src/main/copilot/client'
import { createFakeCopilot } from './fakes/fakeCopilot'

let tmp: string
let copilotHome: string
let cacheHome: string
let cwd: string
let homes: string[]

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'claunes-copilot-client-'))
  copilotHome = join(tmp, 'copilot')
  cacheHome = join(tmp, 'cache')
  cwd = join(tmp, 'cwd')
  for (const d of [copilotHome, cacheHome, cwd]) mkdirSync(d)
  homes = [join(tmp, 'h')]
})

afterEach(() => {
  vi.useRealTimers()
})

const env = (extra: Record<string, string> = {}): Record<string, string> => ({
  ...buildCopilotEnv({ base: { HOME: tmp, PATH: '/usr/bin:/bin' }, copilotHome, cacheHome, homes, appBundlePath: '/A.app' }),
  ...extra
})

describe('createCopilotClient (slice 69a, B3)', () => {
  it('builds the client with the fixed options and no secret-carrying one', () => {
    const fake = createFakeCopilot()
    createCopilotClient({ runtimePath: '/rt/copilot-runtime', copilotHome, cwd, env: env(), version: '1.2.3', Client: fake.Client as never })
    const options = fake.instances[0]?.options as Record<string, unknown> & {
      connection: { kind: string; path: string; args: string[]; env: Record<string, string> }
      clientInfo: Record<string, string>
    }
    expect(options['baseDirectory']).toBe(copilotHome)
    expect(options['workingDirectory']).toBe(cwd)
    expect(options['useLoggedInUser']).toBe(true)
    expect(options['logLevel']).toBe('error')
    expect(options.clientInfo).toEqual({ applicationName: 'claunes-agents', applicationVersion: '1.2.3' })
    expect(options.connection.kind).toBe('stdio')
    expect(options.connection.path).toBe('/rt/copilot-runtime')
    expect(options.connection.args).toEqual(['--no-remote-export'])
    expect(options.connection.env['COPILOT_HOME']).toBe(copilotHome)
    for (const key of ['gitHubToken', 'env', 'mode', 'telemetry']) expect(options).not.toHaveProperty(key)
  })

  it('refuses a credential and a COPILOT_HOME that is not its folder, before constructing', () => {
    const fake = createFakeCopilot()
    const make = (e: Record<string, string>): CopilotClient =>
      createCopilotClient({ runtimePath: '/rt', copilotHome, cwd, env: e, version: '1', Client: fake.Client as never })
    expect(() => make(env({ GH_TOKEN: 'x' }))).toThrow('Refusing to start Copilot with GH_TOKEN in its environment')
    expect(() => make(env({ COPILOT_HOME: join(tmp, 'other') }))).toThrow('Refusing to start Copilot: COPILOT_HOME does not match its folder')
    expect(fake.instances).toHaveLength(0)
  })

  it('spawns the real SDK client with exactly the arguments and environment names (fake runtime)', async () => {
    const out = join(tmp, 'out.json')
    const client = createCopilotClient({
      runtimePath: resolve(__dirname, 'fakes', 'fakeCopilotRuntime.js'),
      copilotHome,
      cwd,
      // ELECTRON_RUN_AS_NODE: the SDK runs a .js path with process.execPath, which under `npm test` is Electron; no rule refuses it.
      env: env({ FAKE_RUNTIME_OUT: out, ELECTRON_RUN_AS_NODE: '1' }),
      version: '0.0.0-test'
    })
    await expect(client.start()).rejects.toThrow()
    const seen = JSON.parse(readFileSync(out, 'utf8')) as { argv: string[]; envKeys: string[]; copilotHome: string }
    for (const arg of ['--no-remote-export', '--headless', '--no-auto-update', '--stdio']) expect(seen.argv).toContain(arg)
    for (const arg of ['--no-auto-login', '--auth-token-env']) expect(seen.argv).not.toContain(arg)
    for (const key of ['COPILOT_HOME', 'COPILOT_DISABLE_KEYTAR', 'COPILOT_TELEMETRY_DISABLED']) expect(seen.envKeys).toContain(key)
    expect(seen.envKeys).not.toContain('GH_TOKEN')
    expect(seen.envKeys).not.toContain('GITHUB_TOKEN')
    expect(seen.copilotHome).toBe(copilotHome)
    await stopCopilotClient(client)
  })
})

describe('stopCopilotClient', () => {
  it('stops, force-stops after the grace and returns one promise per client', async () => {
    vi.useFakeTimers()
    const fake = createFakeCopilot({ hangOnStop: true })
    const client = new fake.Client({}) as unknown as Pick<CopilotClient, 'stop' | 'forceStop'>
    const first = stopCopilotClient(client)
    expect(stopCopilotClient(client)).toBe(first)
    const calls = fake.instances[0]?.calls ?? []
    expect(calls).toEqual(['stop'])
    await vi.advanceTimersByTimeAsync(COPILOT_STOP_GRACE_MS - 1)
    expect(calls).toEqual(['stop'])
    await vi.advanceTimersByTimeAsync(1)
    await first
    expect(calls).toEqual(['stop', 'forceStop'])
    expect(COPILOT_STOP_GRACE_MS).toBe(5000)
  })

  it('resolves, without throwing, when stop answers errors or fails', async () => {
    const answers = createFakeCopilot({ answers: { stop: [new Error('x')] } })
    await expect(stopCopilotClient(new answers.Client({}) as never)).resolves.toBeUndefined()
    const throws = createFakeCopilot({ answers: { stop: new Error('boom') } })
    await expect(stopCopilotClient(new throws.Client({}) as never)).resolves.toBeUndefined()
    expect(answers.instances[0]?.calls).toEqual(['stop'])
  })

  it('writes the warn line at most once when stop answers errors after forceStop already finished', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let answerStop: (errors: Error[]) => void = () => {}
    const client = {
      stop: () => new Promise<Error[]>((resolveStop) => (answerStop = resolveStop)),
      forceStop: () => Promise.reject(new Error('force'))
    }
    const done = stopCopilotClient(client, 100)
    await vi.advanceTimersByTimeAsync(100)
    await done
    answerStop([new Error('late')])
    await vi.advanceTimersByTimeAsync(0)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
